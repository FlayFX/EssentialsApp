//! Carte du disque (module « disk ») : analyse façon WinDirStat.
//!
//! - `disk_scan_start` parcourt un disque ou un dossier en parallèle (rayon),
//!   sans suivre les liens symboliques, jonctions et points d'analyse.
//!   L'avancement se lit avec `disk_scan_status`, l'arrêt avec `disk_scan_cancel`.
//! - L'arbre complet reste ici, en mémoire, dans un tableau compact (`Tree`) :
//!   l'interface ne demande que ce qu'elle affiche (`disk_children`,
//!   `disk_extensions`, `disk_top`, `disk_treemap`…).
//! - La carte (treemap) est calculée ici (voir `disk_treemap.rs`) et envoyée
//!   en binaire : l'interface n'a plus qu'à la dessiner.

#[path = "disk_treemap.rs"]
mod treemap;

use rayon::prelude::*;
use serde::Serialize;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, RwLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

const NONE: u32 = u32::MAX;
const F_DIR: u8 = 1;
const F_DELETED: u8 = 2;
const F_DENIED: u8 = 4;

/// Un fichier ou un dossier. Les enfants d'un dossier sont rangés côte à côte
/// dans `Tree::nodes` (de `first` à `first + count`), du plus gros au plus petit.
pub(crate) struct Node {
    pub size: u64,
    pub parent: u32,
    pub first: u32,
    pub count: u32,
    name_off: u32,
    pub files: u32,
    pub dirs: u32,
    pub mtime: u32,
    pub ext: u16,
    name_len: u16,
    pub flags: u8,
}

impl Node {
    pub fn is_dir(&self) -> bool {
        self.flags & F_DIR != 0
    }
    pub fn deleted(&self) -> bool {
        self.flags & F_DELETED != 0
    }
}

pub(crate) struct Tree {
    pub nodes: Vec<Node>,
    names: String,
    exts: Vec<String>,
    ext_bytes: Vec<u64>,
    ext_files: Vec<u64>,
    root_path: PathBuf,
    scan_ms: u64,
    errors: u64,
    finished_at: u64,
}

impl Tree {
    fn name(&self, id: u32) -> &str {
        let n = &self.nodes[id as usize];
        let start = n.name_off as usize;
        self.names.get(start..start + n.name_len as usize).unwrap_or("")
    }

    pub fn children(&self, id: u32) -> impl Iterator<Item = u32> + '_ {
        let n = &self.nodes[id as usize];
        (n.first..n.first.saturating_add(n.count)).filter(|&c| !self.nodes[c as usize].deleted())
    }

    fn path(&self, id: u32) -> PathBuf {
        let mut parts = Vec::new();
        let mut cur = id;
        while cur != 0 && cur != NONE {
            parts.push(self.name(cur));
            cur = self.nodes[cur as usize].parent;
        }
        let mut p = self.root_path.clone();
        for part in parts.iter().rev() {
            p.push(part);
        }
        p
    }

    fn get(&self, id: u32) -> Result<&Node, String> {
        match self.nodes.get(id as usize) {
            Some(n) if !n.deleted() => Ok(n),
            _ => Err("Cet élément n'existe plus dans l'analyse.".into()),
        }
    }

    fn out(&self, id: u32) -> NodeOut {
        let n = &self.nodes[id as usize];
        NodeOut {
            id,
            name: if id == 0 { self.root_path.to_string_lossy().into_owned() } else { self.name(id).to_string() },
            size: n.size,
            files: n.files,
            dirs: n.dirs,
            is_dir: n.is_dir(),
            mtime: n.mtime,
            ext: n.ext,
            parent: if n.parent == NONE { None } else { Some(n.parent) },
            has_children: n.is_dir() && self.children(id).next().is_some(),
            denied: n.flags & F_DENIED != 0,
        }
    }
}

#[derive(Serialize)]
pub struct NodeOut {
    id: u32,
    name: String,
    size: u64,
    files: u32,
    dirs: u32,
    is_dir: bool,
    mtime: u32,
    ext: u16,
    parent: Option<u32>,
    has_children: bool,
    /// Dossier illisible (droits insuffisants) : sa taille est inconnue.
    denied: bool,
}

