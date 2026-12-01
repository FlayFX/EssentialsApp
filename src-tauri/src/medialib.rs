//! Bibliothèque de médias de l'app Fichiers : photos, vidéos, musique,
//! documents et archives trouvés dans les dossiers de l'utilisateur
//! (Images, Vidéos, Musique, Téléchargements, Bureau, Documents, OneDrive),
//! plus les fichiers récents de Windows.
//!
//! Les fichiers « techniques » (.dll, .ini, .json, petits sons de jeux,
//! icônes, fichiers cachés…) sont marqués `junk` et masqués par défaut.
//! Le parcours est mis en cache 2 minutes pour que passer d'une vue à
//! l'autre (Récents, Photos, Vidéos, Musique) soit instantané.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};

const CACHE_TTL: Duration = Duration::from_secs(120);
const MAX_DEPTH: usize = 10;
const MAX_ENTRIES: usize = 400_000;
const TIME_BUDGET: Duration = Duration::from_secs(25);

#[derive(Serialize, Clone)]
pub struct MediaFile {
    name: String,
    path: String,
    size: u64,
    /// Secondes depuis l'époque Unix (pour un récent de Windows : la date d'ouverture).
    modified: u64,
    /// photo, video, music, document, archive ou other.
    kind: &'static str,
    /// Fichier technique, masqué sauf avec « Afficher tous les fichiers ».
    junk: bool,
    /// Vient de la liste des fichiers récents de Windows.
    recent: bool,
}

const PHOTO: &[&str] = &["jpg", "jpeg", "png", "gif", "webp", "bmp", "heic", "heif", "avif", "tif", "tiff", "raw", "cr2", "cr3", "nef", "arw", "dng", "jfif"];
const VIDEO: &[&str] = &["mp4", "mkv", "mov", "avi", "webm", "m4v", "wmv", "flv", "mpg", "mpeg", "3gp", "mts", "m2ts", "ogv"];
const MUSIC: &[&str] = &["mp3", "flac", "wav", "ogg", "oga", "m4a", "aac", "wma", "opus", "aiff", "aif"];
const DOCUMENT: &[&str] = &["pdf", "doc", "docx", "odt", "rtf", "txt", "md", "xls", "xlsx", "ods", "csv", "ppt", "pptx", "odp", "epub", "pages", "numbers", "key"];
const ARCHIVE: &[&str] = &["zip", "rar", "7z", "tar", "gz", "tgz", "xz", "bz2", "iso"];

/// Extensions techniques, jamais utiles à quelqu'un qui cherche ses fichiers.
const JUNK_EXT: &[&str] = &[
    "html", "htm", "ini", "tmp", "temp", "log", "dll", "sys", "dat", "json", "xml", "css", "js", "mjs", "map", "db", "db-wal", "db-shm",
    "sqlite", "cache", "lock", "cfg", "pyc", "mui", "cat", "manifest", "etl", "dmp", "bak", "old", "crdownload", "part", "partial",
    "ts", "tsx", "jsx", "py", "rs", "c", "h", "cpp", "hpp", "cs", "java", "class", "o", "obj", "pdb", "lib", "a", "so", "dylib",
    "toml", "yml", "yaml", "plist", "reg", "bat", "cmd", "ps1", "sh", "vbs", "url", "ico", "cur", "ani", "ttf", "otf", "woff", "woff2",
    "pak", "bin", "vpk", "bundle", "asset", "assets", "sav", "nfo", "sfv", "md5", "sha1", "sig", "lnk",
];
const JUNK_NAMES: &[&str] = &["desktop.ini", "thumbs.db", ".ds_store", "ehthumbs.db", "iconcache.db", "folder.jpg", "albumartsmall.jpg"];

/// Dossiers jamais parcourus (programmes, caches, jeux, sons d'applications).
const SKIP_DIRS: &[&str] = &[
    "appdata", "node_modules", ".git", "$recycle.bin", "system volume information", "steam", "steamapps", "steamlibrary", "epic games",
    "riot games", "sfx", "sounds", "sound effects", "cache", "caches", "__pycache__", ".venv", "venv", "target", "dist", "build",
    "obj", "vendor", ".cache", "my games", "windowspowershell", "custom office templates", "electronic arts", "ubisoft", "rockstar games",
];

/// Nom de dossier technique (en minuscules) ?
pub fn skip_dir_name(lower: &str) -> bool {
    SKIP_DIRS.contains(&lower)
}

fn ext_of(name: &str) -> String {
    name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default()
}

