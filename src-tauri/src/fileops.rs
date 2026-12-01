//! Opérations sur les fichiers pour l'app Fichiers (clic droit, comme dans
//! l'Explorateur) : lister un dossier, copier / couper / coller (aussi avec
//! le presse-papiers de Windows), renommer, nouveau dossier, mettre à la
//! corbeille, extraire une archive, propriétés.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Serialize)]
pub struct DirEntry {
    name: String,
    path: String,
    dir: bool,
    size: Option<u64>,
    modified: Option<u64>,
    /// Fichier ou dossier caché / système.
    hidden: bool,
    /// Pour un raccourci (.lnk) : le fichier vers lequel il pointe.
    target: Option<String>,
}

fn entry(p: &Path) -> Option<DirEntry> {
    let meta = std::fs::metadata(p).ok()?;
    let name = p.file_name()?.to_string_lossy().into_owned();
    let is_lnk = meta.is_file() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("lnk"));
    // Un raccourci fait quelques Ko : le lire pour trouver sa cible est rapide.
    let target = if is_lnk && meta.len() < 1024 * 1024 {
        std::fs::read(p).ok().and_then(|b| crate::files::lnk_target(&b)).map(|t| t.to_string_lossy().into_owned())
    } else {
        None
    };
    Some(DirEntry {
        hidden: crate::medialib::hidden_meta(&name, &meta),
        name,
        path: p.to_string_lossy().into_owned(),
        dir: meta.is_dir(),
        size: meta.is_file().then(|| meta.len()),
        modified: meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()),
        target,
    })
}

/// Contenu d'un dossier : dossiers d'abord, puis fichiers, par nom.
/// Les éléments cachés sont renvoyés seulement avec `hidden`.
#[tauri::command]
pub async fn dir_list(path: String, hidden: Option<bool>) -> Result<Vec<DirEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let read = std::fs::read_dir(&path).map_err(|e| format!("Impossible d'ouvrir ce dossier : {e}"))?;
        let show_hidden = hidden.unwrap_or(false);
        let mut out: Vec<DirEntry> = read.flatten().filter_map(|e| entry(&e.path())).filter(|e| show_hidden || !e.hidden).collect();
        out.sort_by(|a, b| b.dir.cmp(&a.dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Nom libre dans `dir` : « photo.png » → « photo (2).png » si besoin.
fn free_name(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{e}")),
        _ => (name.to_string(), String::new()),
    };
    (2..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| !p.exists())
        .unwrap()
}

fn copy_rec(from: &Path, to: &Path) -> std::io::Result<()> {
    if from.is_dir() {
        std::fs::create_dir_all(to)?;
        for e in std::fs::read_dir(from)?.flatten() {
            copy_rec(&e.path(), &to.join(e.file_name()))?;
        }
        Ok(())
    } else {
        std::fs::copy(from, to).map(|_| ())
    }
}

/// Colle des fichiers dans `dest` (copie, ou déplacement si `cut`).
#[tauri::command]
pub async fn files_paste(sources: Vec<String>, dest: String, cut: bool) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dest = PathBuf::from(dest);
        if !dest.is_dir() {
            return Err("Le dossier de destination n'existe pas.".to_string());
        }
        let mut done = Vec::new();
        for src in sources {
            let src = PathBuf::from(src);
            let Some(name) = src.file_name().map(|n| n.to_string_lossy().into_owned()) else { continue };
            if dest.starts_with(&src) {
                return Err(format!("Impossible de mettre « {name} » dans lui-même."));
            }
            let target = if cut && src.parent() == Some(dest.as_path()) { continue } else { free_name(&dest, &name) };
            let r = if cut {
                // Même disque : simple renommage ; sinon copie puis suppression.
                std::fs::rename(&src, &target).or_else(|_| {
                    copy_rec(&src, &target)?;
                    if src.is_dir() { std::fs::remove_dir_all(&src) } else { std::fs::remove_file(&src) }
                })
            } else {
                copy_rec(&src, &target)
            };
            r.map_err(|e| format!("« {name} » : {e}"))?;
            done.push(target.to_string_lossy().into_owned());
        }
        Ok(done)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Met des fichiers à la corbeille (récupérables).
#[tauri::command]
pub async fn files_trash(paths: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || trash::delete_all(&paths).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn file_rename(path: String, name: String) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() || name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) {
        return Err("Ce nom contient des caractères interdits (/ \\ : * ? \" < > |).".into());
    }
    let p = PathBuf::from(&path);
    let target = p.with_file_name(name);
    if target.exists() {
        return Err("Un fichier porte déjà ce nom ici.".into());
    }
    std::fs::rename(&p, &target).map_err(|e| e.to_string())?;
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn folder_create(dir: String, name: Option<String>) -> Result<String, String> {
    let target = free_name(Path::new(&dir), name.as_deref().unwrap_or("Nouveau dossier"));
    std::fs::create_dir(&target).map_err(|e| e.to_string())?;
    Ok(target.to_string_lossy().into_owned())
}

/// 7-Zip installé ? (gère .rar, .7z, .zip…)
fn seven_zip() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        for var in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(pf) = std::env::var_os(var) {
                let p = Path::new(&pf).join("7-Zip").join("7z.exe");
                if p.is_file() {
                    return Some(p);
                }
            }
        }
        None
    }
    #[cfg(not(windows))]
    {
        ["7z", "7zz"].iter().find_map(|b| {
            std::process::Command::new(b).arg("i").output().ok().filter(|o| o.status.success()).map(|_| PathBuf::from(b))
        })
    }
}

