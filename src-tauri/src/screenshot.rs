//! Captures d'écran : écran entier ou fenêtre, enregistrées dans
//! Images/Screenshots/EssentialsApp, copiables dans le presse-papiers.
//! Raccourci global : Ctrl+Maj+S.

use base64::Engine;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
use xcap::image::codecs::png::{CompressionType, FilterType, PngEncoder};
use xcap::image::{ExtendedColorType, ImageEncoder, RgbaImage};
use xcap::{Monitor, Window};

const OVERLAY: &str = "capture-overlay";

/// Capture en attente (affichée par la fenêtre de sélection) et raccourci actif.
#[derive(Default)]
pub struct CaptureState {
    pending: Mutex<Option<String>>,
    hotkey: Mutex<Option<Shortcut>>,
}

#[derive(Serialize, Clone)]
pub struct Shot {
    path: String,
    width: u32,
    height: u32,
}

#[derive(Serialize)]
pub struct WindowInfo {
    id: u32,
    title: String,
    app: String,
}

fn shots_dir() -> Result<PathBuf, String> {
    let base = dirs::picture_dir()
        .or_else(dirs::home_dir)
        .ok_or("Dossier Images introuvable")?;
    let dir = base.join("Screenshots").join("EssentialsApp");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Vérifie qu'un chemin est bien dans le dossier des captures.
fn inside(path: &str) -> Result<PathBuf, String> {
    let dir = shots_dir()?.canonicalize().map_err(|e| e.to_string())?;
    let p = Path::new(path).canonicalize().map_err(|e| e.to_string())?;
    if p.starts_with(&dir) {
        Ok(p)
    } else {
        Err("Fichier hors du dossier des captures".into())
    }
}

fn new_path(suffix: &str) -> Result<PathBuf, String> {
    let now = chrono_like();
    Ok(shots_dir()?.join(format!("Capture {now}{suffix}.png")))
}

/// Date « AAAA-MM-JJ HH.MM.SS » sans dépendance supplémentaire.
fn chrono_like() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    // Nom en heure UTC : l'interface affiche les dates en heure locale.
    let t = secs;
    let days = t.div_euclid(86400);
    let rem = t.rem_euclid(86400);
    let (y, m, d) = civil_from_days(days);
    format!(
        "{y:04}-{m:02}-{d:02} {:02}.{:02}.{:02}",
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

/// Conversion jours depuis 1970 -> (année, mois, jour) (algorithme de H. Hinnant).
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

fn capture(app: &AppHandle, window_id: Option<u32>) -> Result<Shot, String> {
    let img = match window_id {
        Some(id) => Window::all()
            .map_err(|e| e.to_string())?
            .into_iter()
            .find(|w| w.id().ok() == Some(id))
            .ok_or("Fenêtre introuvable")?
            .capture_image()
            .map_err(|e| e.to_string())?,
        None => {
            // L'écran où se trouve la souris, sinon l'écran principal.
            let monitor = app
                .cursor_position()
                .ok()
                .and_then(|p| Monitor::from_point(p.x as i32, p.y as i32).ok())
                .or_else(|| {
                    Monitor::all()
                        .ok()?
                        .into_iter()
                        .find(|m| m.is_primary().unwrap_or(false))
                })
                .ok_or("Aucun écran détecté")?;
            monitor.capture_image().map_err(|e| e.to_string())?
        }
    };
    let path = new_path("")?;
    img.save(&path).map_err(|e| e.to_string())?;
    Ok(Shot {
        path: path.to_string_lossy().into_owned(),
        width: img.width(),
        height: img.height(),
    })
}

#[tauri::command]
pub fn screenshot_dir() -> Result<String, String> {
    Ok(shots_dir()?.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn screenshot_windows() -> Vec<WindowInfo> {
    Window::all()
        .unwrap_or_default()
        .into_iter()
        .filter(|w| !w.is_minimized().unwrap_or(true))
        .filter_map(|w| {
            let title = w.title().ok()?;
            if title.trim().is_empty() || title.starts_with("EssentialsApp") {
                return None;
            }
            Some(WindowInfo {
                id: w.id().ok()?,
                title,
                app: w.app_name().unwrap_or_default(),
            })
        })
        .collect()
}

/// Capture l'écran (ou une fenêtre) en masquant l'app le temps de la prise.
#[tauri::command]
pub async fn screenshot_capture(
    app: AppHandle,
    window_id: Option<u32>,
    delay_ms: Option<u64>,
) -> Result<Shot, String> {
    let main = app.get_window("main");
    if let Some(w) = &main {
        let _ = w.minimize();
    }
    let delay = delay_ms.unwrap_or(0).min(10_000) + 400;
    let handle = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(Duration::from_millis(delay));
        capture(&handle, window_id)
    })
    .await
    .map_err(|e| e.to_string())?;
    if let Some(w) = &main {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    result
}

// ---------- Capture de zone (façon Lightshot / Greenshot) ----------

fn monitor_under_cursor(app: &AppHandle) -> Result<Monitor, String> {
    app.cursor_position()
        .ok()
        .and_then(|p| Monitor::from_point(p.x as i32, p.y as i32).ok())
        .or_else(|| {
            Monitor::all()
                .ok()?
                .into_iter()
                .find(|m| m.is_primary().unwrap_or(false))
        })
        .ok_or_else(|| "Aucun écran détecté".into())
}

fn png_data_url(img: &RgbaImage) -> Result<String, String> {
    let mut buf = Vec::new();
    PngEncoder::new_with_quality(&mut buf, CompressionType::Fast, FilterType::Sub)
        .write_image(
            img.as_raw(),
            img.width(),
            img.height(),
            ExtendedColorType::Rgba8,
        )
        .map_err(|e| e.to_string())?;
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(buf)
    ))
}

/// Fige l'écran sous la souris et ouvre la fenêtre de sélection par-dessus.
pub fn start_region(app: &AppHandle) -> Result<(), String> {
    let monitor = monitor_under_cursor(app)?;
    let img = monitor.capture_image().map_err(|e| e.to_string())?;
    let data = png_data_url(&img)?;
    *app.state::<CaptureState>()
        .pending
        .lock()
        .map_err(|e| e.to_string())? = Some(data);

    if let Some(w) = app.get_webview_window(OVERLAY) {
        let _ = w.close();
    }
    let scale = monitor.scale_factor().unwrap_or(1.0) as f64;
    let (x, y) = (
        monitor.x().unwrap_or(0) as f64,
        monitor.y().unwrap_or(0) as f64,
    );
    let (w, h) = (
        monitor.width().unwrap_or(1920) as f64,
        monitor.height().unwrap_or(1080) as f64,
    );
    let win = WebviewWindowBuilder::new(app, OVERLAY, WebviewUrl::App("capture.html".into()))
        .title("EssentialsApp Capture")
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .position(x / scale, y / scale)
        .inner_size(w / scale, h / scale)
        .focused(true)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = win.set_focus();
    Ok(())
}

/// Lancé par le raccourci : capture immédiate de ce qui est à l'écran.
pub fn hotkey_capture(app: &AppHandle) {
    let handle = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = start_region(&handle) {
            let _ = handle.emit("screenshot-error", e);
        }
    });
}