// ---------- État global ----------

struct Progress {
    running: AtomicBool,
    cancel: AtomicBool,
    files: AtomicU64,
    dirs: AtomicU64,
    bytes: AtomicU64,
    errors: AtomicU64,
    current: Mutex<String>,
    root: Mutex<String>,
    started: Mutex<Option<Instant>>,
    last_error: Mutex<Option<String>>,
    cancelled: AtomicBool,
}

static PROGRESS: Progress = Progress {
    running: AtomicBool::new(false),
    cancel: AtomicBool::new(false),
    files: AtomicU64::new(0),
    dirs: AtomicU64::new(0),
    bytes: AtomicU64::new(0),
    errors: AtomicU64::new(0),
    current: Mutex::new(String::new()),
    root: Mutex::new(String::new()),
    started: Mutex::new(None),
    last_error: Mutex::new(None),
    cancelled: AtomicBool::new(false),
};

static TREE: RwLock<Option<Tree>> = RwLock::new(None);

fn set<T>(m: &Mutex<T>, v: T) {
    if let Ok(mut g) = m.lock() {
        *g = v;
    }
}

fn with_tree<R>(f: impl FnOnce(&Tree) -> Result<R, String>) -> Result<R, String> {
    let guard = TREE.read().map_err(|_| "Analyse indisponible.".to_string())?;
    match guard.as_ref() {
        Some(t) => f(t),
        None => Err("Aucune analyse pour l'instant.".into()),
    }
}

// ---------- Parcours ----------

struct TmpFile {
    name: Box<str>,
    size: u64,
    mtime: u32,
}

struct TmpDir {
    name: Box<str>,
    mtime: u32,
    size: u64,
    files: u32,
    dirs: u32,
    denied: bool,
    file_list: Vec<TmpFile>,
    dir_list: Vec<TmpDir>,
}

struct Walk {
    #[cfg_attr(not(unix), allow(dead_code))]
    device: u64,
    /// Unix : fichiers à plusieurs liens physiques déjà comptés.
    #[cfg_attr(not(unix), allow(dead_code))]
    seen: Mutex<HashSet<(u64, u64)>>,
}

fn secs(t: std::io::Result<SystemTime>) -> u32 {
    t.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs().min(u32::MAX as u64) as u32)
        .unwrap_or(0)
}

#[cfg(unix)]
fn device_of(meta: &fs::Metadata) -> u64 {
    use std::os::unix::fs::MetadataExt;
    meta.dev()
}
#[cfg(not(unix))]
fn device_of(_meta: &fs::Metadata) -> u64 {
    0
}

/// Ce qu'on garde d'une entrée : `None` = on l'ignore (lien, autre disque…).
enum Entry {
    Dir(PathBuf, Box<str>, u32),
    File(TmpFile),
}

#[cfg(windows)]
fn classify(entry: &fs::DirEntry, walk: &Walk) -> Option<Entry> {
    use std::os::windows::fs::MetadataExt;
    const REPARSE: u32 = 0x400;
    const SPARSE: u32 = 0x200;
    const COMPRESSED: u32 = 0x800;
    const OFFLINE: u32 = 0x1000;
    const RECALL_ON_OPEN: u32 = 0x40000;
    const RECALL_ON_DATA: u32 = 0x400000;
    let _ = walk;
    // Sous Windows, ces informations viennent de FindNextFile : pas d'appel en plus.
    let ft = entry.file_type().ok()?;
    if ft.is_symlink() {
        return None;
    }
    let meta = entry.metadata().ok()?;
    let attrs = meta.file_attributes();
    let name: Box<str> = entry.file_name().to_string_lossy().into();
    let mtime = secs(meta.modified());
    if ft.is_dir() {
        // Jonctions, points de montage, dossiers OneDrive pas encore téléchargés :
        // on ne les suit pas.
        if attrs & REPARSE != 0 {
            return None;
        }
        return Some(Entry::Dir(entry.path(), name, mtime));
    }
    let size = if attrs & (OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA) != 0 {
        0 // fichier « en ligne seulement » : rien sur le disque
    } else if attrs & (SPARSE | COMPRESSED) != 0 {
        compressed_size(&entry.path()).unwrap_or(meta.len())
    } else {
        meta.len()
    };
    Some(Entry::File(TmpFile { name, size, mtime }))
}