fn extract_zip(archive: &Path, dest: &Path) -> Result<(), String> {
    let f = std::fs::File::open(archive).map_err(|e| e.to_string())?;
    let mut z = zip::ZipArchive::new(f).map_err(|e| format!("Archive illisible : {e}"))?;
    z.extract(dest).map_err(|e| e.to_string())
}

/// Extrait une archive dans un dossier du même nom, à côté d'elle.
/// .zip : intégré. .rar / .7z / .tar… : 7-Zip s'il est installé, sinon
/// l'outil tar de Windows 10 / 11 (qui lit aussi les .rar).
#[tauri::command]
pub async fn archive_extract(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let archive = PathBuf::from(&path);
        let parent = archive.parent().ok_or("Dossier introuvable")?.to_path_buf();
        let file = archive.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let lower = file.to_lowercase();
        let stem = [".tar.gz", ".tar.xz", ".tar.bz2", ".tgz"]
            .iter()
            .find_map(|e| lower.strip_suffix(e).map(|s| file[..s.len()].to_string()))
            .unwrap_or_else(|| file.rsplit_once('.').map(|(s, _)| s.to_string()).unwrap_or(file.clone()));
        let dest = free_name(&parent, &stem);
        std::fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        let result = if lower.ends_with(".zip") {
            extract_zip(&archive, &dest)
        } else if let Some(sz) = seven_zip() {
            let o = std::process::Command::new(sz)
                .arg("x")
                .arg(&archive)
                .arg(format!("-o{}", dest.display()))
                .arg("-y")
                .output()
                .map_err(|e| e.to_string())?;
            if o.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&o.stdout).lines().last().unwrap_or("Échec de 7-Zip").to_string()) }
        } else {
            let o = std::process::Command::new("tar").arg("-xf").arg(&archive).arg("-C").arg(&dest).output().map_err(|e| e.to_string())?;
            if o.status.success() {
                Ok(())
            } else {
                Err("Impossible d'extraire ce format : installe 7-Zip (gratuit) puis réessaie.".to_string())
            }
        };
        if let Err(e) = result {
            let _ = std::fs::remove_dir_all(&dest);
            return Err(e);
        }
        Ok(dest.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Fenêtre « Propriétés » de Windows pour un fichier.
#[tauri::command]
pub async fn file_properties(path: String) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_INVOKEIDLIST, SHELLEXECUTEINFOW};
        let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
        let verb = wide("properties");
        let file = wide(&path);
        let mut info: SHELLEXECUTEINFOW = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        info.fMask = SEE_MASK_INVOKEIDLIST;
        info.lpVerb = verb.as_ptr();
        info.lpFile = file.as_ptr();
        info.nShow = 5; // SW_SHOW
        if ShellExecuteExW(&mut info) == 0 {
            return Err("Impossible d'ouvrir les propriétés.".into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        Err("Disponible sur Windows.".into())
    }
}

