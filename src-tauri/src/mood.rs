//! Mood Auto : des scénarios en un clic, comme les Raccourcis d'iOS.
//! Un mood enchaîne des étapes : lancer une app ou un jeu, ouvrir un site,
//! placer chaque fenêtre sur un écran et une zone précis, réduire ou fermer
//! le reste, attendre, changer de plan d'alimentation…
//!
//! Le placement des fenêtres utilise l'API Windows. Sur macOS / Linux les
//! apps sont lancées mais pas déplacées.

use serde::{Deserialize, Serialize};
use std::process::Command;
use std::time::Duration;
#[cfg(windows)]
use std::time::Instant;
use tauri::{AppHandle, Emitter};

#[derive(Serialize)]
pub struct MonitorInfo {
    index: usize,
    name: String,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    primary: bool,
    /// Mise à l'échelle de Windows (1 = 100 %, 1.25 = 125 %…).
    scale: f64,
    /// Surface utile (sans la barre des tâches), en pixels réels.
    work_width: u32,
    work_height: u32,
}

/// Écrans branchés, dans l'ordre du système (positions en pixels réels).
#[tauri::command]
pub async fn mood_monitors(app: AppHandle) -> Vec<MonitorInfo> {
    let primary = app.primary_monitor().ok().flatten().map(|m| *m.position());
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .enumerate()
        .map(|(i, m)| MonitorInfo {
            index: i,
            name: m
                .name()
                .cloned()
                .unwrap_or_else(|| format!("Écran {}", i + 1)),
            x: m.position().x,
            y: m.position().y,
            width: m.size().width,
            height: m.size().height,
            primary: Some(*m.position()) == primary,
            scale: m.scale_factor(),
            work_width: m.work_area().size.width,
            work_height: m.work_area().size.height,
        })
        .collect()
}

#[derive(Serialize)]
pub struct MinSize {
    process: String,
    /// Taille minimale VISIBLE, en pixels réels, mesurée sur un écran à `scale`.
    width: i32,
    height: i32,
    scale: f64,
}

/// Mesure la taille minimale réelle des apps ouvertes : chaque fenêtre est
/// rétrécie un instant au plus petit possible (l'app impose sa limite), on
/// note la taille obtenue, puis on la remet exactement comme avant.
#[tauri::command]
pub async fn mood_min_sizes(app: AppHandle, processes: Vec<String>) -> Vec<MinSize> {
    #[cfg(windows)]
    {
        let mons: Vec<((i32, i32, i32, i32), f64)> = app
            .available_monitors()
            .unwrap_or_default()
            .iter()
            .map(|m| ((m.position().x, m.position().y, m.size().width as i32, m.size().height as i32), m.scale_factor()))
            .collect();
        tauri::async_runtime::spawn_blocking(move || {
            let wanted: Vec<String> = processes.iter().map(|p| p.to_lowercase()).filter(|p| !p.is_empty()).collect();
            let mut out = Vec::new();
            let all = win::windows();
            for p in wanted {
                let Some(w) = all
                    .iter()
                    .filter(|w| w.process.to_lowercase() == p && !win::is_ours(w.hwnd) && !win::is_minimized(w.hwnd))
                    .max_by_key(|w| {
                        let r = win::rect(w.hwnd);
                        ((r.right - r.left) as i64) * ((r.bottom - r.top) as i64)
                    })
                else {
                    continue;
                };
                let vis = win::visible_rect(w.hwnd);
                let (cx, cy) = ((vis.left + vis.right) / 2, (vis.top + vis.bottom) / 2);
                let scale = mons
                    .iter()
                    .find(|((x, y, ww, hh), _)| cx >= *x && cx < x + ww && cy >= *y && cy < y + hh)
                    .map(|(_, s)| *s)
                    .unwrap_or(1.0);
                if let Some((mw, mh)) = win::min_size(w.hwnd) {
                    out.push(MinSize { process: w.process.clone(), width: mw, height: mh, scale });
                }
            }
            out
        })
        .await
        .unwrap_or_default()
    }
    #[cfg(not(windows))]
    {
        let _ = (app, processes);
        Vec::new()
    }
}

