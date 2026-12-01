//! Icône Windows d'un fichier (.exe, .lnk, n'importe quel type) en PNG
//! « data:image/png;base64,… », et infos de version d'un exécutable
//! (nom lisible, éditeur). Partagé par plusieurs modules (démarrage,
//! nettoyeur, gestionnaire des tâches…).

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

/// Cache mémoire chemin -> icône (None = pas d'icône, inutile de réessayer).
fn cache() -> &'static Mutex<HashMap<String, Option<String>>> {
    static C: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Nettoie un chemin venu d'une ligne de commande : guillemets, variables %X%.
pub fn clean_path(raw: &str) -> String {
    expand_env(raw.trim().trim_matches('"').trim())
}

/// Remplace les %VARIABLE% connues (pas d'appel système).
pub fn expand_env(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('%') {
            Some(end) => {
                let name = &after[..end];
                match std::env::var(name) {
                    Ok(v) if !name.is_empty() => out.push_str(&v),
                    _ => {
                        out.push('%');
                        out.push_str(name);
                        out.push('%');
                    }
                }
                rest = &after[end + 1..];
            }
            None => {
                out.push_str(&rest[start..]);
                rest = "";
            }
        }
    }
    out.push_str(rest);
    out
}

/// Icône du fichier `path` en PNG (data URL), 48 px si possible, sinon 32 px.
#[tauri::command]
pub async fn exe_icon(path: String) -> Option<String> {
    let path = clean_path(&path);
    if path.is_empty() || path.len() > 1024 {
        return None;
    }
    if let Ok(c) = cache().lock() {
        if let Some(v) = c.get(&path) {
            return v.clone();
        }
    }
    let key = path.clone();
    let icon = tauri::async_runtime::spawn_blocking(move || icon_png(&path))
        .await
        .ok()
        .flatten();
    if let Ok(mut c) = cache().lock() {
        if c.len() > 2000 {
            c.clear();
        }
        c.insert(key, icon.clone());
    }
    icon
}

#[cfg(not(windows))]
fn icon_png(_path: &str) -> Option<String> {
    None
}

/// Infos de version d'un exécutable (onglet « Détails » des propriétés).
#[derive(Default, Debug, Clone)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct VersionInfo {
    pub description: Option<String>,
    pub product: Option<String>,
    pub company: Option<String>,
}

impl VersionInfo {
    /// Nom lisible : le produit (« Discord », « Steam »), sauf pour les
    /// programmes de Windows dont le produit est « Système d'exploitation… ».
    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn display_name(&self) -> Option<String> {
        let generic = |s: &String| {
            let l = s.to_lowercase();
            l.contains("operating system") || l.contains("exploitation")
        };
        match (&self.product, &self.description) {
            (Some(p), Some(d)) if generic(p) => Some(d.clone()),
            (Some(p), _) if !generic(p) => Some(p.clone()),
            (_, Some(d)) => Some(d.clone()),
            _ => None,
        }
    }
}

#[cfg(not(windows))]
#[allow(dead_code)]
pub fn version_info(_path: &str) -> VersionInfo {
    VersionInfo::default()
}

#[cfg(windows)]
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn icon_png(path: &str) -> Option<String> {
    use base64::Engine;
    use windows_sys::Win32::UI::Shell::{SHDefExtractIconW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON, SHGetFileInfoW};
    use windows_sys::Win32::UI::WindowsAndMessaging::{DestroyIcon, HICON};

    // SHGetFileInfo demande COM initialisé sur le thread.
    let com = unsafe {
        windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_APARTMENTTHREADED)
    };
    let w = wide(path);
    let lower = path.to_lowercase();
    let mut hicon: HICON = std::ptr::null_mut();

    // 1) .exe / .dll / .ico : extraction directe en 48 px.
    if lower.ends_with(".exe") || lower.ends_with(".dll") || lower.ends_with(".ico") {
        let mut small: HICON = std::ptr::null_mut();
        let hr = unsafe { SHDefExtractIconW(w.as_ptr(), 0, 0, &mut hicon, &mut small, (16 << 16) | 48) };
        if !small.is_null() {
            unsafe { DestroyIcon(small) };
        }
        if hr != 0 {
            hicon = std::ptr::null_mut();
        }
    }
    // 2) Sinon (raccourci, autre type) : icône de l'Explorateur, 32 px.
    if hicon.is_null() {
        let mut info: SHFILEINFOW = unsafe { std::mem::zeroed() };
        let ok = unsafe {
            SHGetFileInfoW(w.as_ptr(), 0, &mut info, std::mem::size_of::<SHFILEINFOW>() as u32, SHGFI_ICON | SHGFI_LARGEICON)
        };
        if ok != 0 {
            hicon = info.hIcon;
        }
    }
    let result = if hicon.is_null() {
        None
    } else {
        let px = unsafe { hicon_to_rgba(hicon) };
        unsafe { DestroyIcon(hicon) };
        px.and_then(|(w, h, rgba)| encode_png(w, h, &rgba))
            .map(|png| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)))
    };
    if com.is_ok() {
        unsafe { windows::Win32::System::Com::CoUninitialize() };
    }
    result
}

#[cfg(windows)]
fn encode_png(w: u32, h: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut wr = enc.write_header().ok()?;
        wr.write_image_data(rgba).ok()?;
    }
    Some(out)
}

