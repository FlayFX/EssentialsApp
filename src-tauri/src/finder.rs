//! Recherche de fichiers instantanée, façon Everything.
//!
//! Au démarrage, un fil d'exécution parcourt les disques et garde en mémoire
//! le nom de chaque fichier et dossier (sous forme compacte : un nom + l'index
//! du dossier parent). Une recherche parcourt ensuite cette liste en quelques
//! millisecondes, sans toucher au disque. L'index est refait toutes les 20 min.
//!
//! Dossiers ignorés : corbeille, informations système, `node_modules`, `.git`,
//! et sous Windows `WinSxS` / `Installer` (des centaines de milliers de
//! fichiers système qui noieraient les résultats).

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const NO_PARENT: u32 = u32::MAX;
const REFRESH: Duration = Duration::from_secs(20 * 60);

struct Entry {
    parent: u32,
    name_start: u32,
    name_len: u16,
    is_dir: bool,
}

/// Index compact : tous les noms bout à bout dans une seule chaîne.
#[derive(Default)]
struct Index {
    entries: Vec<Entry>,
    names: String,
    /// Les mêmes noms en minuscules, pour comparer sans tenir compte de la casse.
    lower: String,
    /// Chemin complet des racines (C:\, D:\, dossier personnel…).
    roots: Vec<(u32, String)>,
    built_at: u64,
    took_ms: u64,
}

impl Index {
    fn name(&self, i: usize) -> &str {
        let e = &self.entries[i];
        &self.names[e.name_start as usize..e.name_start as usize + e.name_len as usize]
    }
    fn lower_name(&self, i: usize) -> &str {
        let e = &self.entries[i];
        &self.lower[e.name_start as usize..e.name_start as usize + e.name_len as usize]
    }
    fn path(&self, i: usize) -> String {
        let mut parts = Vec::new();
        let mut cur = i as u32;
        loop {
            if let Some((_, root)) = self.roots.iter().find(|(id, _)| *id == cur) {
                let mut p = PathBuf::from(root);
                for part in parts.iter().rev() {
                    p.push(part);
                }
                return p.to_string_lossy().into_owned();
            }
            let e = &self.entries[cur as usize];
            parts.push(self.name(cur as usize).to_string());
            if e.parent == NO_PARENT {
                break;
            }
            cur = e.parent;
        }
        parts.reverse();
        parts.join(std::path::MAIN_SEPARATOR_STR)
    }
    fn push(&mut self, parent: u32, name: &str, is_dir: bool) -> u32 {
        // Un nom de fichier dépasse rarement 255 caractères ; on tronque au-delà.
        let mut name = name;
        while name.len() > u16::MAX as usize {
            let mut cut = u16::MAX as usize;
            while !name.is_char_boundary(cut) {
                cut -= 1;
            }
            name = &name[..cut];
        }
        let start = self.names.len() as u32;
        self.names.push_str(name);
        // to_lowercase peut changer la longueur (rare) : on garde alors l'original.
        let low = name.to_lowercase();
        if low.len() == name.len() {
            self.lower.push_str(&low);
        } else {
            self.lower.push_str(name);
        }
        self.entries.push(Entry { parent, name_start: start, name_len: name.len() as u16, is_dir });
        (self.entries.len() - 1) as u32
    }
}

#[derive(Clone)]
pub struct FinderState {
    index: Arc<RwLock<Index>>,
    building: Arc<AtomicBool>,
    scanned: Arc<AtomicUsize>,
}

impl Default for FinderState {
    fn default() -> Self {
        Self {
            index: Arc::new(RwLock::new(Index::default())),
            building: Arc::new(AtomicBool::new(false)),
            scanned: Arc::new(AtomicUsize::new(0)),
        }
    }
}

fn skip_dir(name: &str, parent_path_lower: &str) -> bool {
    let n = name.to_lowercase();
    matches!(n.as_str(), "$recycle.bin" | "system volume information" | "node_modules" | ".git" | ".cache" | "$windows.~bt" | "$winreagent")
        || (parent_path_lower.ends_with("windows") && matches!(n.as_str(), "winsxs" | "installer" | "servicing" | "softwaredistribution"))
}

