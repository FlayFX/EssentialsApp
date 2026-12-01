//! État des services en ligne (module « État des services »).
//!
//! Pour chaque service demandé par l'interface :
//! - si le service a une page d'état officielle au format Statuspage
//!   (`https://<page>/api/v2/summary.json`), on lit son état et ses incidents ;
//! - on mesure toujours, depuis ce PC, le temps de réponse de son site
//!   principal (requête GET, 6 s maximum).
//!
//! Tout est fait ici (et non dans l'interface) pour éviter les blocages CORS,
//! et en parallèle pour que la vérification complète prenne quelques secondes.

use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

#[derive(Deserialize)]
pub struct Check {
    id: String,
    /// Nom d'hôte d'une page Statuspage (ex. « discordstatus.com »).
    statuspage: Option<String>,
    /// Site testé depuis ce PC (https uniquement).
    url: String,
}

#[derive(Serialize, Default)]
pub struct Incident {
    name: String,
    /// investigating, identified, monitoring, resolved…
    status: String,
    /// none, minor, major, critical, maintenance
    impact: String,
    updated_at: String,
    url: String,
    /// Dernier message publié par le service.
    body: String,
}

#[derive(Serialize, Default)]
pub struct ServiceStatus {
    id: String,
    /// « official » (page d'état du service) ou « probe » (test depuis ce PC).
    source: &'static str,
    /// « ok », « degraded », « down » ou « unknown ».
    status: &'static str,
    /// Description officielle ou explication du test.
    description: String,
    /// Temps de réponse du site depuis ce PC (ms).
    ms: Option<u64>,
    /// Le site répond depuis ce PC.
    reachable: bool,
    http: Option<u16>,
    incidents: Vec<Incident>,
    /// Parties du service touchées (page officielle).
    components: Vec<String>,
}

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

fn valid_host(h: &str) -> bool {
    !h.is_empty() && h.len() < 128 && h.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

struct Probe {
    ms: Option<u64>,
    http: Option<u16>,
    error: Option<String>,
}

fn probe(c: &reqwest::blocking::Client, url: &str) -> Probe {
    let t = Instant::now();
    match c.get(url).send() {
        // Les en-têtes suffisent : le corps de la page n'est pas téléchargé.
        Ok(r) => Probe { ms: Some(t.elapsed().as_millis() as u64), http: Some(r.status().as_u16()), error: None },
        Err(e) => Probe {
            ms: None,
            http: None,
            error: Some(if e.is_timeout() {
                "Pas de réponse en 6 secondes depuis ton PC.".into()
            } else if e.is_connect() {
                "Connexion impossible depuis ton PC.".into()
            } else {
                "Le site ne répond pas correctement depuis ton PC.".into()
            }),
        },
    }
}

fn str_of(v: &serde_json::Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}

/// Lit une page Statuspage. `None` si elle n'existe pas ou ne répond pas.
fn statuspage(c: &reqwest::blocking::Client, host: &str) -> Option<(&'static str, String, Vec<Incident>, Vec<String>)> {
    let r = c.get(format!("https://{host}/api/v2/summary.json")).header("accept", "application/json").send().ok()?;
    if !r.status().is_success() {
        return None;
    }
    let bytes = r.bytes().ok()?;
    if bytes.len() > 4 * 1024 * 1024 {
        return None;
    }
    let v: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    let st = v.get("status")?;
    let indicator = st.get("indicator")?.as_str()?.to_string();
    let mut status = match indicator.as_str() {
        "none" => "ok",
        "minor" | "maintenance" => "degraded",
        "major" | "critical" => "down",
        _ => "unknown",
    };
    let components: Vec<String> = v
        .get("components")
        .and_then(|c| c.as_array())
        .into_iter()
        .flatten()
        .filter(|c| !c.get("group").and_then(|g| g.as_bool()).unwrap_or(false))
        .filter(|c| matches!(c.get("status").and_then(|s| s.as_str()), Some("degraded_performance" | "partial_outage" | "major_outage")))
        .filter_map(|c| c.get("name").and_then(|n| n.as_str()).map(String::from))
        .take(12)
        .collect();
    if status == "ok" && !components.is_empty() {
        status = "degraded";
    }
    let incidents = v
        .get("incidents")
        .and_then(|i| i.as_array())
        .into_iter()
        .flatten()
        .take(6)
        .map(|i| Incident {
            name: str_of(i, "name"),
            status: str_of(i, "status"),
            impact: str_of(i, "impact"),
            updated_at: str_of(i, "updated_at"),
            url: str_of(i, "shortlink"),
            body: i
                .get("incident_updates")
                .and_then(|u| u.as_array())
                .and_then(|u| u.first())
                .map(|u| str_of(u, "body").chars().take(600).collect())
                .unwrap_or_default(),
        })
        .collect();
    Some((status, str_of(st, "description"), incidents, components))
}

fn check(c: &reqwest::blocking::Client, chk: &Check) -> ServiceStatus {
    let url_ok = chk.url.starts_with("https://") && chk.url.len() < 300;
    // Page officielle et test du site en même temps.
    let (p, official) = std::thread::scope(|s| {
        let official = s.spawn(|| chk.statuspage.as_deref().filter(|h| valid_host(h)).and_then(|h| statuspage(c, h)));
        let p = if url_ok {
            probe(c, &chk.url)
        } else {
            Probe { ms: None, http: None, error: Some("Adresse invalide.".into()) }
        };
        (p, official.join().ok().flatten())
    });
    let reachable = p.http.is_some();
    let mut out = ServiceStatus { id: chk.id.clone(), ms: p.ms, http: p.http, reachable, ..Default::default() };
    match official {
        Some((status, description, incidents, components)) => {
            out.source = "official";
            out.status = status;
            out.description = description;
            out.incidents = incidents;
            out.components = components;
        }
        None => {
            out.source = "probe";
            (out.status, out.description) = match (p.http, p.error) {
                (Some(code), _) if code >= 500 => ("degraded", format!("Le site répond avec une erreur (code {code}).")),
                (Some(_), _) if p.ms.unwrap_or(0) > 3000 => ("degraded", "Le site répond, mais lentement.".into()),
                (Some(_), _) => ("ok", "Le site répond normalement depuis ton PC.".into()),
                (None, Some(e)) => ("down", e),
                (None, None) => ("unknown", String::new()),
            };
        }
    }
    out
}

/// Vérifie tous les services en parallèle.
#[tauri::command]
pub async fn services_status(checks: Vec<Check>) -> Result<Vec<ServiceStatus>, String> {
    if checks.len() > 80 {
        return Err("Trop de services à la fois.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let c = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(6))
            .connect_timeout(Duration::from_secs(5))
            .redirect(reqwest::redirect::Policy::limited(5))
            .user_agent(UA)
            .default_headers({
                let mut h = reqwest::header::HeaderMap::new();
                h.insert(reqwest::header::ACCEPT_LANGUAGE, reqwest::header::HeaderValue::from_static("fr-FR,fr;q=0.9,en;q=0.8"));
                h
            })
            .build()
            .map_err(|e| e.to_string())?;
        let out = std::thread::scope(|s| {
            let handles: Vec<_> = checks.iter().map(|chk| s.spawn(|| check(&c, chk))).collect();
            handles
                .into_iter()
                .zip(checks.iter())
                .map(|(h, chk)| h.join().unwrap_or_else(|_| ServiceStatus { id: chk.id.clone(), source: "probe", status: "unknown", ..Default::default() }))
                .collect()
        });
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}