/// Lit les pixels d'une icône (couleur + masque) en RGBA.
#[cfg(windows)]
unsafe fn hicon_to_rgba(hicon: windows_sys::Win32::UI::WindowsAndMessaging::HICON) -> Option<(u32, u32, Vec<u8>)> {
    use windows_sys::Win32::Graphics::Gdi::*;
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetIconInfo, ICONINFO};

    let mut ii: ICONINFO = unsafe { std::mem::zeroed() };
    if unsafe { GetIconInfo(hicon, &mut ii) } == 0 {
        return None;
    }
    let free = |ii: &ICONINFO| unsafe {
        if !ii.hbmColor.is_null() {
            DeleteObject(ii.hbmColor);
        }
        if !ii.hbmMask.is_null() {
            DeleteObject(ii.hbmMask);
        }
    };
    if ii.hbmColor.is_null() {
        free(&ii);
        return None; // icône monochrome : rare, on abandonne
    }
    let mut bm: BITMAP = unsafe { std::mem::zeroed() };
    if unsafe { GetObjectW(ii.hbmColor, std::mem::size_of::<BITMAP>() as i32, &mut bm as *mut _ as *mut _) } == 0 {
        free(&ii);
        return None;
    }
    let (w, h) = (bm.bmWidth.max(0) as u32, bm.bmHeight.max(0) as u32);
    if w == 0 || h == 0 || w > 256 || h > 256 {
        free(&ii);
        return None;
    }
    let dc = unsafe { CreateCompatibleDC(std::ptr::null_mut()) };
    let read = |hbm: HBITMAP| -> Option<Vec<u8>> {
        let mut bi: BITMAPINFO = unsafe { std::mem::zeroed() };
        bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bi.bmiHeader.biWidth = w as i32;
        bi.bmiHeader.biHeight = -(h as i32); // de haut en bas
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        bi.bmiHeader.biCompression = BI_RGB;
        let mut buf = vec![0u8; (w * h * 4) as usize];
        let lines = unsafe { GetDIBits(dc, hbm, 0, h, buf.as_mut_ptr() as *mut _, &mut bi, DIB_RGB_COLORS) };
        (lines > 0).then_some(buf)
    };
    let color = read(ii.hbmColor);
    let mask = if ii.hbmMask.is_null() { None } else { read(ii.hbmMask) };
    unsafe { DeleteDC(dc) };
    free(&ii);
    let mut px = color?;
    // Icône ancienne sans canal alpha : la transparence vient du masque.
    let has_alpha = px.chunks_exact(4).any(|p| p[3] != 0);
    for (i, p) in px.chunks_exact_mut(4).enumerate() {
        p.swap(0, 2); // BGRA -> RGBA
        if !has_alpha {
            let transparent = mask.as_ref().is_some_and(|m| m.get(i * 4).copied().unwrap_or(0) != 0);
            p[3] = if transparent { 0 } else { 255 };
        }
    }
    Some((w, h, px))
}

/// Description, produit et éditeur (ressources de version de l'exe).
#[cfg(windows)]
pub fn version_info(path: &str) -> VersionInfo {
    use windows_sys::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
    let w = wide(path);
    let mut handle = 0u32;
    let size = unsafe { GetFileVersionInfoSizeW(w.as_ptr(), &mut handle) };
    if size == 0 || size > 16 * 1024 * 1024 {
        return VersionInfo::default();
    }
    let mut data = vec![0u8; size as usize];
    if unsafe { GetFileVersionInfoW(w.as_ptr(), 0, size, data.as_mut_ptr() as *mut _) } == 0 {
        return VersionInfo::default();
    }
    // Langues disponibles ; à défaut, anglais US / Unicode.
    let mut langs: Vec<(u16, u16)> = Vec::new();
    unsafe {
        let mut p: *mut core::ffi::c_void = std::ptr::null_mut();
        let mut len = 0u32;
        if VerQueryValueW(data.as_ptr() as *const _, wide("\\VarFileInfo\\Translation").as_ptr(), &mut p, &mut len) != 0
            && !p.is_null()
        {
            let n = (len as usize) / 4;
            let pairs = std::slice::from_raw_parts(p as *const u16, n * 2);
            for c in pairs.chunks_exact(2) {
                langs.push((c[0], c[1]));
            }
        }
    }
    langs.extend([(0x0409, 0x04B0), (0x0409, 0x04E4), (0x040C, 0x04B0)]);
    let query = |name: &str| -> Option<String> {
        for (lang, cp) in &langs {
            let key = format!("\\StringFileInfo\\{lang:04x}{cp:04x}\\{name}");
            let mut p: *mut core::ffi::c_void = std::ptr::null_mut();
            let mut len = 0u32;
            let ok = unsafe { VerQueryValueW(data.as_ptr() as *const _, wide(&key).as_ptr(), &mut p, &mut len) };
            if ok != 0 && !p.is_null() && len > 0 {
                let s = unsafe { std::slice::from_raw_parts(p as *const u16, len as usize) };
                let end = s.iter().position(|&c| c == 0).unwrap_or(s.len());
                let v = String::from_utf16_lossy(&s[..end]).trim().to_string();
                if !v.is_empty() {
                    return Some(v);
                }
            }
        }
        None
    };
    VersionInfo {
        description: query("FileDescription"),
        product: query("ProductName"),
        company: query("CompanyName"),
    }
}
