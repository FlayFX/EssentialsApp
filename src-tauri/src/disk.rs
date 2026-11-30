//! Analyse de l'occupation d'un disque ou d'un dossier (module « Disque »).
//!
//! Toute l'arborescence est parcourue pour avoir des tailles exactes, mais
//! seuls `depth` niveaux sont renvoyés à l'interface, et dans chaque dossier
//! seuls les `MAX_CHILDREN` plus gros éléments ; le reste est regroupé.

use serde::Serialize;
use std::fs;
use std::path::Path;

const MAX_CHILDREN: usize = 40;

#[derive(Serialize)]
pub struct DiskNode {
    name: String,
    path: String,
    size: u64,
    files: u64,
    is_dir: bool,
    /// Vrai pour le nœud qui regroupe les petits éléments.
    grouped: bool,
    children: Vec<DiskNode>,
}

/// Identifiant du disque d'un dossier, pour ne pas sortir du disque analysé
/// (sous Linux/macOS, `/proc`, `/sys` ou un disque monté ailleurs).
#[cfg(unix)]
fn device_of(meta: &fs::Metadata) -> u64 {
    use std::os::unix::fs::MetadataExt;
    meta.dev()
}
#[cfg(not(unix))]
fn device_of(_meta: &fs::Metadata) -> u64 {
    0
}

fn scan(path: &Path, depth: u32, device: u64) -> DiskNode {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned());
    let mut node = DiskNode {
        name,
        path: path.to_string_lossy().into_owned(),
        size: 0,
        files: 0,
        is_dir: true,
        grouped: false,
        children: Vec::new(),
    };
    let Ok(entries) = fs::read_dir(path) else {
        return node;
    };
    let mut children = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        let Ok(meta) = p.symlink_metadata() else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let child = if meta.is_dir() {
            if device_of(&meta) != device {
                continue;
            }
            scan(&p, depth.saturating_sub(1), device)
        } else {
            DiskNode {
                name: entry.file_name().to_string_lossy().into_owned(),
                path: p.to_string_lossy().into_owned(),
                size: meta.len(),
                files: 1,
                is_dir: false,
                grouped: false,
                children: Vec::new(),
            }
        };
        node.size += child.size;
        node.files += child.files;
        children.push(child);
    }
    if depth > 0 {
        children.sort_by(|a, b| b.size.cmp(&a.size));
        if children.len() > MAX_CHILDREN {
            let rest = children.split_off(MAX_CHILDREN);
            children.push(DiskNode {
                name: format!("{} autres éléments", rest.len()),
                path: node.path.clone(),
                size: rest.iter().map(|c| c.size).sum(),
                files: rest.iter().map(|c| c.files).sum(),
                is_dir: false,
                grouped: true,
                children: Vec::new(),
            });
        }
        node.children = children;
    }
    node
}

#[tauri::command]
pub async fn disk_scan(path: String, depth: Option<u32>) -> Result<DiskNode, String> {
    let depth = depth.unwrap_or(3).min(6);
    tauri::async_runtime::spawn_blocking(move || {
        let p = Path::new(&path);
        let meta = fs::metadata(p).map_err(|_| format!("Dossier introuvable : {path}"))?;
        if !meta.is_dir() {
            return Err(format!("Dossier introuvable : {path}"));
        }
        Ok(scan(p, depth, device_of(&meta)))
    })
    .await
    .map_err(|e| e.to_string())?
}
