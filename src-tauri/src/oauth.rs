//! Connexion OAuth (ex. Spotify) : l'app ouvre la page de connexion dans le
//! navigateur, puis attend le retour sur http://127.0.0.1:<port>/callback.

use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::time::{Duration, Instant};

#[derive(Serialize)]
pub struct OAuthResult {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

fn decode(s: &str) -> String {
    let bytes = s.replace('+', " ").into_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) =
                u8::from_str_radix(std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or(""), 16)
            {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Attend (5 min max) la redirection OAuth sur le port donné.
#[tauri::command]
pub async fn oauth_listen(port: u16) -> Result<OAuthResult, String> {
    if port < 1024 {
        return Err("Port invalide".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let listener = TcpListener::bind(("127.0.0.1", port)).map_err(|e| format!("Port {port} occupé : {e}"))?;
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let start = Instant::now();
        loop {
            if start.elapsed() > Duration::from_secs(300) {
                return Err("Délai de connexion dépassé".into());
            }
            let (mut stream, _) = match listener.accept() {
                Ok(s) => s,
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(150));
                    continue;
                }
                Err(e) => return Err(e.to_string()),
            };
            let _ = stream.set_nonblocking(false);
            let mut line = String::new();
            BufReader::new(&stream).read_line(&mut line).map_err(|e| e.to_string())?;
            // GET /callback?code=...&state=... HTTP/1.1
            let target = line.split_whitespace().nth(1).unwrap_or("");
            if !target.starts_with("/callback") {
                let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
                continue;
            }
            let query = target.split_once('?').map(|(_, q)| q).unwrap_or("");
            let mut res = OAuthResult { code: None, state: None, error: None };
            for pair in query.split('&') {
                let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
                match k {
                    "code" => res.code = Some(decode(v)),
                    "state" => res.state = Some(decode(v)),
                    "error" => res.error = Some(decode(v)),
                    _ => {}
                }
            }
            let body = "<html><body style=\"font-family:sans-serif;text-align:center;padding:60px\">\
                <h2>Connexion terminée ✅</h2><p>Tu peux fermer cet onglet et revenir à EssentialsApp.</p></body></html>";
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\r\n{body}",
                body.len()
            );
            return Ok(res);
        }
    })
    .await
    .map_err(|e| e.to_string())?
}
