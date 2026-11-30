//! Fichiers de l'utilisateur : dossiers personnels, fichiers récents, images.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Serialize)]
pub struct FolderInfo {
    id: &'static str,
    label: &'static str,
    path: String,
}

#[derive(Serialize)]
pub struct FileEntry {
    name: String,
    path: String,
    /// Secondes depuis l'époque Unix.
    modified: u64,
    size: u64,
}

fn modified_secs(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[tauri::command]
pub fn user_folders() -> Vec<FolderInfo> {
    let list: [(&str, &str, Option<PathBuf>); 7] = [
        ("home", "Dossier personnel", dirs::home_dir()),
        ("desktop", "Bureau", dirs::desktop_dir()),
        ("documents", "Documents", dirs::document_dir()),
        ("downloads", "Téléchargements", dirs::download_dir()),
        ("pictures", "Images", dirs::picture_dir()),
        ("music", "Musique", dirs::audio_dir()),
        ("videos", "Vidéos", dirs::video_dir()),
    ];
    list.into_iter()
        .filter_map(|(id, label, p)| {
            p.filter(|p| p.is_dir()).map(|p| FolderInfo {
                id,
                label,
                path: p.to_string_lossy().into_owned(),
            })
        })
        .collect()
}

/// Décode les séquences %XX d'une URL `file://`.
#[cfg(all(unix, not(target_os = "macos")))]
fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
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

fn recent_paths() -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        // Raccourcis .lnk créés par l'Explorateur Windows.
        let Some(dir) = dirs::data_dir().map(|d| d.join("Microsoft/Windows/Recent")) else {
            return Vec::new();
        };
        return fs::read_dir(dir)
            .map(|it| {
                it.flatten()
                    .map(|e| e.path())
                    .filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("lnk")))
                    .collect()
            })
            .unwrap_or_default();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        // Liste standard freedesktop.
        let Some(file) = dirs::data_dir().map(|d| d.join("recently-used.xbel")) else {
            return Vec::new();
        };
        let Ok(xml) = fs::read_to_string(file) else {
            return Vec::new();
        };
        return xml
            .split("href=\"file://")
            .skip(1)
            .filter_map(|chunk| chunk.split('"').next())
            .map(|url| PathBuf::from(percent_decode(url)))
            .collect();
    }
    #[allow(unreachable_code)]
    Vec::new()
}

#[tauri::command]
pub fn recent_files(limit: Option<usize>) -> Vec<FileEntry> {
    let mut out: Vec<FileEntry> = recent_paths()
        .into_iter()
        .filter_map(|p| {
            let meta = fs::metadata(&p).ok()?;
            if meta.is_dir() && !cfg!(windows) {
                return None;
            }
            let name = p.file_stem()?.to_string_lossy().into_owned();
            Some(FileEntry {
                name,
                path: p.to_string_lossy().into_owned(),
                modified: modified_secs(&meta),
                size: meta.len(),
            })
        })
        .collect();
    out.sort_by(|a, b| b.modified.cmp(&a.modified));
    out.dedup_by(|a, b| a.path == b.path);
    out.truncate(limit.unwrap_or(50));
    out
}

const IMAGE_EXT: &[&str] = &["jpg", "jpeg", "png", "gif", "webp", "bmp", "avif"];

fn is_image(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| IMAGE_EXT.iter().any(|x| x.eq_ignore_ascii_case(e)))
}

/// Images du dossier (et de ses sous-dossiers directs), plus récentes d'abord.
#[tauri::command]
pub async fn list_images(dir: String, limit: Option<usize>) -> Result<Vec<FileEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&dir);
        if !root.is_dir() {
            return Err(format!("Dossier introuvable : {dir}"));
        }
        let mut out = Vec::new();
        let mut dirs_to_visit = vec![(root, 0u8)];
        while let Some((d, level)) = dirs_to_visit.pop() {
            let Ok(entries) = fs::read_dir(&d) else {
                continue;
            };
            for e in entries.flatten() {
                let p = e.path();
                let Ok(meta) = p.symlink_metadata() else {
                    continue;
                };
                if meta.is_dir() && level < 1 {
                    dirs_to_visit.push((p, level + 1));
                } else if meta.is_file() && is_image(&p) {
                    out.push(FileEntry {
                        name: e.file_name().to_string_lossy().into_owned(),
                        path: p.to_string_lossy().into_owned(),
                        modified: modified_secs(&meta),
                        size: meta.len(),
                    });
                }
            }
        }
        out.sort_by(|a, b| b.modified.cmp(&a.modified));
        out.truncate(limit.unwrap_or(500));
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Lecture / écriture d'un fichier texte choisi par l'utilisateur dans une
/// boîte de dialogue (import / export de thèmes et de dispositions).
#[tauri::command]
pub fn read_text_file(path: String) -> Result<String, String> {
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > 5 * 1024 * 1024 {
        return Err("Fichier trop volumineux".into());
    }
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_text_file(path: String, contents: String) -> Result<(), String> {
    fs::write(&path, contents).map_err(|e| e.to_string())
}

/// Copie une image choisie par l'utilisateur dans le dossier de l'app pour
/// l'utiliser comme fond d'écran (affichable quel que soit son emplacement).
#[tauri::command]
pub fn wallpaper_import(app: tauri::AppHandle, path: String) -> Result<String, String> {
    use tauri::Manager;
    let src = PathBuf::from(&path);
    if !src.is_file() || !is_image(&src) {
        return Err("Choisis une image (png, jpg, webp, gif, bmp).".into());
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("wallpapers");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let name = format!(
        "{}-{}",
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0),
        src.file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "image".into())
    );
    let dest = dir.join(name);
    fs::copy(&src, &dest).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

/// Lit une image choisie par l'utilisateur (éditeur photo) sous forme de data URL.
#[tauri::command]
pub fn image_read(path: String) -> Result<String, String> {
    use base64::Engine;
    let p = PathBuf::from(&path);
    if !is_image(&p) {
        return Err("Ce fichier n'est pas une image prise en charge.".into());
    }
    let meta = fs::metadata(&p).map_err(|e| e.to_string())?;
    if meta.len() > 80 * 1024 * 1024 {
        return Err("Image trop lourde (80 Mo maximum).".into());
    }
    let mime = match p
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_lowercase)
        .as_deref()
    {
        Some("png") => "image/png",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("bmp") => "image/bmp",
        Some("avif") => "image/avif",
        _ => "image/jpeg",
    };
    let bytes = fs::read(&p).map_err(|e| e.to_string())?;
    Ok(format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

/// Enregistre une image (data URL) à l'emplacement choisi dans la boîte « Enregistrer sous ».
#[tauri::command]
pub fn image_save(path: String, data_url: String) -> Result<(), String> {
    use base64::Engine;
    let p = PathBuf::from(&path);
    if !matches!(
        p.extension()
            .and_then(|e| e.to_str())
            .map(str::to_lowercase)
            .as_deref(),
        Some("png" | "jpg" | "jpeg" | "webp")
    ) {
        return Err("Choisis une extension .png, .jpg ou .webp".into());
    }
    let b64 = data_url
        .split_once(";base64,")
        .map(|(_, b)| b)
        .ok_or("Image invalide")?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| e.to_string())?;
    fs::write(&p, bytes).map_err(|e| e.to_string())
}