#[derive(Deserialize, Clone)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Step {
    /// Lance un programme, un raccourci .lnk, un jeu (steam://…) ou un fichier.
    Launch {
        path: String,
        #[serde(default)]
        args: String,
        /// Nom du processus dont la fenêtre doit être placée (ex. Discord.exe).
        #[serde(default)]
        process: String,
        monitor: Option<usize>,
        /// maximize, left, right, top, bottom, top-left, top-right, bottom-left, bottom-right, center, none.
        #[serde(default)]
        placement: String,
        /// Temps maximum pour voir la fenêtre apparaître.
        #[serde(default)]
        wait: u64,
    },
    /// Ouvre un site dans le navigateur par défaut.
    Url {
        url: String,
    },
    /// Place une fenêtre déjà ouverte.
    Place {
        process: String,
        monitor: Option<usize>,
        placement: String,
    },
    /// Réduit toutes les fenêtres qui ne font pas partie du mood.
    MinimizeOthers,
    /// Ferme une application (demande polie, comme un clic sur la croix).
    Close {
        process: String,
    },
    Wait {
        seconds: f64,
    },
    /// Plan d'alimentation Windows (GUID).
    Power {
        guid: String,
    },
    /// Ouvre une page d'EssentialsApp (géré par l'interface).
    Page {
        route: String,
    },
    /// Volume d'une app (ex. « spotify » à 10 %) ou volume général (« master »).
    /// Réglé dès que l'app fait du son, sans bloquer les étapes suivantes.
    Volume {
        process: String,
        /// De 0 à 100.
        level: f32,
    },
    /// Sortie son de l'ordinateur (nom ou partie du nom : « casque », « enceintes »…).
    AudioOutput {
        name: String,
    },
    /// Lance une playlist / un album / un titre Spotify (géré par l'interface).
    Spotify {
        uri: String,
        /// Volume de Spotify à appliquer en même temps (facultatif).
        #[serde(default)]
        volume: Option<f32>,
    },
    /// Joue de la musique : lance Spotify (s'il est fermé) et reprend ce qui était en cours.
    Music {
        #[serde(default)]
        volume: Option<f32>,
    },
}

#[derive(Serialize, Clone)]
struct StepEvent {
    run: String,
    index: usize,
    status: String,
    message: String,
}

/// Remplace %VARIABLE% (Windows) et ~ par leurs valeurs.
fn expand(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(start) = rest.find('%') {
        let Some(len) = rest[start + 1..].find('%') else {
            break;
        };
        let name = &rest[start + 1..start + 1 + len];
        out.push_str(&rest[..start]);
        match std::env::var(name) {
            Ok(v) if !name.is_empty() => out.push_str(&v),
            _ => out.push_str(&rest[start..start + len + 2]),
        }
        rest = &rest[start + len + 2..];
    }
    out.push_str(rest);
    if let Some(r) = out.strip_prefix("~") {
        if let Some(h) = dirs::home_dir() {
            return format!("{}{r}", h.to_string_lossy());
        }
    }
    out
}

/// Découpe les arguments en respectant les guillemets.
fn split_args(s: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut cur = String::new();
    let mut quoted = false;
    for c in s.chars() {
        match c {
            '"' => quoted = !quoted,
            ' ' if !quoted => {
                if !cur.is_empty() {
                    args.push(std::mem::take(&mut cur));
                }
            }
            _ => cur.push(c),
        }
    }
    if !cur.is_empty() {
        args.push(cur);
    }
    args
}

fn launch(path: &str, args: &str) -> Result<(), String> {
    let path = expand(path.trim());
    if path.is_empty() {
        return Err("Aucun programme indiqué".into());
    }
    let is_exe = path.to_lowercase().ends_with(".exe")
        || (!cfg!(windows) && std::path::Path::new(&path).is_file());
    if is_exe {
        Command::new(&path)
            .args(split_args(&expand(args)))
            .current_dir(
                std::path::Path::new(&path)
                    .parent()
                    .unwrap_or(std::path::Path::new(".")),
            )
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Impossible de lancer {path} : {e}"))
    } else {
        // Raccourcis, liens steam://, epic://, fichiers… : ouverts comme un double-clic.
        tauri_plugin_opener::open_path(&path, None::<&str>)
            .or_else(|_| tauri_plugin_opener::open_url(&path, None::<&str>))
            .map_err(|e| e.to_string())
    }
}