/// Depuis l'app : on la réduit d'abord pour qu'elle ne soit pas sur la capture.
#[tauri::command]
pub async fn screenshot_region(app: AppHandle, delay_ms: Option<u64>) -> Result<(), String> {
    if let Some(w) = app.get_window("main") {
        let _ = w.minimize();
    }
    let delay = delay_ms.unwrap_or(0).min(10_000) + 400;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(Duration::from_millis(delay));
        start_region(&handle)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn capture_pending_image(state: State<'_, CaptureState>) -> Option<String> {
    state.pending.lock().ok().and_then(|mut p| p.take())
}

/// Ferme la fenêtre de sélection et ramène l'app si demandé.
#[tauri::command]
pub fn capture_overlay_close(app: AppHandle, show_app: bool) {
    if let Some(w) = app.get_webview_window(OVERLAY) {
        let _ = w.close();
    }
    if show_app {
        if let Some(w) = app.get_window("main") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
    }
    let _ = app.emit("screenshots-changed", ());
}

fn decode_data_url(data_url: &str) -> Result<Vec<u8>, String> {
    let b64 = data_url
        .strip_prefix("data:image/png;base64,")
        .ok_or("Format d'image inattendu")?;
    base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| e.to_string())
}

/// Enregistre une image (data URL PNG) dans le dossier des captures.
#[tauri::command]
pub fn screenshot_save_data(app: AppHandle, data_url: String) -> Result<String, String> {
    let path = new_path("")?;
    fs::write(&path, decode_data_url(&data_url)?).map_err(|e| e.to_string())?;
    let _ = app.emit("screenshots-changed", ());
    Ok(path.to_string_lossy().into_owned())
}

/// Copie une image (data URL PNG) dans le presse-papiers sans l'enregistrer.
#[tauri::command]
pub fn screenshot_copy_data(data_url: String) -> Result<(), String> {
    let img = xcap::image::load_from_memory(&decode_data_url(&data_url)?)
        .map_err(|e| e.to_string())?
        .to_rgba8();
    let (w, h) = img.dimensions();
    arboard::Clipboard::new()
        .and_then(|mut c| {
            c.set_image(arboard::ImageData {
                width: w as usize,
                height: h as usize,
                bytes: std::borrow::Cow::Owned(img.into_raw()),
            })
        })
        .map_err(|e| e.to_string())
}