/// Les endroits à indexer selon le système.
fn roots() -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
        const DRIVE_FIXED: u32 = 3;
        let mut out = Vec::new();
        for letter in b'A'..=b'Z' {
            let root = format!("{}:\\", letter as char);
            let wide: Vec<u16> = root.encode_utf16().chain(std::iter::once(0)).collect();
            // Seulement les disques internes (pas les clés USB ni les lecteurs réseau).
            if unsafe { GetDriveTypeW(wide.as_ptr()) } == DRIVE_FIXED && Path::new(&root).is_dir() {
                out.push(PathBuf::from(root));
            }
        }
        out
    }
    #[cfg(not(windows))]
    {
        let mut out: Vec<PathBuf> = dirs::home_dir().into_iter().collect();
        for extra in ["/Applications", "/media", "/mnt"] {
            let p = PathBuf::from(extra);
            if p.is_dir() {
                out.push(p);
            }
        }
        out
    }
}

fn build(scanned: &AtomicUsize) -> Index {
    let started = Instant::now();
    let mut idx = Index::default();
    scanned.store(0, Ordering::Relaxed);
    for root in roots() {
        let label = root.to_string_lossy().into_owned();
        let root_id = idx.push(NO_PARENT, &label, true);
        idx.roots.push((root_id, label));
        // Parcours en profondeur avec une pile (pas de récursion : pas de débordement).
        let mut stack: Vec<(PathBuf, u32)> = vec![(root, root_id)];
        while let Some((dir, id)) = stack.pop() {
            let Ok(read) = std::fs::read_dir(&dir) else { continue };
            let dir_lower = dir.to_string_lossy().to_lowercase();
            for entry in read.flatten() {
                let Ok(ft) = entry.file_type() else { continue };
                if ft.is_symlink() {
                    continue;
                }
                let name = entry.file_name();
                let name = name.to_string_lossy();
                let child = idx.push(id, &name, ft.is_dir());
                if ft.is_dir() && !skip_dir(&name, &dir_lower) {
                    stack.push((entry.path(), child));
                }
            }
            scanned.store(idx.entries.len(), Ordering::Relaxed);
        }
    }
    idx.entries.shrink_to_fit();
    idx.names.shrink_to_fit();
    idx.lower.shrink_to_fit();
    idx.took_ms = started.elapsed().as_millis() as u64;
    idx.built_at = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    idx
}

/// Lance l'indexation en arrière-plan, puis la refait régulièrement.
pub fn start(state: &FinderState) {
    let index = state.index.clone();
    let building = state.building.clone();
    let scanned = state.scanned.clone();
    std::thread::spawn(move || loop {
        building.store(true, Ordering::Relaxed);
        let fresh = build(&scanned);
        if let Ok(mut w) = index.write() {
            *w = fresh;
        }
        building.store(false, Ordering::Relaxed);
        std::thread::sleep(REFRESH);
        // Mode jeu : pas de parcours des disques pendant une partie.
        while crate::perf::gaming() {
            std::thread::sleep(Duration::from_secs(30));
        }
    });
}

#[derive(Serialize)]
pub struct FoundFile {
    name: String,
    path: String,
    dir: bool,
    size: Option<u64>,
    modified: Option<u64>,
}

#[derive(Serialize)]
pub struct FinderResult {
    results: Vec<FoundFile>,
    /// Nombre total de correspondances (même au-delà de `limit`).
    total: usize,
    indexed: usize,
    building: bool,
    took_ms: u64,
}

#[derive(Serialize)]
pub struct FinderStatus {
    indexed: usize,
    building: bool,
    scanned: usize,
    built_at: u64,
    took_ms: u64,
}

