//! App Dessin : les dessins sont des documents JSON enregistrés dans
//! `<données>/EssentialsApp/drawings`, avec une miniature PNG et un petit
//! fichier de métadonnées (nom, pages, dates) pour lister vite sans relire
//! les documents (qui peuvent contenir des images).

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Serialize, Deserialize, Clone)]
pub struct DrawingMeta {
    id: String,
    name: String,
    pages: u32,
    /// Millisecondes depuis l'époque Unix.
    created: u64,
    updated: u64,
    /// Miniature en data URL (vide s'il n'y en a pas encore).
    #[serde(default, skip_deserializing)]
    thumb: String,
}

/// Taille maximale d'un document (images importées comprises).
const MAX_DOC: usize = 60 * 1024 * 1024;
const MAX_THUMB: usize = 4 * 1024 * 1024;

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn root() -> Result<PathBuf, String> {
    let dir = dirs::data_dir()
        .ok_or("Dossier de données introuvable")?
        .join("EssentialsApp")
        .join("drawings");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Identifiants : a-z, 0-9 et tirets, 1 à 64 caractères (pas de chemin possible).
fn check_id(id: &str) -> Result<(), String> {
    let ok = !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if ok {
        Ok(())
    } else {
        Err("Identifiant de dessin invalide".into())
    }
}

fn clean_name(name: &str) -> String {
    let n: String = name
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(120)
        .collect();
    if n.is_empty() {
        "Sans titre".into()
    } else {
        n
    }
}

/// Écriture atomique : fichier temporaire puis renommage.
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn read_meta(dir: &Path, id: &str) -> Option<DrawingMeta> {
    let raw = fs::read_to_string(dir.join(format!("{id}.meta.json"))).ok()?;
    serde_json::from_str(&raw).ok()
}

fn write_meta(dir: &Path, m: &DrawingMeta) -> Result<(), String> {
    let raw = serde_json::to_vec(m).map_err(|e| e.to_string())?;
    write_atomic(&dir.join(format!("{}.meta.json", m.id)), &raw)
}

fn thumb_url(dir: &Path, id: &str) -> String {
    use base64::Engine;
    match fs::read(dir.join(format!("{id}.png"))) {
        Ok(b) if !b.is_empty() => format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(b)
        ),
        _ => String::new(),
    }
}

/// Liste des dessins, du plus récent au plus ancien, avec leur miniature.
#[tauri::command]
pub async fn drawings_list() -> Result<Vec<DrawingMeta>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let dir = root()?;
        let mut out = Vec::new();
        for entry in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some(id) = name.strip_suffix(".meta.json") else {
                continue;
            };
            if check_id(id).is_err() || !dir.join(format!("{id}.json")).is_file() {
                continue;
            }
            if let Some(mut m) = read_meta(&dir, id) {
                m.id = id.to_string();
                m.thumb = thumb_url(&dir, id);
                out.push(m);
            }
        }
        out.sort_by(|a, b| b.updated.cmp(&a.updated));
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Document JSON d'un dessin (chaîne vide s'il n'existe pas).
#[tauri::command]
pub async fn drawings_load(id: String) -> Result<String, String> {
    check_id(&id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let p = root()?.join(format!("{id}.json"));
        if !p.is_file() {
            return Ok(String::new());
        }
        fs::read_to_string(p).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Enregistre un dessin : document, métadonnées et (si fournie) miniature PNG en data URL.
#[tauri::command]
pub async fn drawings_save(
    id: String,
    name: String,
    pages: u32,
    doc: String,
    thumb: Option<String>,
) -> Result<u64, String> {
    check_id(&id)?;
    if doc.len() > MAX_DOC {
        return Err("Dessin trop lourd (60 Mo maximum). Retire quelques images.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine;
        let dir = root()?;
        write_atomic(&dir.join(format!("{id}.json")), doc.as_bytes())?;
        if let Some(t) = thumb.filter(|t| !t.is_empty() && t.len() <= MAX_THUMB) {
            if let Some((_, b64)) = t.split_once(";base64,") {
                if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) {
                    write_atomic(&dir.join(format!("{id}.png")), &bytes)?;
                }
            }
        }
        let now = now_ms();
        let created = read_meta(&dir, &id).map(|m| m.created).unwrap_or(now);
        write_meta(
            &dir,
            &DrawingMeta {
                id,
                name: clean_name(&name),
                pages,
                created,
                updated: now,
                thumb: String::new(),
            },
        )?;
        Ok(now)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Renomme un dessin (métadonnées et document).
#[tauri::command]
pub async fn drawings_rename(id: String, name: String) -> Result<(), String> {
    check_id(&id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let dir = root()?;
        let mut m = read_meta(&dir, &id).ok_or("Dessin introuvable")?;
        m.name = clean_name(&name);
        let doc_path = dir.join(format!("{id}.json"));
        let raw = fs::read_to_string(&doc_path).map_err(|e| e.to_string())?;
        if let Ok(mut v) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(o) = v.as_object_mut() {
                o.insert("name".into(), serde_json::Value::String(m.name.clone()));
                let out = serde_json::to_vec(&v).map_err(|e| e.to_string())?;
                write_atomic(&doc_path, &out)?;
            }
        }
        write_meta(&dir, &m)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Copie un dessin sous un nouvel identifiant et un nouveau nom.
#[tauri::command]
pub async fn drawings_duplicate(id: String, new_id: String, name: String) -> Result<(), String> {
    check_id(&id)?;
    check_id(&new_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let dir = root()?;
        let raw = fs::read_to_string(dir.join(format!("{id}.json"))).map_err(|e| e.to_string())?;
        let mut v: serde_json::Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
        let name = clean_name(&name);
        let pages = v
            .get("pages")
            .and_then(|p| p.as_array())
            .map(|a| a.len() as u32)
            .unwrap_or(1);
        if let Some(o) = v.as_object_mut() {
            o.insert("id".into(), serde_json::Value::String(new_id.clone()));
            o.insert("name".into(), serde_json::Value::String(name.clone()));
        }
        let out = serde_json::to_vec(&v).map_err(|e| e.to_string())?;
        write_atomic(&dir.join(format!("{new_id}.json")), &out)?;
        let _ = fs::copy(
            dir.join(format!("{id}.png")),
            dir.join(format!("{new_id}.png")),
        );
        let now = now_ms();
        write_meta(
            &dir,
            &DrawingMeta {
                id: new_id,
                name,
                pages,
                created: now,
                updated: now,
                thumb: String::new(),
            },
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Supprime un dessin (document, miniature, métadonnées).
#[tauri::command]
pub async fn drawings_delete(id: String) -> Result<(), String> {
    check_id(&id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let dir = root()?;
        for ext in ["json", "png", "meta.json"] {
            let p = dir.join(format!("{id}.{ext}"));
            if p.exists() {
                fs::remove_file(p).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    #[test]
    fn ids() {
        assert!(super::check_id("abc-123").is_ok());
        assert!(super::check_id("").is_err());
        assert!(super::check_id("../x").is_err());
        assert!(super::check_id("Abc").is_err());
        assert!(super::check_id("a\\b").is_err());
    }
}