/// Envoie l'image sur Litterbox (hébergement temporaire anonyme de catbox.moe)
/// et renvoie le lien. Durées : 1h, 12h, 24h, 72h.
#[tauri::command]
pub async fn screenshot_upload(data_url: String, expiry: String) -> Result<String, String> {
    let time = match expiry.as_str() {
        "1h" | "12h" | "24h" | "72h" => expiry,
        _ => "24h".to_string(),
    };
    let bytes = decode_data_url(&data_url)?;
    tauri::async_runtime::spawn_blocking(move || {
        let part = reqwest::blocking::multipart::Part::bytes(bytes)
            .file_name("capture.png")
            .mime_str("image/png")
            .map_err(|e| e.to_string())?;
        let form = reqwest::blocking::multipart::Form::new()
            .text("reqtype", "fileupload")
            .text("time", time)
            .part("fileToUpload", part);
        let res = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(60))
            .build()
            .map_err(|e| e.to_string())?
            .post("https://litterbox.catbox.moe/resources/internals/api.php")
            .multipart(form)
            .send()
            .map_err(|e| format!("Envoi impossible : {e}"))?;
        let status = res.status();
        let text = res.text().map_err(|e| e.to_string())?.trim().to_string();
        if status.is_success() && text.starts_with("https://") {
            Ok(text)
        } else {
            Err(format!(
                "Le service a refusé l'envoi ({status}) : {}",
                text.chars().take(200).collect::<String>()
            ))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------- Raccourci de capture configurable ----------

/// Enregistre le raccourci de capture par défaut (Impr. écran, sinon Ctrl+Maj+S).
pub fn init_hotkey(app: &AppHandle) {
    for accel in ["PrintScreen", "CommandOrControl+Shift+S"] {
        if set_hotkey(app, accel).is_ok() {
            break;
        }
    }
}

fn set_hotkey(app: &AppHandle, accel: &str) -> Result<String, String> {
    let new = Shortcut::from_str(accel).map_err(|e| format!("Raccourci invalide : {e}"))?;
    let state = app.state::<CaptureState>();
    let mut current = state.hotkey.lock().map_err(|e| e.to_string())?;
    if current.as_ref() == Some(&new) {
        return Ok(new.into_string());
    }
    let gs = app.global_shortcut();
    if let Some(old) = current.as_ref() {
        let _ = gs.unregister(*old);
    }
    if let Err(e) = gs.register(new) {
        if let Some(old) = current.as_ref() {
            let _ = gs.register(*old);
        }
        return Err(format!(
            "Impossible d'utiliser ce raccourci (déjà pris par une autre app ou par Windows ?) : {e}"
        ));
    }
    *current = Some(new);
    Ok(new.into_string())
}

pub fn is_capture_hotkey(app: &AppHandle, shortcut: &Shortcut) -> bool {
    app.state::<CaptureState>()
        .hotkey
        .lock()
        .map(|h| h.as_ref() == Some(shortcut))
        .unwrap_or(false)
}

#[tauri::command]
pub fn screenshot_set_hotkey(app: AppHandle, accelerator: String) -> Result<String, String> {
    set_hotkey(&app, &accelerator)
}

#[tauri::command]
pub fn screenshot_get_hotkey(state: State<'_, CaptureState>) -> Option<String> {
    state.hotkey.lock().ok()?.as_ref().map(|s| s.into_string())
}

/// Enregistre une image retouchée (data URL PNG) comme nouvelle capture.
#[tauri::command]
pub fn screenshot_save_edit(data_url: String) -> Result<String, String> {
    let b64 = data_url
        .strip_prefix("data:image/png;base64,")
        .ok_or("Format d'image inattendu")?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| e.to_string())?;
    let path = new_path(" (modifiée)")?;
    fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// Copie une capture dans le presse-papiers (pour la coller dans Discord, un mail…).
#[tauri::command]
pub fn screenshot_copy(path: String) -> Result<(), String> {
    let p = inside(&path)?;
    let img = xcap::image::open(p).map_err(|e| e.to_string())?.to_rgba8();
    let (w, h) = img.dimensions();
    arboard::Clipboard::new()
        .and_then(|mut c| {
            c.set_image(arboard::ImageData {
                width: w as usize,
                height: h as usize,
                bytes: std::borrow::Cow::Owned(img.into_raw()),
            })
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn screenshot_delete(path: String) -> Result<(), String> {
    fs::remove_file(inside(&path)?).map_err(|e| e.to_string())
}

/// Lit une capture sous forme de data URL (pour l'éditeur).
#[tauri::command]
pub fn screenshot_read(path: String) -> Result<String, String> {
    let bytes = fs::read(inside(&path)?).map_err(|e| e.to_string())?;
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}