#[tauri::command]
pub fn finder_status(state: tauri::State<'_, FinderState>) -> FinderStatus {
    let idx = state.index.read().unwrap();
    FinderStatus {
        indexed: idx.entries.len(),
        building: state.building.load(Ordering::Relaxed),
        scanned: state.scanned.load(Ordering::Relaxed),
        built_at: idx.built_at,
        took_ms: idx.took_ms,
    }
}

/// Recherche : tous les mots doivent être dans le nom.
/// `ext:pdf` filtre l'extension, `dossier:` / `fichier:` le type,
/// un mot avec `\` ou `/` est cherché dans le chemin complet.
/// Lancée hors du fil de l'interface : chercher dans un gros index prend du temps.
#[tauri::command]
pub async fn finder_search(state: tauri::State<'_, FinderState>, query: String, limit: Option<usize>, clean: Option<bool>) -> Result<FinderResult, String> {
    let st: FinderState = (*state).clone();
    tauri::async_runtime::spawn_blocking(move || search(&st, query, limit, clean.unwrap_or(false))).await.map_err(|e| e.to_string())
}

/// Dossiers du système et des programmes, écartés en mode « propre ».
const CLEAN_SKIP: &[&str] = &["windows", "program files", "program files (x86)", "programdata", "perflogs", "$windows.~ws", "msocache", "recovery", "boot"];

/// Le dossier `id` (ou un de ses parents) est-il technique ? Résultats mémorisés.
fn dir_is_junk(idx: &Index, id: u32, memo: &mut std::collections::HashMap<u32, bool>) -> bool {
    let mut chain = Vec::new();
    let mut cur = id;
    let mut junk = false;
    loop {
        if let Some(&v) = memo.get(&cur) {
            junk = v;
            break;
        }
        chain.push(cur);
        let e = &idx.entries[cur as usize];
        if e.parent == NO_PARENT {
            break;
        }
        cur = e.parent;
    }
    for &c in chain.iter().rev() {
        if idx.entries[c as usize].parent != NO_PARENT {
            let n = idx.lower_name(c as usize);
            junk = junk || n.starts_with('.') || n.starts_with('$') || CLEAN_SKIP.contains(&n) || crate::medialib::skip_dir_name(n);
        }
        memo.insert(c, junk);
    }
    junk
}

