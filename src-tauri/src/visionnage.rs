//! Visionnage : récupère les catalogues publics (classements iTunes, TMDB,
//! tendances YouTube) depuis le cœur, pour éviter les blocages CORS de
//! l'interface. Seuls quelques hôtes connus sont autorisés.

use std::io::Read;
use std::time::Duration;

/// Hôtes que l'interface peut interroger (HTTPS uniquement).
const ALLOWED_HOSTS: &[&str] = &[
    "itunes.apple.com",
    "api.themoviedb.org",
    "www.googleapis.com",
    "youtube.googleapis.com",
];

/// Taille maximale d'une réponse (les flux font quelques centaines de Ko).
const MAX_BYTES: u64 = 8 * 1024 * 1024;

fn allowed(url: &reqwest::Url) -> bool {
    url.scheme() == "https" && url.host_str().is_some_and(|h| ALLOWED_HOSTS.contains(&h))
}

fn fetch(url: reqwest::Url) -> Result<String, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("EssentialsApp/Visionnage")
        // Une redirection ne peut pas sortir de la liste des hôtes autorisés.
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 5 && allowed(attempt.url()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|e| e.to_string())?;
    let res = client
        .get(url)
        .header("Accept", "application/json")
        .send()
        .map_err(|e| format!("Réseau indisponible : {e}"))?;
    let status = res.status();
    let mut buf = Vec::new();
    res.take(MAX_BYTES + 1)
        .read_to_end(&mut buf)
        .map_err(|e| format!("Lecture impossible : {e}"))?;
    if buf.len() as u64 > MAX_BYTES {
        return Err("Réponse trop volumineuse.".into());
    }
    let text = String::from_utf8_lossy(&buf).into_owned();
    if !status.is_success() {
        return Err(format!(
            "Le service a répondu {} : {}",
            status.as_u16(),
            text.chars().take(300).collect::<String>()
        ));
    }
    Ok(text)
}

/// Télécharge `url` (JSON) et renvoie le texte brut.
#[tauri::command]
pub async fn visionnage_fetch(url: String) -> Result<String, String> {
    let parsed = reqwest::Url::parse(&url).map_err(|_| "Adresse invalide.".to_string())?;
    if !allowed(&parsed) {
        return Err("Adresse non autorisée pour Visionnage.".into());
    }
    tauri::async_runtime::spawn_blocking(move || fetch(parsed))
        .await
        .map_err(|e| e.to_string())?
}
