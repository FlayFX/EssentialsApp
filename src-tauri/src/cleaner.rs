//! Nettoyage des fichiers temporaires.
//!
//! Sécurité : le frontend ne peut jamais envoyer un chemin arbitraire, seulement
//! l'identifiant d'une cible définie ici. Seuls les fichiers non modifiés depuis
//! `MIN_AGE` sont supprimés, pour ne pas casser un programme en cours d'exécution.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const MIN_AGE: Duration = Duration::from_secs(24 * 60 * 60);

struct Target {
    id: &'static str,
    label: &'static str,
    description: &'static str,
    path: PathBuf,
}

fn targets() -> Vec<Target> {
    let mut t = vec![Target {
        id: "user_temp",
        label: "Fichiers temporaires",
        description: "Dossier temporaire de l'utilisateur",
        path: std::env::temp_dir(),
    }];

    #[cfg(windows)]
    {
        if let Ok(root) = std::env::var("SystemRoot") {
            t.push(Target {
                id: "windows_temp",
                label: "Temporaires Windows",
                description: "C:\\Windows\\Temp (droits administrateur conseillés)",
                path: PathBuf::from(root).join("Temp"),
            });
        }
        if let Some(local) = dirs::data_local_dir() {
            t.push(Target {
                id: "inet_cache",
                label: "Cache Internet (Edge / IE)",
                description: "Fichiers Internet temporaires",
                path: local.join("Microsoft").join("Windows").join("INetCache"),
            });
            t.push(Target {
                id: "crash_dumps",
                label: "Rapports de plantage",
                description: "Fichiers CrashDumps",
                path: local.join("CrashDumps"),
            });
        }
    }

    #[cfg(not(windows))]
    {
        if let Some(cache) = dirs::cache_dir() {
            t.push(Target {
                id: "thumbnails",
                label: "Cache des miniatures",
                description: "Aperçus d'images générés par le gestionnaire de fichiers",
                path: cache.join("thumbnails"),
            });
        }
    }

    t
}

#[derive(Serialize, Default)]
pub struct ScanResult {
    id: String,
    label: String,
    description: String,
    path: String,
    exists: bool,
    files: u64,
    bytes: u64,
}

#[derive(Serialize, Default)]
pub struct CleanResult {
    id: String,
    deleted_files: u64,
    freed_bytes: u64,
    skipped: u64,
}

fn is_old_enough(meta: &fs::Metadata) -> bool {
    meta.modified()
        .ok()
        .and_then(|m| SystemTime::now().duration_since(m).ok())
        .is_some_and(|age| age >= MIN_AGE)
}

/// Parcourt `dir` sans suivre les liens symboliques.
/// Si `delete` est vrai, supprime les fichiers assez anciens.
fn walk(dir: &Path, delete: bool, files: &mut u64, bytes: &mut u64, skipped: &mut u64) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(meta) = entry.path().symlink_metadata() else {
            continue;
        };
        let path = entry.path();
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            walk(&path, delete, files, bytes, skipped);
            if delete {
                // Ne réussit que si le dossier est vide.
                let _ = fs::remove_dir(&path);
            }
        } else if is_old_enough(&meta) {
            if !delete || fs::remove_file(&path).is_ok() {
                *files += 1;
                *bytes += meta.len();
            } else {
                *skipped += 1;
            }
        }
    }
}

fn scan_all() -> Vec<ScanResult> {
    targets()
        .into_iter()
        .map(|t| {
            let mut r = ScanResult {
                id: t.id.into(),
                label: t.label.into(),
                description: t.description.into(),
                path: t.path.to_string_lossy().into_owned(),
                exists: t.path.is_dir(),
                ..Default::default()
            };
            let mut skipped = 0;
            walk(&t.path, false, &mut r.files, &mut r.bytes, &mut skipped);
            r
        })
        .collect()
}

fn clean_ids(ids: Vec<String>) -> Vec<CleanResult> {
    targets()
        .into_iter()
        .filter(|t| ids.iter().any(|id| id == t.id))
        .map(|t| {
            let mut r = CleanResult {
                id: t.id.into(),
                ..Default::default()
            };
            walk(
                &t.path,
                true,
                &mut r.deleted_files,
                &mut r.freed_bytes,
                &mut r.skipped,
            );
            r
        })
        .collect()
}

#[tauri::command]
pub async fn scan_junk() -> Result<Vec<ScanResult>, String> {
    tauri::async_runtime::spawn_blocking(scan_all)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn clean_junk(ids: Vec<String>) -> Result<Vec<CleanResult>, String> {
    tauri::async_runtime::spawn_blocking(move || clean_ids(ids))
        .await
        .map_err(|e| e.to_string())
}