pub fn kind_of(name: &str) -> &'static str {
    let e = ext_of(name);
    let e = e.as_str();
    if PHOTO.contains(&e) {
        "photo"
    } else if VIDEO.contains(&e) {
        "video"
    } else if MUSIC.contains(&e) {
        "music"
    } else if DOCUMENT.contains(&e) {
        "document"
    } else if ARCHIVE.contains(&e) {
        "archive"
    } else {
        "other"
    }
}

/// Un chemin dans un dossier technique (AppData, Steam, sfx…) ?
pub fn junk_path(path: &str) -> bool {
    let p = path.to_lowercase().replace('\\', "/");
    p.split('/').any(|seg| SKIP_DIRS.contains(&seg))
}

/// Fichier technique ou sans intérêt (masqué par défaut).
pub fn is_junk(name: &str, path: &str, size: u64, hidden: bool) -> bool {
    let n = name.to_lowercase();
    if hidden || n.starts_with('.') || n.starts_with("~$") || JUNK_NAMES.contains(&n.as_str()) {
        return true;
    }
    if JUNK_EXT.contains(&ext_of(&n).as_str()) {
        return true;
    }
    match kind_of(&n) {
        // Petits sons (bruitages de jeux, notifications) et icônes.
        "music" if size < 200 * 1024 => true,
        "photo" if size < 16 * 1024 => true,
        _ => junk_path(path),
    }
}

fn secs(t: std::io::Result<std::time::SystemTime>) -> u64 {
    t.ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0)
}

/// Fichier ou dossier caché / système (attributs Windows, ou nom en « . »).
pub fn hidden_meta(name: &str, meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM
        if meta.file_attributes() & 0x6 != 0 {
            return true;
        }
    }
    #[cfg(not(windows))]
    let _ = meta;
    name.starts_with('.')
}

/// Dossiers où vivent les médias de l'utilisateur (sans doublons imbriqués).
fn roots() -> Vec<PathBuf> {
    let home = dirs::home_dir();
    let mut v: Vec<PathBuf> = [dirs::picture_dir(), dirs::video_dir(), dirs::audio_dir(), dirs::download_dir(), dirs::desktop_dir(), dirs::document_dir()]
        .into_iter()
        .flatten()
        .collect();
    for var in ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"] {
        if let Some(p) = std::env::var_os(var) {
            v.push(PathBuf::from(p));
        }
    }
    if let Some(h) = &home {
        if let Ok(rd) = fs::read_dir(h) {
            for e in rd.flatten() {
                if e.file_name().to_string_lossy().starts_with("OneDrive") {
                    v.push(e.path());
                }
            }
        }
    }
    // Jamais tout le dossier personnel (des centaines de milliers de fichiers techniques).
    v.retain(|p| p.is_dir() && Some(p) != home.as_ref());
    v.sort();
    v.dedup();
    let all = v.clone();
    v.retain(|p| !all.iter().any(|o| o != p && p.starts_with(o)));
    v
}

fn scan() -> Vec<MediaFile> {
    let started = Instant::now();
    let mut out = Vec::new();
    let mut seen = 0usize;
    for root in roots() {
        let mut stack = vec![(root, 0usize)];
        while let Some((dir, depth)) = stack.pop() {
            if seen > MAX_ENTRIES || started.elapsed() > TIME_BUDGET {
                break;
            }
            let Ok(read) = fs::read_dir(&dir) else { continue };
            for e in read.flatten() {
                seen += 1;
                let Ok(ft) = e.file_type() else { continue };
                if ft.is_symlink() {
                    continue;
                }
                let name = e.file_name().to_string_lossy().into_owned();
                let Ok(meta) = e.metadata() else { continue };
                let hidden = hidden_meta(&name, &meta);
                if ft.is_dir() {
                    if !hidden && depth < MAX_DEPTH && !SKIP_DIRS.contains(&name.to_lowercase().as_str()) {
                        stack.push((e.path(), depth + 1));
                    }
                    continue;
                }
                let path = e.path().to_string_lossy().into_owned();
                let size = meta.len();
                out.push(MediaFile {
                    kind: kind_of(&name),
                    junk: is_junk(&name, &path, size, hidden),
                    modified: secs(meta.modified()),
                    name,
                    path,
                    size,
                    recent: false,
                });
            }
        }
    }
    out
}

/// Fichiers récents de Windows : (cible, date d'ouverture).
fn system_recents() -> Vec<(PathBuf, u64)> {
    #[cfg(windows)]
    {
        let Some(dir) = dirs::data_dir().map(|d| d.join("Microsoft").join("Windows").join("Recent")) else {
            return Vec::new();
        };
        let Ok(rd) = fs::read_dir(dir) else { return Vec::new() };
        rd.flatten()
            .filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")))
            .filter_map(|e| {
                let opened = e.metadata().ok().map(|m| secs(m.modified())).unwrap_or(0);
                let target = fs::read(e.path()).ok().and_then(|b| crate::files::lnk_target(&b))?;
                Some((target, opened))
            })
            .collect()
    }
    #[cfg(not(windows))]
    {
        crate::files::recent_paths().into_iter().map(|p| (p, 0)).collect()
    }
}

