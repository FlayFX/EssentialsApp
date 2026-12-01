//! Test de débit (module « Test de débit »), avec les serveurs de mesure
//! publics de Cloudflare (speed.cloudflare.com) :
//! - latence : petites requêtes vides, la durée côté serveur est retirée ;
//! - téléchargement : plusieurs flux en parallèle pendant quelques secondes ;
//! - envoi : idem, en envoyant des données.
//!
//! La progression est envoyée en direct à l'interface par un canal Tauri.
//! Le test entier dure environ 15 s au maximum.

use serde::Serialize;
use std::io::Read;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::Channel;

const BASE: &str = "https://speed.cloudflare.com";
const STREAMS: usize = 4;
const PHASE: Duration = Duration::from_secs(6);
/// Début de chaque phase ignoré (montée en régime de la connexion).
const WARMUP: Duration = Duration::from_millis(1200);
const DOWN_CHUNK: u64 = 25_000_000;
const UP_CHUNK: u64 = 2_000_000;

static RUNNING: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Clone, Default)]
pub struct SpeedProgress {
    /// « ping », « download », « upload » ou « done ».
    phase: &'static str,
    /// Débit instantané (Mbit/s) pendant le téléchargement ou l'envoi.
    mbps: f64,
    /// Avancement de la phase, 0 à 1.
    progress: f64,
    ping: Option<f64>,
    jitter: Option<f64>,
    download: Option<f64>,
    upload: Option<f64>,
}

#[derive(Serialize, Clone, Default)]
pub struct SpeedResult {
    ping: f64,
    jitter: f64,
    download: f64,
    upload: f64,
    /// Ville du serveur de mesure (ex. « Paris »).
    server: String,
    /// Fournisseur d'accès vu par Cloudflare (ex. « Orange »).
    isp: String,
}

struct RunGuard;
impl Drop for RunGuard {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

fn client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(20))
        .connect_timeout(Duration::from_secs(6))
        .user_agent("EssentialsApp speedtest")
        .build()
        .map_err(|e| e.to_string())
}

fn cancelled() -> bool {
    CANCEL.load(Ordering::SeqCst)
}

/// Fournisseur et ville du serveur (facultatif : vide si indisponible).
fn meta(c: &reqwest::blocking::Client) -> (String, String) {
    let Ok(v) = c
        .get(format!("{BASE}/meta"))
        .timeout(Duration::from_secs(4))
        .send()
        .and_then(|r| r.bytes())
        .map_err(|e| e.to_string())
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).map_err(|e| e.to_string()))
    else {
        return (String::new(), String::new());
    };
    let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let city = s("city");
    let colo = s("colo");
    let server = match (city.is_empty(), colo.is_empty()) {
        (false, false) => format!("{city} ({colo})"),
        (false, true) => city,
        _ => colo,
    };
    (server, s("asOrganization"))
}

/// Durée de traitement annoncée par le serveur (en-tête Server-Timing), en ms.
fn server_ms(r: &reqwest::blocking::Response) -> f64 {
    r.headers()
        .get("server-timing")
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.split("dur=").nth(1))
        .and_then(|d| d.split([',', ';']).next())
        .and_then(|d| d.trim().parse::<f64>().ok())
        .unwrap_or(0.0)
}

/// Latence (médiane) et gigue (écart moyen entre deux mesures), en ms.
fn latency(c: &reqwest::blocking::Client, ch: &Channel<SpeedProgress>) -> Result<(f64, f64), String> {
    const N: usize = 12;
    let mut rtts: Vec<f64> = Vec::new();
    for i in 0..N {
        if cancelled() {
            return Err("Test annulé.".into());
        }
        let t = Instant::now();
        let Ok(r) = c.get(format!("{BASE}/__down?bytes=0")).timeout(Duration::from_secs(4)).send() else { continue };
        let ms = t.elapsed().as_secs_f64() * 1000.0;
        let srv = server_ms(&r);
        let _ = r.bytes();
        // La première requête ouvre la connexion (TLS) : pas représentative.
        if i > 0 {
            rtts.push((ms - srv).max(0.5));
        }
        let _ = ch.send(SpeedProgress { phase: "ping", progress: (i + 1) as f64 / N as f64, ping: median(&rtts), ..Default::default() });
    }
    if rtts.len() < 3 {
        return Err("Impossible de joindre le serveur de test. Vérifie ta connexion internet.".into());
    }
    let jitter = rtts.windows(2).map(|w| (w[1] - w[0]).abs()).sum::<f64>() / (rtts.len() - 1) as f64;
    Ok((median(&rtts).unwrap_or(0.0), jitter))
}

fn median(v: &[f64]) -> Option<f64> {
    if v.is_empty() {
        return None;
    }
    let mut s = v.to_vec();
    s.sort_by(|a, b| a.total_cmp(b));
    Some(s[s.len() / 2])
}

/// Données envoyées pendant le test d'envoi (compte les octets au passage).
struct Payload {
    left: u64,
    sent: Arc<AtomicU64>,
    stop: Arc<AtomicBool>,
}

impl Read for Payload {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        if self.stop.load(Ordering::SeqCst) {
            return Err(std::io::Error::other("arrêt"));
        }
        let n = (buf.len() as u64).min(self.left).min(64 * 1024) as usize;
        for (i, b) in buf[..n].iter_mut().enumerate() {
            *b = (i % 251) as u8;
        }
        self.left -= n as u64;
        self.sent.fetch_add(n as u64, Ordering::Relaxed);
        Ok(n)
    }
}