/// Taille réellement occupée d'un fichier compressé ou clairsemé (rare : un appel en plus).
#[cfg(windows)]
fn compressed_size(path: &std::path::Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{GetCompressedFileSizeW, INVALID_FILE_SIZE};
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut high: u32 = 0;
    // SAFETY: `wide` est une chaîne UTF-16 terminée par 0 qui vit pendant l'appel.
    let low = unsafe { GetCompressedFileSizeW(wide.as_ptr(), &mut high) };
    if low == INVALID_FILE_SIZE && std::io::Error::last_os_error().raw_os_error().unwrap_or(0) != 0 {
        return None;
    }
    Some(((high as u64) << 32) | low as u64)
}

#[cfg(not(windows))]
fn classify(entry: &fs::DirEntry, walk: &Walk) -> Option<Entry> {
    let ft = entry.file_type().ok()?;
    if ft.is_symlink() {
        return None;
    }
    let meta = entry.metadata().ok()?;
    let name: Box<str> = entry.file_name().to_string_lossy().into();
    let mtime = secs(meta.modified());
    if ft.is_dir() {
        // On ne sort pas du disque analysé (/proc, /sys, autres disques montés).
        if device_of(&meta) != walk.device {
            return None;
        }
        return Some(Entry::Dir(entry.path(), name, mtime));
    }
    if !ft.is_file() {
        return None; // sockets, périphériques…
    }
    #[cfg(unix)]
    let size = {
        use std::os::unix::fs::MetadataExt;
        if meta.nlink() > 1 {
            let first = walk.seen.lock().map(|mut s| s.insert((meta.dev(), meta.ino()))).unwrap_or(true);
            if !first {
                return Some(Entry::File(TmpFile { name, size: 0, mtime }));
            }
        }
        // Taille réellement occupée (blocs de 512 octets).
        meta.blocks().saturating_mul(512)
    };
    #[cfg(not(unix))]
    let size = meta.len();
    Some(Entry::File(TmpFile { name, size, mtime }))
}

fn walk_dir(path: PathBuf, name: Box<str>, mtime: u32, walk: &Walk) -> TmpDir {
    let mut dir = TmpDir { name, mtime, size: 0, files: 0, dirs: 0, denied: false, file_list: Vec::new(), dir_list: Vec::new() };
    if PROGRESS.cancel.load(Ordering::Relaxed) {
        return dir;
    }
    let n = PROGRESS.dirs.fetch_add(1, Ordering::Relaxed);
    if n % 32 == 0 {
        if let Ok(mut cur) = PROGRESS.current.try_lock() {
            *cur = path.to_string_lossy().into_owned();
        }
    }
    let entries = match fs::read_dir(&path) {
        Ok(e) => e,
        Err(_) => {
            dir.denied = true;
            PROGRESS.errors.fetch_add(1, Ordering::Relaxed);
            return dir;
        }
    };
    let mut subdirs = Vec::new();
    for entry in entries {
        let Ok(entry) = entry else {
            PROGRESS.errors.fetch_add(1, Ordering::Relaxed);
            continue;
        };
        match classify(&entry, walk) {
            Some(Entry::Dir(p, n, m)) => subdirs.push((p, n, m)),
            Some(Entry::File(f)) => {
                PROGRESS.files.fetch_add(1, Ordering::Relaxed);
                PROGRESS.bytes.fetch_add(f.size, Ordering::Relaxed);
                dir.size += f.size;
                dir.files += 1;
                dir.file_list.push(f);
            }
            None => {}
        }
    }
    dir.dir_list = subdirs.into_par_iter().map(|(p, n, m)| walk_dir(p, n, m, walk)).collect();
    for d in &dir.dir_list {
        dir.size += d.size;
        dir.files = dir.files.saturating_add(d.files);
        dir.dirs = dir.dirs.saturating_add(d.dirs + 1);
    }
    dir
}