fn merge_recents(files: &mut Vec<MediaFile>) {
    let mut index: std::collections::HashMap<String, usize> = files.iter().enumerate().map(|(i, f)| (f.path.to_lowercase(), i)).collect();
    for (p, opened) in system_recents() {
        let Ok(meta) = fs::metadata(&p) else { continue };
        if !meta.is_file() {
            continue;
        }
        let path = p.to_string_lossy().into_owned();
        let modified = secs(meta.modified()).max(opened);
        if let Some(&i) = index.get(&path.to_lowercase()) {
            files[i].recent = true;
            files[i].modified = files[i].modified.max(modified);
            continue;
        }
        let Some(name) = p.file_name().map(|n| n.to_string_lossy().into_owned()) else { continue };
        let size = meta.len();
        index.insert(path.to_lowercase(), files.len());
        files.push(MediaFile {
            kind: kind_of(&name),
            junk: is_junk(&name, &path, size, hidden_meta(&name, &meta)),
            name,
            path,
            size,
            modified,
            recent: true,
        });
    }
}

struct Cache {
    at: Instant,
    files: Vec<MediaFile>,
}

static CACHE: Mutex<Option<Cache>> = Mutex::new(None);
/// Un seul parcours à la fois : les appels simultanés attendent le même résultat.
static SCANNING: Mutex<()> = Mutex::new(());

fn library(force: bool) -> Vec<MediaFile> {
    let _guard = SCANNING.lock().unwrap_or_else(|e| e.into_inner());
    {
        let cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(c) = cache.as_ref() {
            if !force && c.at.elapsed() < CACHE_TTL {
                return c.files.clone();
            }
        }
    }
    let mut files = scan();
    merge_recents(&mut files);
    files.sort_by(|a, b| b.modified.cmp(&a.modified));
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    *cache = Some(Cache { at: Instant::now(), files: files.clone() });
    files
}

/// Médias de l'utilisateur, plus récents d'abord.
/// `kind` : photo, video, music, document, archive (rien = tout).
/// `all` : inclure les fichiers techniques. `force` : refaire le parcours.
#[tauri::command]
pub async fn media_library(kind: Option<String>, all: Option<bool>, limit: Option<usize>, force: Option<bool>) -> Result<Vec<MediaFile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let all = all.unwrap_or(false);
        let limit = limit.unwrap_or(5000).min(50_000);
        library(force.unwrap_or(false))
            .into_iter()
            .filter(|f| all || !f.junk)
            .filter(|f| kind.as_deref().is_none_or(|k| k.is_empty() || k == "all" || f.kind == k))
            .take(limit)
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

/// Titre, artiste, album et durée lus dans les étiquettes des fichiers
/// (MP3, FLAC, OGG / Opus, M4A, WAV, MP4 / MOV). Lecture de quelques Ko seulement.
#[tauri::command]
pub async fn media_meta(paths: Vec<String>) -> Result<Vec<crate::mediatags::MediaMeta>, String> {
    tauri::async_runtime::spawn_blocking(move || paths.into_iter().take(500).map(|p| crate::mediatags::read(Path::new(&p))).collect())
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn junk_rules() {
        assert!(is_junk("desktop.ini", "C:/Users/a/desktop.ini", 100, false));
        assert!(is_junk("click.wav", "C:/Users/a/Music/click.wav", 30_000, false));
        assert!(is_junk("song.mp3", "C:/Users/a/AppData/Local/x/song.mp3", 5_000_000, false));
        assert!(is_junk("icon.png", "C:/Users/a/Pictures/icon.png", 4_000, false));
        assert!(is_junk("page.html", "C:/Users/a/Downloads/page.html", 40_000, false));
        assert!(!is_junk("Vacances.jpg", "C:/Users/a/Pictures/Vacances.jpg", 3_000_000, false));
        assert!(!is_junk("song.mp3", "C:/Users/a/Music/song.mp3", 5_000_000, false));
        assert!(is_junk("song.mp3", "C:/Users/a/Music/song.mp3", 5_000_000, true));
        assert_eq!(kind_of("A.JPG"), "photo");
        assert_eq!(kind_of("film.mkv"), "video");
        assert_eq!(kind_of("notes"), "other");
    }
}