fn default_process(path: &str) -> String {
    std::path::Path::new(&expand(path))
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|n| n.to_lowercase().ends_with(".exe"))
        .unwrap_or_default()
}

// ---------- Fenêtres (Windows) ----------

#[cfg(windows)]
mod win {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::Foundation::{BOOL, CloseHandle, HWND, LPARAM, RECT};
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    pub struct Win {
        pub hwnd: HWND,
        pub process: String,
        pub title: String,
    }

    fn process_name(pid: u32) -> String {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return String::new();
            }
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut len);
            CloseHandle(h);
            if ok == 0 {
                return String::new();
            }
            let path = std::ffi::OsString::from_wide(&buf[..len as usize]);
            std::path::Path::new(&path)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default()
        }
    }

    unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
        unsafe {
            let list = &mut *(lparam as *mut Vec<HWND>);
            if IsWindowVisible(hwnd) != 0
                && GetWindow(hwnd, GW_OWNER).is_null()
                && GetWindowTextLengthW(hwnd) > 0
            {
                list.push(hwnd);
            }
            1
        }
    }

    /// Fenêtres principales visibles, avec le nom de leur processus.
    pub fn windows() -> Vec<Win> {
        let mut hwnds: Vec<HWND> = Vec::new();
        unsafe {
            EnumWindows(Some(collect), &mut hwnds as *mut _ as LPARAM);
        }
        hwnds
            .into_iter()
            .map(|hwnd| unsafe {
                let mut pid = 0u32;
                GetWindowThreadProcessId(hwnd, &mut pid);
                let mut buf = [0u16; 512];
                let n = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
                Win {
                    hwnd,
                    process: process_name(pid),
                    title: String::from_utf16_lossy(&buf[..n.max(0) as usize]),
                }
            })
            .collect()
    }

    /// Taille minimale visible imposée par l'app : on rétrécit la fenêtre au
    /// minimum (sans la déplacer ni l'activer), on lit le résultat, et on la
    /// remet comme elle était (agrandie comprise).
    pub fn min_size(hwnd: HWND) -> Option<(i32, i32)> {
        unsafe {
            let was_max = IsZoomed(hwnd) != 0;
            let mut wp: WINDOWPLACEMENT = std::mem::zeroed();
            wp.length = std::mem::size_of::<WINDOWPLACEMENT>() as u32;
            if GetWindowPlacement(hwnd, &mut wp) == 0 {
                return None;
            }
            if was_max {
                ShowWindow(hwnd, SW_RESTORE);
            }
            let before = rect(hwnd);
            let flags = SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOMOVE;
            SetWindowPos(hwnd, std::ptr::null_mut(), 0, 0, 1, 1, flags);
            let vis = visible_rect(hwnd);
            let size = (vis.right - vis.left, vis.bottom - vis.top);
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                before.left,
                before.top,
                before.right - before.left,
                before.bottom - before.top,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
            SetWindowPlacement(hwnd, &wp);
            (size.0 > 0 && size.1 > 0).then_some(size)
        }
    }

    /// Rectangle VISIBLE de la fenêtre (sans les bordures invisibles de
    /// redimensionnement de Windows 10/11, ~7 px à gauche, à droite et en bas).
    pub fn visible_rect(hwnd: HWND) -> RECT {
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        let ok = unsafe {
            windows_sys::Win32::Graphics::Dwm::DwmGetWindowAttribute(
                hwnd,
                windows_sys::Win32::Graphics::Dwm::DWMWA_EXTENDED_FRAME_BOUNDS as u32,
                &mut r as *mut RECT as *mut core::ffi::c_void,
                std::mem::size_of::<RECT>() as u32,
            )
        };
        if ok != 0 || r.right <= r.left {
            return rect(hwnd);
        }
        r
    }

    /// Place la fenêtre pour que sa partie VISIBLE occupe exactement la zone
    /// (x, y, w, h), sans déborder de `area` (surface utile de l'écran).
    /// - Passer d'un écran à un autre avec une mise à l'échelle différente
    ///   (100 % / 125 % / 150 %) fait redimensionner la fenêtre par l'app :
    ///   on la pose d'abord sur le bon écran, puis on corrige la taille.
    /// - Si l'app refuse d'être aussi petite (taille minimale, ex. Spotify),
    ///   on la décale pour qu'elle reste entièrement sur son écran.
    /// Renvoie le rectangle visible obtenu.
    pub fn place(hwnd: HWND, x: i32, y: i32, w: i32, h: i32, maximize: bool, area: (i32, i32, i32, i32)) -> RECT {
        unsafe {
            if IsZoomed(hwnd) != 0 || IsIconic(hwnd) != 0 {
                ShowWindow(hwnd, SW_RESTORE);
            }
            let flags = SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW;
            // 1) Sur le bon écran (déclenche le changement de DPI s'il y en a un).
            SetWindowPos(hwnd, std::ptr::null_mut(), x, y, w, h, flags);
            // 2) Taille exacte en tenant compte des bordures invisibles (deux
            //    passes : la première peut encore changer d'échelle).
            for _ in 0..2 {
                let outer = rect(hwnd);
                let vis = visible_rect(hwnd);
                let (ml, mt) = (vis.left - outer.left, vis.top - outer.top);
                let (mr, mb) = (outer.right - vis.right, outer.bottom - vis.bottom);
                SetWindowPos(hwnd, std::ptr::null_mut(), x - ml, y - mt, w + ml + mr, h + mt + mb, flags);
            }
            // 3) Taille minimale de l'app plus grande que la zone : on la garde sur l'écran.
            let (ax, ay, aw, ah) = area;
            let vis = visible_rect(hwnd);
            let (mut dx, mut dy) = (0, 0);
            if vis.right > ax + aw {
                dx = ax + aw - vis.right;
            }
            if vis.left + dx < ax {
                dx = ax - vis.left;
            }
            if vis.bottom > ay + ah {
                dy = ay + ah - vis.bottom;
            }
            if vis.top + dy < ay {
                dy = ay - vis.top;
            }
            if dx != 0 || dy != 0 {
                let outer = rect(hwnd);
                SetWindowPos(hwnd, std::ptr::null_mut(), outer.left + dx, outer.top + dy, 0, 0, flags | SWP_NOSIZE);
            }
            if maximize {
                ShowWindow(hwnd, SW_MAXIMIZE);
            }
            SetForegroundWindow(hwnd);
            visible_rect(hwnd)
        }
    }

    pub fn is_maximized(hwnd: HWND) -> bool {
        unsafe { IsZoomed(hwnd) != 0 }
    }

    pub fn is_minimized(hwnd: HWND) -> bool {
        unsafe { IsIconic(hwnd) != 0 }
    }

    pub fn alive(hwnd: HWND) -> bool {
        unsafe { IsWindow(hwnd) != 0 && IsWindowVisible(hwnd) != 0 }
    }

    pub fn minimize(hwnd: HWND) {
        unsafe {
            ShowWindow(hwnd, SW_MINIMIZE);
        }
    }

    pub fn close(hwnd: HWND) {
        unsafe {
            PostMessageW(hwnd, WM_CLOSE, 0, 0);
        }
    }

    pub fn is_ours(hwnd: HWND) -> bool {
        let mut pid = 0u32;
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut pid);
        }
        pid == std::process::id()
    }

    pub fn rect(hwnd: HWND) -> RECT {
        let mut r = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        unsafe {
            GetWindowRect(hwnd, &mut r);
        }
        r
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
/// Zone (x, y, largeur, hauteur) d'un placement dans la surface utile d'un écran.
fn zone(area: (i32, i32, i32, i32), placement: &str) -> (i32, i32, i32, i32, bool) {
    let (x, y, w, h) = area;
    // Disposition dessinée : « custom:x,y,l,h » en fractions de l'écran (0 à 1).
    if let Some(r) = custom_rect(placement) {
        let px = |f: f64, total: i32| (f * total as f64).round() as i32;
        let (cx, cy) = (x + px(r.0, w), y + px(r.1, h));
        let (cw, ch) = (px(r.2, w).max(120), px(r.3, h).max(80));
        return (cx, cy, cw, ch, false);
    }
    let (hw, hh) = (w / 2, h / 2);
    match placement {
        "left" => (x, y, hw, h, false),
        "right" => (x + hw, y, w - hw, h, false),
        "top" => (x, y, w, hh, false),
        "bottom" => (x, y + hh, w, h - hh, false),
        "top-left" => (x, y, hw, hh, false),
        "top-right" => (x + hw, y, w - hw, hh, false),
        "bottom-left" => (x, y + hh, hw, h - hh, false),
        "bottom-right" => (x + hw, y + hh, w - hw, h - hh, false),
        "center" => (x + w / 5, y + h / 7, w * 3 / 5, h * 5 / 7, false),
        _ => (x, y, w, h, true),
    }
}

/// Lit « custom:x,y,l,h » (fractions bornées entre 0 et 1).
fn custom_rect(placement: &str) -> Option<(f64, f64, f64, f64)> {
    let v: Vec<f64> = placement
        .strip_prefix("custom:")?
        .split(',')
        .map(|p| p.trim().parse::<f64>().ok().filter(|f| f.is_finite()))
        .collect::<Option<Vec<_>>>()?;
    if v.len() != 4 {
        return None;
    }
    let c = |f: f64| f.clamp(0.0, 1.0);
    let (x, y) = (c(v[0]), c(v[1]));
    let (w, h) = (c(v[2]).min(1.0 - x).max(0.02), c(v[3]).min(1.0 - y).max(0.02));
    Some((x, y, w, h))
}

#[cfg_attr(not(windows), allow(dead_code))]
fn work_area(app: &AppHandle, monitor: Option<usize>) -> Option<(i32, i32, i32, i32)> {
    let monitors = app.available_monitors().ok()?;
    let m = match monitor {
        Some(i) => monitors.get(i)?.clone(),
        None => app.primary_monitor().ok().flatten()?,
    };
    let a = m.work_area();
    Some((
        a.position.x,
        a.position.y,
        a.size.width as i32,
        a.size.height as i32,
    ))
}

/// Attend la fenêtre de `process` puis la place. Renvoie vrai si placée.
#[cfg_attr(not(windows), allow(unused_variables))]
fn place_process(
    app: &AppHandle,
    process: &str,
    monitor: Option<usize>,
    placement: &str,
    wait: u64,
    keep: &mut Vec<usize>,
) -> Result<bool, String> {
    #[cfg(windows)]
    {
        if process.is_empty() || placement == "none" {
            return Ok(false);
        }
        let area = work_area(app, monitor).ok_or("Écran introuvable")?;
        let target = process.to_lowercase();
        let deadline = Instant::now() + Duration::from_secs(wait.clamp(1, 180));
        // Fenêtre principale de l'app : la plus grande, hors écrans de
        // chargement (« Discord Updater », splash…).
        let best = |target: &str| -> Option<(usize, Vec<usize>)> {
            let found: Vec<_> = win::windows().into_iter().filter(|w| w.process.to_lowercase() == target).collect();
            let all = found.iter().map(|w| w.hwnd as usize).collect::<Vec<_>>();
            let area = |w: &win::Win| {
                let r = win::rect(w.hwnd);
                ((r.right - r.left).max(0) as i64) * ((r.bottom - r.top).max(0) as i64)
            };
            let main = found
                .iter()
                .filter(|w| {
                    let t = w.title.to_lowercase();
                    !(t.contains("updater") || t.contains("splash") || t.contains("loading") || t.contains("chargement"))
                })
                .max_by_key(|w| area(w))
                .or_else(|| found.iter().max_by_key(|w| area(w)))?;
            Some((main.hwnd as usize, all))
        };
        let (x, y, ww, hh, max) = zone(area, placement);
        loop {
            if let Some((hwnd, all)) = best(&target) {
                // Laisse à l'app le temps de finir d'afficher sa fenêtre.
                std::thread::sleep(Duration::from_millis(900));
                let (hwnd, all) = best(&target).unwrap_or((hwnd, all));
                let mut got = win::place(hwnd as _, x, y, ww, hh, max, area);
                keep.extend(all);
                // Certaines apps (Discord, navigateurs…) se ré-agrandissent ou
                // ouvrent leur vraie fenêtre juste après : on surveille 15 s en
                // arrière-plan et on replace si besoin, sans bloquer la suite.
                let target2 = target.clone();
                std::thread::spawn(move || {
                    let until = Instant::now() + Duration::from_secs(15);
                    let mut last = hwnd;
                    let mut stable = 0;
                    while Instant::now() < until && stable < 6 {
                        std::thread::sleep(Duration::from_millis(600));
                        let Some((cur, _)) = best(&target2) else { continue };
                        // Comparé à ce qu'on a obtenu (l'app peut imposer une taille minimale).
                        let r = win::visible_rect(cur as _);
                        let off = (r.left - got.left).abs() > 24 || (r.top - got.top).abs() > 24 || (r.right - got.right).abs() > 24 || (r.bottom - got.bottom).abs() > 24;
                        let wrong = if max { !win::is_maximized(cur as _) } else { win::is_maximized(cur as _) || off };
                        if cur != last || wrong || !win::alive(last as _) {
                            got = win::place(cur as _, x, y, ww, hh, max, area);
                            last = cur;
                            stable = 0;
                        } else {
                            stable += 1;
                        }
                    }
                });
                return Ok(true);
            }
            if Instant::now() > deadline {
                return Err(format!(
                    "Fenêtre de {process} introuvable (vérifie le nom du processus)."
                ));
            }
            std::thread::sleep(Duration::from_millis(500));
        }
    }
    #[cfg(not(windows))]
    Ok(false)
}

#[derive(Serialize)]
pub struct OpenWindow {
    process: String,
    title: String,
}

#[derive(Serialize)]
pub struct WindowRect {
    process: String,
    title: String,
    monitor: usize,
    /// Position et taille en fractions de la surface utile de l'écran.
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    maximized: bool,
}

/// Où sont les fenêtres en ce moment (pour « Reprendre ma disposition actuelle »).
#[tauri::command]
pub async fn mood_window_rects(app: AppHandle) -> Vec<WindowRect> {
    #[cfg(windows)]
    {
        let areas: Vec<(i32, i32, i32, i32)> = app
            .available_monitors()
            .unwrap_or_default()
            .iter()
            .map(|m| {
                let a = m.work_area();
                (a.position.x, a.position.y, a.size.width as i32, a.size.height as i32)
            })
            .collect();
        tauri::async_runtime::spawn_blocking(move || {
            win::windows()
                .into_iter()
                .filter(|w| !w.process.is_empty() && !win::is_ours(w.hwnd) && !win::is_minimized(w.hwnd))
                .filter_map(|w| {
                    let r = win::visible_rect(w.hwnd);
                    let (cx, cy) = ((r.left + r.right) / 2, (r.top + r.bottom) / 2);
                    let (i, a) = areas
                        .iter()
                        .enumerate()
                        .find(|(_, a)| cx >= a.0 && cx < a.0 + a.2 && cy >= a.1 && cy < a.1 + a.3)?;
                    if a.2 <= 0 || a.3 <= 0 {
                        return None;
                    }
                    let f = |v: i32, o: i32, t: i32| ((v - o) as f64 / t as f64).clamp(0.0, 1.0);
                    let (x0, y0) = (f(r.left, a.0, a.2), f(r.top, a.1, a.3));
                    let (x1, y1) = (f(r.right, a.0, a.2), f(r.bottom, a.1, a.3));
                    if x1 - x0 < 0.03 || y1 - y0 < 0.03 {
                        return None;
                    }
                    Some(WindowRect {
                        process: w.process,
                        title: w.title,
                        monitor: i,
                        x: x0,
                        y: y0,
                        w: x1 - x0,
                        h: y1 - y0,
                        maximized: win::is_maximized(w.hwnd),
                    })
                })
                .collect()
        })
        .await
        .unwrap_or_default()
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Vec::new()
    }
}

/// Fenêtres ouvertes : aide à trouver le nom de processus d'une app.
#[tauri::command]
pub async fn mood_windows() -> Vec<OpenWindow> {
    #[cfg(windows)]
    {
        let mut v: Vec<OpenWindow> = win::windows()
            .into_iter()
            .filter(|w| !w.process.is_empty())
            .map(|w| OpenWindow {
                process: w.process,
                title: w.title,
            })
            .collect();
        v.sort_by(|a, b| a.process.to_lowercase().cmp(&b.process.to_lowercase()));
        v
    }
    #[cfg(not(windows))]
    Vec::new()
}

/// Exécute les étapes d'un mood, dans l'ordre, en prévenant l'interface.
#[tauri::command]
pub async fn mood_run(app: AppHandle, run: String, steps: Vec<Step>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let emit = |index: usize, status: &str, message: String| {
            let _ = app.emit(
                "mood-step",
                StepEvent {
                    run: run.clone(),
                    index,
                    status: status.into(),
                    message,
                },
            );
        };
        // Fenêtres à ne pas réduire : celles du mood (et EssentialsApp).
        let mut keep: Vec<usize> = Vec::new();
        for (i, step) in steps.iter().enumerate() {
            emit(i, "run", String::new());
            let result: Result<String, String> = match step {
                Step::Launch {
                    path,
                    args,
                    process,
                    monitor,
                    placement,
                    wait,
                } => launch(path, args).and_then(|_| {
                    let proc_name = if process.is_empty() {
                        default_process(path)
                    } else {
                        process.clone()
                    };
                    let wait = if *wait == 0 { 30 } else { *wait };
                    if placement.is_empty() || placement == "none" {
                        // Sans placement, on retient quand même la fenêtre pour « réduire le reste ».
                        let _ = place_process(&app, &proc_name, None, "none", 1, &mut keep);
                        Ok("Lancé".into())
                    } else {
                        match place_process(&app, &proc_name, *monitor, placement, wait, &mut keep)
                        {
                            Ok(true) => Ok("Lancé et placé".into()),
                            Ok(false) => Ok("Lancé".into()),
                            Err(e) => Ok(format!("Lancé, mais pas placé : {e}")),
                        }
                    }
                }),
                Step::Url { url } => {
                    if url.starts_with("http://") || url.starts_with("https://") {
                        tauri_plugin_opener::open_url(url, None::<&str>)
                            .map(|_| "Ouvert".into())
                            .map_err(|e| e.to_string())
                    } else {
                        Err("Adresse invalide".into())
                    }
                }
                Step::Place {
                    process,
                    monitor,
                    placement,
                } => place_process(&app, process, *monitor, placement, 3, &mut keep)
                    .map(|_| "Placé".into()),
                Step::MinimizeOthers => {
                    #[cfg(windows)]
                    {
                        let mut n = 0;
                        for w in win::windows() {
                            if !keep.contains(&(w.hwnd as usize)) && !win::is_ours(w.hwnd) {
                                win::minimize(w.hwnd);
                                n += 1;
                            }
                        }
                        Ok(format!("{n} fenêtres réduites"))
                    }
                    #[cfg(not(windows))]
                    Err("Disponible uniquement sur Windows".into())
                }
                Step::Close { process } => {
                    #[cfg(windows)]
                    {
                        let target = process.to_lowercase();
                        let ws: Vec<_> = win::windows()
                            .into_iter()
                            .filter(|w| w.process.to_lowercase() == target)
                            .collect();
                        ws.iter().for_each(|w| win::close(w.hwnd));
                        Ok(if ws.is_empty() {
                            "Déjà fermé".into()
                        } else {
                            "Fermé".into()
                        })
                    }
                    #[cfg(not(windows))]
                    {
                        let _ = process;
                        Err("Disponible uniquement sur Windows".into())
                    }
                }
                Step::Wait { seconds } => {
                    std::thread::sleep(Duration::from_secs_f64(seconds.clamp(0.0, 120.0)));
                    Ok(String::new())
                }
                Step::Power { guid } => {
                    crate::optimize::power_set_sync(guid.clone()).map(|_| "Plan activé".into())
                }
                Step::Page { route } => {
                    let _ = app.emit("mood-page", route.clone());
                    Ok(String::new())
                }
                Step::Volume { process, level } => {
                    // L'app peut démarrer plus tard (Spotify, jeu…) : on attend en arrière-plan.
                    let (app2, run2, process, level) = (app.clone(), run.clone(), process.clone(), *level);
                    std::thread::spawn(move || {
                        let r = crate::audio::set_app_volume_waiting(&process, (level / 100.0).clamp(0.0, 1.0), 45);
                        let (status, message) = match r {
                            Ok(()) => ("ok", format!("Volume à {} %", level.round())),
                            Err(e) => ("err", e),
                        };
                        let _ = app2.emit("mood-step", StepEvent { run: run2, index: i, status: status.into(), message });
                    });
                    Ok("En attente du son de l'app…".into())
                }
                Step::Music { volume } => {
                    // En parallèle : le jeu ou les apps suivantes se lancent en même temps.
                    let (app2, run2, vol) = (app.clone(), run.clone(), *volume);
                    std::thread::spawn(move || {
                        if let Some(v) = vol {
                            let key = if cfg!(windows) { "spotify.exe" } else { "spotify" };
                            let v = (v / 100.0).clamp(0.0, 1.0);
                            std::thread::spawn(move || {
                                let _ = crate::audio::set_app_volume_waiting(key, v, 45);
                            });
                        }
                        if let Err(e) = crate::mediactl::resume_spotify() {
                            let _ = app2.emit("mood-step", StepEvent { run: run2, index: i, status: "err".into(), message: e });
                        }
                    });
                    Ok("Musique lancée".into())
                }
                Step::AudioOutput { name } => crate::audio::set_output_by_name(name).map(|_| "Sortie changée".into()),
                Step::Spotify { uri, volume } => {
                    let _ = app.emit("mood-spotify", serde_json::json!({ "uri": uri, "volume": volume }));
                    if let Some(v) = volume {
                        let (app2, run2, v) = (app.clone(), run.clone(), *v);
                        std::thread::spawn(move || {
                            let key = if cfg!(windows) { "spotify.exe" } else { "spotify" };
                            if let Err(e) = crate::audio::set_app_volume_waiting(key, (v / 100.0).clamp(0.0, 1.0), 45) {
                                let _ = app2.emit("mood-step", StepEvent { run: run2, index: i, status: "err".into(), message: e });
                            }
                        });
                    }
                    Ok("Lecture demandée à Spotify".into())
                }
            };
            match result {
                Ok(m) => emit(i, "ok", m),
                Err(e) => emit(i, "err", e),
            }
        }
        let _ = app.emit("mood-done", run.clone());
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod layout_tests {
    use super::*;

    #[test]
    fn custom_zone() {
        assert_eq!(custom_rect("custom:0,0,0.6,1"), Some((0.0, 0.0, 0.6, 1.0)));
        assert_eq!(custom_rect("custom:a,0,1,1"), None);
        assert_eq!(custom_rect("left"), None);
        let (x, y, w, h, max) = zone((100, 0, 1000, 800), "custom:0.6,0,0.4,1");
        assert_eq!((x, y, w, h, max), (700, 0, 400, 800, false));
        // Débordement ramené dans l'écran.
        assert_eq!(custom_rect("custom:0.8,0,0.5,1"), Some((0.8, 0.0, 0.19999999999999996, 1.0)));
    }
}
