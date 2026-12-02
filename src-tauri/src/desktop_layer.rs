//! Accueil sur le Bureau Windows : une fenêtre transparente, sans bordure,
//! qui couvre l'écran principal (hors barre des tâches) et reste sous toutes
//! les autres fenêtres, comme si l'app faisait partie du fond d'écran.
//!
//! Les zones vides laissent passer les clics vers le Bureau (icônes, clic
//! droit…) : l'interface signale en continu si la souris est sur un module.

use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "desktop-layer";

#[tauri::command]
pub async fn desktop_layer_show(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        w.show().map_err(|e| e.to_string())?;
        return w.set_always_on_bottom(true).map_err(|e| e.to_string());
    }
    let monitor = app.primary_monitor().map_err(|e| e.to_string())?.ok_or("Aucun écran détecté")?;
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let pos = area.position.to_logical::<f64>(scale);
    let size = area.size.to_logical::<f64>(scale);
    let w = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("layer.html".into()))
        .title("EssentialsApp — Bureau")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .skip_taskbar(true)
        .resizable(false)
        .always_on_bottom(true)
        .focused(false)
        .position(pos.x, pos.y)
        .inner_size(size.width, size.height)
        .build()
        .map_err(|e| e.to_string())?;
    // Tant que la souris n'est pas sur un module, les clics vont au Bureau.
    w.set_ignore_cursor_events(true).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn desktop_layer_hide(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        w.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn desktop_layer_visible(app: AppHandle) -> bool {
    is_on(&app)
}

#[derive(Serialize)]
pub struct Cursor {
    x: f64,
    y: f64,
}

/// Position de la souris dans la fenêtre du Bureau (pixels CSS), même quand
/// la fenêtre laisse passer les clics et ne reçoit donc pas les mouvements.
#[tauri::command]
pub async fn desktop_layer_cursor(app: AppHandle) -> Option<Cursor> {
    let w = app.get_webview_window(LABEL)?;
    let c = app.cursor_position().ok()?;
    let o = w.inner_position().ok()?;
    let s = w.scale_factor().ok()?;
    Some(Cursor { x: (c.x - o.x as f64) / s, y: (c.y - o.y as f64) / s })
}

/// La souris est-elle sur un module (clics pour l'app) ou sur du vide (clics pour le Bureau) ?
#[tauri::command]
pub async fn desktop_layer_passthrough(app: AppHandle, through: bool) -> Result<(), String> {
    match app.get_webview_window(LABEL) {
        Some(w) => w.set_ignore_cursor_events(through).map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

/// Met la couche au premier plan le temps d'écrire (Échap ou clic ailleurs : retour au fond).
#[tauri::command]
pub async fn desktop_layer_front(app: AppHandle, front: bool) -> Result<(), String> {
    let Some(w) = app.get_webview_window(LABEL) else { return Ok(()) };
    w.set_always_on_bottom(!front).map_err(|e| e.to_string())?;
    if front {
        w.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Couche cachée le temps d'un jeu en plein écran (remise à la fin).
static GAME_HIDDEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Mode jeu : cache la couche du Bureau pendant le jeu, la remet après.
pub fn set_game_hidden(app: &AppHandle, hide: bool) {
    use std::sync::atomic::Ordering;
    let Some(w) = app.get_webview_window(LABEL) else {
        GAME_HIDDEN.store(false, Ordering::Relaxed);
        return;
    };
    if hide {
        if w.is_visible().unwrap_or(false) && w.hide().is_ok() {
            GAME_HIDDEN.store(true, Ordering::Relaxed);
        }
    } else if GAME_HIDDEN.swap(false, Ordering::Relaxed) {
        let _ = w.show();
        let _ = w.set_always_on_bottom(true);
    }
}

/// La couche du Bureau est-elle en place (même cachée le temps d'un jeu) ?
pub fn is_on(app: &AppHandle) -> bool {
    app.get_webview_window(LABEL).is_some_and(|w| {
        w.is_visible().unwrap_or(false) || GAME_HIDDEN.load(std::sync::atomic::Ordering::Relaxed)
    })
}