/// Une phase de débit : `STREAMS` flux en parallèle pendant `PHASE`.
/// Renvoie le débit moyen (Mbit/s) après la montée en régime.
fn throughput(c: &reqwest::blocking::Client, ch: &Channel<SpeedProgress>, upload: bool, base: SpeedProgress) -> Result<f64, String> {
    let bytes = Arc::new(AtomicU64::new(0));
    let stop = Arc::new(AtomicBool::new(false));
    let errors = Arc::new(AtomicU64::new(0));
    // Envois terminés (accusés par le serveur) : plus justes que les octets
    // simplement confiés au système, qui en garde une partie en mémoire.
    let done: Arc<Mutex<Vec<Instant>>> = Arc::new(Mutex::new(Vec::new()));
    for _ in 0..STREAMS {
        let (c, bytes, stop, errors, done) = (c.clone(), bytes.clone(), stop.clone(), errors.clone(), done.clone());
        // Fils détachés : ils s'arrêtent d'eux-mêmes au signal (ou au délai max).
        std::thread::spawn(move || {
            let mut buf = vec![0u8; 64 * 1024];
            while !stop.load(Ordering::SeqCst) {
                let ok = if upload {
                    let body = reqwest::blocking::Body::sized(Payload { left: UP_CHUNK, sent: bytes.clone(), stop: stop.clone() }, UP_CHUNK);
                    let ok = c.post(format!("{BASE}/__up")).header("content-type", "application/octet-stream").body(body).send().is_ok_and(|r| r.status().is_success());
                    if ok {
                        done.lock().unwrap_or_else(|e| e.into_inner()).push(Instant::now());
                    }
                    ok
                } else {
                    match c.get(format!("{BASE}/__down?bytes={DOWN_CHUNK}")).send() {
                        Ok(mut r) if r.status().is_success() => {
                            loop {
                                if stop.load(Ordering::SeqCst) {
                                    break;
                                }
                                match r.read(&mut buf) {
                                    Ok(0) | Err(_) => break,
                                    Ok(n) => {
                                        bytes.fetch_add(n as u64, Ordering::Relaxed);
                                    }
                                }
                            }
                            true
                        }
                        _ => false,
                    }
                };
                if !ok && !stop.load(Ordering::SeqCst) {
                    errors.fetch_add(1, Ordering::Relaxed);
                    std::thread::sleep(Duration::from_millis(300));
                }
            }
        });
    }

    let start = Instant::now();
    let mut samples: Vec<(Instant, u64)> = vec![(start, 0)];
    let mut warm: Option<(Instant, u64)> = None;
    let phase = if upload { "upload" } else { "download" };
    let result = loop {
        std::thread::sleep(Duration::from_millis(150));
        let now = Instant::now();
        let total = bytes.load(Ordering::Relaxed);
        samples.push((now, total));
        if warm.is_none() && now - start >= WARMUP {
            warm = Some((now, total));
        }
        // Débit instantané : sur la dernière seconde environ.
        let window = Duration::from_millis(if upload { 1500 } else { 900 });
        let (t0, b0) = samples.iter().rev().find(|(t, _)| now - *t >= window).copied().unwrap_or(samples[0]);
        let secs = (now - t0).as_secs_f64().max(0.05);
        let mbps = (total - b0) as f64 * 8.0 / secs / 1e6;
        let elapsed = now - start;
        let mut p = base.clone();
        p.phase = phase;
        p.mbps = mbps;
        p.progress = (elapsed.as_secs_f64() / PHASE.as_secs_f64()).min(1.0);
        let _ = ch.send(p);
        if cancelled() {
            break Err("Test annulé.".to_string());
        }
        if errors.load(Ordering::Relaxed) >= 12 && total == 0 {
            break Err("Le serveur de test ne répond pas. Vérifie ta connexion internet.".to_string());
        }
        if elapsed >= PHASE {
            let (wt, wb) = warm.unwrap_or((start, 0));
            let secs = (now - wt).as_secs_f64().max(0.1);
            let finished = done.lock().unwrap_or_else(|e| e.into_inner()).iter().filter(|t| **t > wt).count() as u64;
            break Ok(if upload && finished >= 8 {
                (finished * UP_CHUNK) as f64 * 8.0 / secs / 1e6
            } else {
                (total - wb) as f64 * 8.0 / secs / 1e6
            });
        }
    };
    stop.store(true, Ordering::SeqCst);
    result
}

fn run(ch: Channel<SpeedProgress>) -> Result<SpeedResult, String> {
    let c = client()?;
    let (server, isp) = meta(&c);
    let (ping, jitter) = latency(&c, &ch)?;
    let mut base = SpeedProgress { ping: Some(ping), jitter: Some(jitter), ..Default::default() };
    let download = throughput(&c, &ch, false, base.clone())?;
    base.download = Some(download);
    let upload = throughput(&c, &ch, true, base.clone())?;
    base.upload = Some(upload);
    base.phase = "done";
    base.progress = 1.0;
    let _ = ch.send(base);
    Ok(SpeedResult { ping, jitter, download, upload, server, isp })
}

/// Lance un test complet ; la progression arrive sur `on_progress`.
#[tauri::command]
pub async fn speedtest_run(on_progress: Channel<SpeedProgress>) -> Result<SpeedResult, String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("Un test est déjà en cours.".into());
    }
    CANCEL.store(false, Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = RunGuard;
        run(on_progress)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Arrête le test en cours.
#[tauri::command]
pub async fn speedtest_cancel() {
    CANCEL.store(true, Ordering::SeqCst);
}