fn ext_of(name: &str) -> &str {
    match name.rfind('.') {
        Some(i) if i > 0 && i + 1 < name.len() && name.len() - i <= 12 => {
            let e = &name[i + 1..];
            if e.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-') { e } else { "" }
        }
        _ => "",
    }
}

/// Range l'arbre temporaire dans le tableau compact (parcours en largeur :
/// les enfants d'un dossier sont contigus et triés par taille).
fn flatten(root: TmpDir, root_path: PathBuf, scan_ms: u64, errors: u64) -> Tree {
    let mut t = Tree {
        nodes: Vec::with_capacity(root.files as usize + root.dirs as usize + 1),
        names: String::new(),
        exts: vec![String::new()],
        ext_bytes: vec![0],
        ext_files: vec![0],
        root_path,
        scan_ms,
        errors,
        finished_at: secs(Ok(SystemTime::now())) as u64,
    };
    let mut ext_ids: HashMap<String, u16> = HashMap::new();
    t.nodes.push(Node {
        size: root.size,
        parent: NONE,
        first: 0,
        count: 0,
        name_off: 0,
        files: root.files,
        dirs: root.dirs,
        mtime: root.mtime,
        ext: 0,
        name_len: 0,
        flags: F_DIR | if root.denied { F_DENIED } else { 0 },
    });
    let mut queue: VecDeque<(u32, TmpDir)> = VecDeque::new();
    queue.push_back((0, root));
    enum Item {
        D(TmpDir),
        F(TmpFile),
    }
    while let Some((idx, dir)) = queue.pop_front() {
        let mut items: Vec<Item> = Vec::with_capacity(dir.file_list.len() + dir.dir_list.len());
        items.extend(dir.dir_list.into_iter().map(Item::D));
        items.extend(dir.file_list.into_iter().map(Item::F));
        let size = |i: &Item| match i {
            Item::D(d) => d.size,
            Item::F(f) => f.size,
        };
        items.sort_by(|a, b| size(b).cmp(&size(a)));
        let first = t.nodes.len() as u32;
        t.nodes[idx as usize].first = first;
        t.nodes[idx as usize].count = items.len() as u32;
        for item in items {
            let id = t.nodes.len() as u32;
            let (name, node) = match item {
                Item::D(d) => {
                    let node = Node {
                        size: d.size,
                        parent: idx,
                        first: 0,
                        count: 0,
                        name_off: 0,
                        files: d.files,
                        dirs: d.dirs,
                        mtime: d.mtime,
                        ext: 0,
                        name_len: 0,
                        flags: F_DIR | if d.denied { F_DENIED } else { 0 },
                    };
                    let name = d.name.clone();
                    queue.push_back((id, d));
                    (name, node)
                }
                Item::F(f) => {
                    let e = ext_of(&f.name).to_lowercase();
                    let ext = match ext_ids.get(&e) {
                        Some(&x) => x,
                        None if e.is_empty() => 0,
                        None if t.exts.len() < u16::MAX as usize => {
                            let x = t.exts.len() as u16;
                            ext_ids.insert(e.clone(), x);
                            t.exts.push(e);
                            t.ext_bytes.push(0);
                            t.ext_files.push(0);
                            x
                        }
                        None => 0,
                    };
                    t.ext_bytes[ext as usize] += f.size;
                    t.ext_files[ext as usize] += 1;
                    let node = Node {
                        size: f.size,
                        parent: idx,
                        first: 0,
                        count: 0,
                        name_off: 0,
                        files: 1,
                        dirs: 0,
                        mtime: f.mtime,
                        ext,
                        name_len: 0,
                        flags: 0,
                    };
                    (f.name, node)
                }
            };
            let mut node = node;
            // Un nom de plus de 65 535 octets n'existe pas en pratique : on coupe par sécurité.
            let mut s: &str = &name;
            while s.len() > u16::MAX as usize {
                let mut cut = u16::MAX as usize;
                while !s.is_char_boundary(cut) {
                    cut -= 1;
                }
                s = &s[..cut];
            }
            node.name_off = t.names.len() as u32;
            node.name_len = s.len() as u16;
            t.names.push_str(s);
            t.nodes.push(node);
        }
    }
    t.names.shrink_to_fit();
    t
}