/// Met des fichiers dans le presse-papiers de Windows (collables dans
/// l'Explorateur). `cut` : ils seront déplacés au lieu d'être copiés.
#[tauri::command]
pub async fn clipboard_set_files(paths: Vec<String>, cut: bool) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData};
        use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
        use windows_sys::Win32::UI::Shell::DROPFILES;
        const CF_HDROP: u32 = 15;
        // Liste des chemins : UTF-16, chacun terminé par 0, puis un 0 final.
        let mut list: Vec<u16> = Vec::new();
        for p in &paths {
            list.extend(p.encode_utf16());
            list.push(0);
        }
        list.push(0);
        let header = std::mem::size_of::<DROPFILES>();
        let bytes = header + list.len() * 2;
        let h = GlobalAlloc(GMEM_MOVEABLE, bytes);
        if h.is_null() {
            return Err("Mémoire insuffisante".into());
        }
        let ptr = GlobalLock(h) as *mut u8;
        let df = DROPFILES { pFiles: header as u32, pt: POINT { x: 0, y: 0 }, fNC: 0, fWide: 1 };
        std::ptr::write_unaligned(ptr as *mut DROPFILES, df);
        std::ptr::copy_nonoverlapping(list.as_ptr() as *const u8, ptr.add(header), list.len() * 2);
        GlobalUnlock(h);
        // Effet voulu : 1 = copier, 2 = déplacer (lu par l'Explorateur au moment de coller).
        let effect_fmt = RegisterClipboardFormatW("Preferred DropEffect\0".encode_utf16().collect::<Vec<u16>>().as_ptr());
        let he = GlobalAlloc(GMEM_MOVEABLE, 4);
        let pe = GlobalLock(he) as *mut u32;
        *pe = if cut { 2 } else { 1 };
        GlobalUnlock(he);
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return Err("Le presse-papiers est occupé, réessaie.".into());
        }
        EmptyClipboard();
        SetClipboardData(CF_HDROP, h);
        SetClipboardData(effect_fmt, he);
        CloseClipboard();
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (paths, cut);
        Ok(())
    }
}

#[derive(Serialize)]
pub struct ClipFiles {
    paths: Vec<String>,
    cut: bool,
}

/// Fichiers copiés dans l'Explorateur (pour « Coller » dans l'app).
#[tauri::command]
pub async fn clipboard_get_files() -> ClipFiles {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::DataExchange::{CloseClipboard, GetClipboardData, OpenClipboard, RegisterClipboardFormatW};
        use windows_sys::Win32::System::Memory::{GlobalLock, GlobalUnlock};
        use windows_sys::Win32::UI::Shell::DragQueryFileW;
        const CF_HDROP: u32 = 15;
        let mut out = ClipFiles { paths: vec![], cut: false };
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return out;
        }
        let h = GetClipboardData(CF_HDROP);
        if !h.is_null() {
            let count = DragQueryFileW(h, u32::MAX, std::ptr::null_mut(), 0);
            for i in 0..count {
                let len = DragQueryFileW(h, i, std::ptr::null_mut(), 0);
                let mut buf = vec![0u16; len as usize + 1];
                DragQueryFileW(h, i, buf.as_mut_ptr(), buf.len() as u32);
                out.paths.push(String::from_utf16_lossy(&buf[..len as usize]));
            }
            let fmt = RegisterClipboardFormatW("Preferred DropEffect\0".encode_utf16().collect::<Vec<u16>>().as_ptr());
            let he = GetClipboardData(fmt);
            if !he.is_null() {
                let p = GlobalLock(he) as *const u32;
                if !p.is_null() {
                    out.cut = *p & 2 != 0;
                    GlobalUnlock(he);
                }
            }
        }
        CloseClipboard();
        out
    }
    #[cfg(not(windows))]
    ClipFiles { paths: vec![], cut: false }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_names() {
        let dir = std::env::temp_dir().join(format!("ea-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.txt"), "x").unwrap();
        assert_eq!(free_name(&dir, "a.txt").file_name().unwrap(), "a (2).txt");
        assert_eq!(free_name(&dir, "b.txt").file_name().unwrap(), "b.txt");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn zip_roundtrip() {
        use std::io::Write;
        let dir = std::env::temp_dir().join(format!("ea-zip-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let zp = dir.join("t.zip");
        let mut w = zip::ZipWriter::new(std::fs::File::create(&zp).unwrap());
        w.start_file("hello.txt", zip::write::SimpleFileOptions::default()).unwrap();
        w.write_all(b"salut").unwrap();
        w.finish().unwrap();
        let out = dir.join("out");
        extract_zip(&zp, &out).unwrap();
        assert_eq!(std::fs::read_to_string(out.join("hello.txt")).unwrap(), "salut");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