fn search(state: &FinderState, query: String, limit: Option<usize>, clean: bool) -> FinderResult {
    let started = Instant::now();
    let limit = limit.unwrap_or(50).min(1000);
    let idx = state.index.read().unwrap();
    let mut words: Vec<String> = Vec::new();
    let mut path_words: Vec<String> = Vec::new();
    let mut exts: Vec<String> = Vec::new();
    let mut only: Option<bool> = None;
    for w in query.to_lowercase().split_whitespace() {
        if let Some(e) = w.strip_prefix("ext:") {
            exts.extend(e.split(&[',', ';'][..]).filter(|x| !x.is_empty()).map(|x| format!(".{}", x.trim_start_matches('.'))));
        } else if w == "dossier:" || w == "folder:" {
            only = Some(true);
        } else if w == "fichier:" || w == "file:" {
            only = Some(false);
        } else if w.contains('\\') || w.contains('/') {
            path_words.push(w.replace('/', std::path::MAIN_SEPARATOR_STR).replace('\\', std::path::MAIN_SEPARATOR_STR));
        } else {
            words.push(w.to_string());
        }
    }
    let empty = FinderResult { results: vec![], total: 0, indexed: idx.entries.len(), building: state.building.load(Ordering::Relaxed), took_ms: 0 };
    if words.is_empty() && exts.is_empty() && path_words.is_empty() {
        return empty;
    }

    // (score, longueur du nom, index) : plus le score est petit, mieux c'est.
    let mut hits: Vec<(u8, u16, u32)> = Vec::new();
    let mut memo = std::collections::HashMap::new();
    for i in 0..idx.entries.len() {
        let e = &idx.entries[i];
        if e.parent == NO_PARENT {
            continue;
        }
        if let Some(d) = only {
            if e.is_dir != d {
                continue;
            }
        }
        let name = idx.lower_name(i);
        if !exts.is_empty() && (e.is_dir || !exts.iter().any(|x| name.ends_with(x.as_str()))) {
            continue;
        }
        if !words.iter().all(|w| name.contains(w.as_str())) {
            continue;
        }
        if clean {
            // Fichiers techniques (.dll, .ini…) ou rangés dans un dossier technique.
            let junk_name = if e.is_dir { name.starts_with('.') || name.starts_with('$') } else { crate::medialib::is_junk(name, "", u64::MAX, false) };
            if junk_name || dir_is_junk(&idx, e.parent, &mut memo) || (e.is_dir && dir_is_junk(&idx, i as u32, &mut memo)) {
                continue;
            }
        }
        let first = words.first().map(String::as_str).unwrap_or("");
        let stem = name.rsplit_once('.').map(|(s, _)| s).unwrap_or(name);
        let score = if first.is_empty() {
            3
        } else if stem == first || name == first {
            0
        } else if name.starts_with(first) {
            1
        } else if name.split(|c: char| !c.is_alphanumeric()).any(|p| p.starts_with(first)) {
            2
        } else {
            3
        };
        hits.push((score, e.name_len, i as u32));
    }
    if !path_words.is_empty() {
        // Le chemin complet n'est calculé que pour les candidats restants.
        hits.retain(|&(_, _, i)| {
            let p = idx.path(i as usize).to_lowercase();
            path_words.iter().all(|w| p.contains(w.as_str()))
        });
    }
    let total = hits.len();
    hits.sort_unstable();
    let results = hits
        .into_iter()
        .map(|(_, _, i)| {
            let path = idx.path(i as usize);
            // Taille et date seulement pour les résultats affichés (lecture rapide).
            let meta = std::fs::metadata(&path).ok();
            FoundFile {
                name: idx.name(i as usize).to_string(),
                dir: idx.entries[i as usize].is_dir,
                size: meta.as_ref().filter(|m| m.is_file()).map(|m| m.len()),
                modified: meta
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_secs()),
                path,
            }
        })
        // Mode propre : pas de petits sons ni d'icônes.
        .filter(|f| !clean || f.dir || !crate::medialib::is_junk(&f.name, "", f.size.unwrap_or(u64::MAX), false))
        .take(limit)
        .collect();
    FinderResult {
        results,
        total,
        indexed: idx.entries.len(),
        building: state.building.load(Ordering::Relaxed),
        took_ms: started.elapsed().as_millis() as u64,
    }
}

/// Force une nouvelle indexation (bouton « Réindexer »).
#[tauri::command]
pub fn finder_reindex(state: tauri::State<'_, FinderState>) {
    if state.building.swap(true, Ordering::Relaxed) {
        return;
    }
    let index = state.index.clone();
    let building = state.building.clone();
    let scanned = state.scanned.clone();
    std::thread::spawn(move || {
        let fresh = build(&scanned);
        if let Ok(mut w) = index.write() {
            *w = fresh;
        }
        building.store(false, Ordering::Relaxed);
    });
}

/// Montre un fichier dans l'explorateur (sélectionné quand c'est possible).
#[tauri::command]
pub async fn reveal_path(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err("Ce fichier n'existe plus.".into());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(format!("/select,{}", path))
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").args(["-R", &path]).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let dir = if p.is_dir() { p } else { p.parent().unwrap_or(p) };
        tauri_plugin_opener::open_path(dir, None::<&str>).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_rebuild_and_search_order() {
        let mut idx = Index::default();
        let root = idx.push(NO_PARENT, "/r", true);
        idx.roots.push((root, "/r".into()));
        let docs = idx.push(root, "Docs", true);
        idx.push(docs, "Facture Ecran.pdf", false);
        idx.push(docs, "ecran.png", false);
        assert_eq!(idx.path(3), format!("/r{}Docs{}ecran.png", std::path::MAIN_SEPARATOR, std::path::MAIN_SEPARATOR));
        assert_eq!(idx.lower_name(2), "facture ecran.pdf");
    }
}