// ---------- Commandes ----------

#[derive(Serialize)]
pub struct ScanStatus {
    running: bool,
    files: u64,
    dirs: u64,
    bytes: u64,
    errors: u64,
    current: String,
    root: String,
    elapsed_ms: u64,
    /// Une analyse terminée est disponible.
    ready: bool,
    cancelled: bool,
    error: Option<String>,
}

#[tauri::command]
pub async fn disk_scan_start(path: String) -> Result<(), String> {
    if PROGRESS.running.swap(true, Ordering::SeqCst) {
        return Err("Une analyse est déjà en cours.".into());
    }
    let root = PathBuf::from(&path);
    let meta = match fs::metadata(&root) {
        Ok(m) if m.is_dir() => m,
        _ => {
            PROGRESS.running.store(false, Ordering::SeqCst);
            return Err(format!("Dossier introuvable : {path}"));
        }
    };
    PROGRESS.cancel.store(false, Ordering::SeqCst);
    PROGRESS.cancelled.store(false, Ordering::SeqCst);
    for c in [&PROGRESS.files, &PROGRESS.dirs, &PROGRESS.bytes, &PROGRESS.errors] {
        c.store(0, Ordering::SeqCst);
    }
    set(&PROGRESS.current, path.clone());
    set(&PROGRESS.root, path.clone());
    set(&PROGRESS.last_error, None);
    set(&PROGRESS.started, Some(Instant::now()));

    tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let walk = Walk { device: device_of(&meta), seen: Mutex::new(HashSet::new()) };
        let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(4, 16);
        let pool = rayon::ThreadPoolBuilder::new().num_threads(threads).stack_size(8 << 20).build();
        let tmp = match pool {
            Ok(pool) => pool.install(|| walk_dir(root.clone(), "".into(), secs(meta.modified()), &walk)),
            Err(_) => walk_dir(root.clone(), "".into(), secs(meta.modified()), &walk),
        };
        if PROGRESS.cancel.load(Ordering::SeqCst) {
            PROGRESS.cancelled.store(true, Ordering::SeqCst);
        } else {
            set(&PROGRESS.current, "Préparation des résultats…".into());
            let tree = flatten(tmp, root, started.elapsed().as_millis() as u64, PROGRESS.errors.load(Ordering::Relaxed));
            match TREE.write() {
                Ok(mut g) => *g = Some(tree),
                Err(_) => set(&PROGRESS.last_error, Some("Impossible de garder le résultat.".into())),
            }
        }
        PROGRESS.running.store(false, Ordering::SeqCst);
    });
    Ok(())
}

#[tauri::command]
pub async fn disk_scan_status() -> ScanStatus {
    let get = |m: &Mutex<String>| m.lock().map(|s| s.clone()).unwrap_or_default();
    ScanStatus {
        running: PROGRESS.running.load(Ordering::SeqCst),
        files: PROGRESS.files.load(Ordering::Relaxed),
        dirs: PROGRESS.dirs.load(Ordering::Relaxed),
        bytes: PROGRESS.bytes.load(Ordering::Relaxed),
        errors: PROGRESS.errors.load(Ordering::Relaxed),
        current: get(&PROGRESS.current),
        root: get(&PROGRESS.root),
        elapsed_ms: PROGRESS
            .started
            .lock()
            .ok()
            .and_then(|s| s.map(|i| i.elapsed().as_millis() as u64))
            .unwrap_or(0),
        ready: TREE.read().map(|t| t.is_some()).unwrap_or(false),
        cancelled: PROGRESS.cancelled.load(Ordering::SeqCst),
        error: PROGRESS.last_error.lock().ok().and_then(|e| e.clone()),
    }
}

#[tauri::command]
pub async fn disk_scan_cancel() {
    PROGRESS.cancel.store(true, Ordering::SeqCst);
}

#[derive(Serialize)]
pub struct Summary {
    root: String,
    size: u64,
    files: u32,
    dirs: u32,
    scan_ms: u64,
    errors: u64,
    finished_at: u64,
    nodes: usize,
}

#[tauri::command]
pub async fn disk_summary() -> Result<Summary, String> {
    with_tree(|t| {
        let r = &t.nodes[0];
        Ok(Summary {
            root: t.root_path.to_string_lossy().into_owned(),
            size: r.size,
            files: r.files,
            dirs: r.dirs,
            scan_ms: t.scan_ms,
            errors: t.errors,
            finished_at: t.finished_at,
            nodes: t.nodes.len(),
        })
    })
}

#[derive(Serialize)]
pub struct ChildrenPage {
    total: usize,
    items: Vec<NodeOut>,
}

#[tauri::command]
pub async fn disk_children(
    node_id: u32,
    sort: Option<String>,
    desc: Option<bool>,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<ChildrenPage, String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_tree(|t| {
            t.get(node_id)?;
            let mut ids: Vec<u32> = t.children(node_id).collect();
            let desc = desc.unwrap_or(true);
            let n = |id: &u32| &t.nodes[*id as usize];
            match sort.as_deref().unwrap_or("size") {
                "name" => ids.sort_by_cached_key(|id| t.name(*id).to_lowercase()),
                "files" => ids.sort_by_key(|id| n(id).files),
                "dirs" => ids.sort_by_key(|id| n(id).dirs),
                "mtime" => ids.sort_by_key(|id| n(id).mtime),
                _ => ids.sort_by_key(|id| n(id).size),
            }
            if desc {
                ids.reverse();
            }
            let total = ids.len();
            let off = offset.unwrap_or(0).min(total);
            let lim = limit.unwrap_or(500).clamp(1, 5000);
            Ok(ChildrenPage { total, items: ids[off..(off + lim).min(total)].iter().map(|&id| t.out(id)).collect() })
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
pub struct NodeDetail {
    #[serde(flatten)]
    node: NodeOut,
    path: String,
    /// Du dossier analysé jusqu'à cet élément (inclus).
    ancestors: Vec<u32>,
}

#[tauri::command]
pub async fn disk_node(node_id: u32) -> Result<NodeDetail, String> {
    with_tree(|t| {
        t.get(node_id)?;
        let mut ancestors = Vec::new();
        let mut cur = node_id;
        while cur != NONE {
            ancestors.push(cur);
            cur = t.nodes[cur as usize].parent;
        }
        ancestors.reverse();
        Ok(NodeDetail { node: t.out(node_id), path: t.path(node_id).to_string_lossy().into_owned(), ancestors })
    })
}

/// Dossiers et fichiers d'un chemin d'accès (fil d'Ariane).
#[tauri::command]
pub async fn disk_ancestors(node_id: u32) -> Result<Vec<NodeOut>, String> {
    with_tree(|t| {
        t.get(node_id)?;
        let mut out = Vec::new();
        let mut cur = node_id;
        while cur != NONE {
            out.push(t.out(cur));
            cur = t.nodes[cur as usize].parent;
        }
        out.reverse();
        Ok(out)
    })
}

#[derive(Serialize)]
pub struct ExtOut {
    id: u16,
    ext: String,
    bytes: u64,
    files: u64,
}

#[tauri::command]
pub async fn disk_extensions() -> Result<Vec<ExtOut>, String> {
    with_tree(|t| {
        let mut v: Vec<ExtOut> = (0..t.exts.len())
            .filter(|&i| t.ext_files[i] > 0)
            .map(|i| ExtOut { id: i as u16, ext: t.exts[i].clone(), bytes: t.ext_bytes[i], files: t.ext_files[i] })
            .collect();
        v.sort_by(|a, b| b.bytes.cmp(&a.bytes).then(b.files.cmp(&a.files)));
        Ok(v)
    })
}

#[derive(Serialize)]
pub struct TopOut {
    #[serde(flatten)]
    node: NodeOut,
    path: String,
    /// Dossiers : taille des fichiers posés directement dedans.
    own: u64,
}

#[derive(Serialize)]
pub struct Top {
    files: Vec<TopOut>,
    folders: Vec<TopOut>,
    /// Premier niveau du dossier analysé (pour le widget).
    top_level: Vec<TopOut>,
}

fn top_n(scores: impl Iterator<Item = (u64, u32)>, n: usize) -> Vec<(u64, u32)> {
    use std::cmp::Reverse;
    use std::collections::BinaryHeap;
    let mut heap = BinaryHeap::with_capacity(n + 1);
    for s in scores {
        heap.push(Reverse(s));
        if heap.len() > n {
            heap.pop();
        }
    }
    let mut v: Vec<(u64, u32)> = heap.into_iter().map(|Reverse(s)| s).collect();
    v.sort_by(|a, b| b.cmp(a));
    v
}

#[tauri::command]
pub async fn disk_top(limit: Option<usize>) -> Result<Top, String> {
    let n = limit.unwrap_or(10).clamp(1, 100);
    tauri::async_runtime::spawn_blocking(move || {
        with_tree(|t| {
            let live = |i: usize| -> bool {
                // un élément est vivant si ni lui ni ses parents ne sont supprimés
                let mut cur = i as u32;
                while cur != NONE {
                    let node = &t.nodes[cur as usize];
                    if node.deleted() {
                        return false;
                    }
                    cur = node.parent;
                }
                true
            };
            let files = top_n(
                t.nodes.iter().enumerate().filter(|(_, x)| !x.is_dir() && !x.deleted()).map(|(i, x)| (x.size, i as u32)),
                n * 2,
            );
            // « Own » : somme des fichiers directs d'un dossier.
            let folders = top_n(
                t.nodes.iter().enumerate().filter(|(_, x)| x.is_dir() && !x.deleted()).map(|(i, _)| {
                    let own: u64 = t.children(i as u32).map(|c| &t.nodes[c as usize]).filter(|c| !c.is_dir()).map(|c| c.size).sum();
                    (own, i as u32)
                }),
                n * 2,
            );
            let to = |(own, id): (u64, u32)| TopOut { node: t.out(id), path: t.path(id).to_string_lossy().into_owned(), own };
            let take = |v: Vec<(u64, u32)>| v.into_iter().filter(|(s, id)| *s > 0 && live(*id as usize)).take(n).map(to).collect();
            let top_level = t
                .children(0)
                .take(n)
                .map(|id| TopOut { node: t.out(id), path: t.path(id).to_string_lossy().into_owned(), own: 0 })
                .collect();
            Ok(Top { files: take(files), folders: take(folders), top_level })
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Carte (treemap) de `node_id` dans un rectangle `width` × `height` pixels.
/// Réponse binaire : 24 octets par rectangle, voir `disk_treemap.rs`.
#[tauri::command]
pub async fn disk_treemap(node_id: u32, width: f32, height: f32, max_rects: Option<usize>) -> Result<tauri::ipc::Response, String> {
    let max = max_rects.unwrap_or(40_000).clamp(100, 200_000);
    let (w, h) = (width.clamp(1.0, 16_384.0), height.clamp(1.0, 16_384.0));
    tauri::async_runtime::spawn_blocking(move || {
        with_tree(|t| {
            t.get(node_id)?;
            Ok(tauri::ipc::Response::new(treemap::layout(t, node_id, w, h, max)))
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Après une mise à la corbeille : retire les éléments de l'analyse et
/// recalcule les tailles des dossiers parents et des extensions.
#[tauri::command]
pub async fn disk_forget(node_ids: Vec<u32>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = TREE.write().map_err(|_| "Analyse indisponible.".to_string())?;
        let t = guard.as_mut().ok_or("Aucune analyse pour l'instant.")?;
        for id in node_ids {
            if id == 0 || id as usize >= t.nodes.len() || t.nodes[id as usize].deleted() {
                continue;
            }
            // Retire les extensions de tout le sous-arbre.
            let mut stack = vec![id];
            while let Some(cur) = stack.pop() {
                let n = &t.nodes[cur as usize];
                if n.deleted() {
                    continue;
                }
                if n.is_dir() {
                    stack.extend(n.first..n.first.saturating_add(n.count));
                } else {
                    let e = n.ext as usize;
                    t.ext_bytes[e] = t.ext_bytes[e].saturating_sub(n.size);
                    t.ext_files[e] = t.ext_files[e].saturating_sub(1);
                }
            }
            let (size, files, dirs) = {
                let n = &t.nodes[id as usize];
                (n.size, n.files, n.dirs + u32::from(n.is_dir()))
            };
            t.nodes[id as usize].flags |= F_DELETED;
            let mut cur = t.nodes[id as usize].parent;
            while cur != NONE {
                let p = &mut t.nodes[cur as usize];
                p.size = p.size.saturating_sub(size);
                p.files = p.files.saturating_sub(files);
                p.dirs = p.dirs.saturating_sub(dirs);
                cur = p.parent;
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Libère la mémoire de l'analyse.
#[tauri::command]
pub async fn disk_clear() {
    if let Ok(mut g) = TREE.write() {
        *g = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_flatten_and_layout() {
        let base = std::env::temp_dir().join(format!("ess-disk-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("a/b")).unwrap();
        fs::write(base.join("a/b/big.mkv"), vec![0u8; 200_000]).unwrap();
        fs::write(base.join("a/small.txt"), b"hello").unwrap();
        fs::write(base.join("x.zip"), vec![1u8; 50_000]).unwrap();
        let meta = fs::metadata(&base).unwrap();
        let walk = Walk { device: device_of(&meta), seen: Mutex::new(HashSet::new()) };
        let tmp = walk_dir(base.clone(), "".into(), 0, &walk);
        let t = flatten(tmp, base.clone(), 1, 0);
        assert_eq!(t.nodes[0].files, 3);
        assert_eq!(t.nodes[0].dirs, 2);
        // enfants contigus, triés par taille : « a » d'abord
        let kids: Vec<u32> = t.children(0).collect();
        assert_eq!(t.name(kids[0]), "a");
        assert!(t.path(kids[0]).ends_with("a"));
        assert!(t.exts.iter().any(|e| e == "mkv"));
        let bytes = treemap::layout(&t, 0, 400.0, 300.0, 1000);
        assert_eq!(bytes.len() % 24, 0);
        assert!(bytes.len() >= 24 * 5);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn extension_parsing() {
        assert_eq!(ext_of("film.MKV"), "MKV");
        assert_eq!(ext_of(".bashrc"), "");
        assert_eq!(ext_of("archive.tar.gz"), "gz");
        assert_eq!(ext_of("noext"), "");
        assert_eq!(ext_of("weird.name with space"), "");
    }

    #[test]
    #[ignore]
    fn bench_tmp() {
        let base = PathBuf::from(std::env::var("BENCH_DIR").unwrap_or("/usr".into()));
        let t0 = Instant::now();
        let meta = fs::metadata(&base).unwrap();
        let walk = Walk { device: device_of(&meta), seen: Mutex::new(HashSet::new()) };
        let pool = rayon::ThreadPoolBuilder::new().num_threads(8).build().unwrap();
        let tmp = pool.install(|| walk_dir(base.clone(), "".into(), 0, &walk));
        let t1 = t0.elapsed();
        let t = flatten(tmp, base, 0, 0);
        let t2 = t0.elapsed();
        let l = treemap::layout(&t, 0, 1800.0, 700.0, 40000);
        eprintln!("nodes {} walk {:?} flatten {:?} layout {:?} rects {}", t.nodes.len(), t1, t2, t0.elapsed() - t2, l.len() / 24);
    }
}
