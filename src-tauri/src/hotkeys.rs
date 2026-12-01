//! Raccourcis clavier globaux configurables, un par action :
//! « search » (recherche rapide au centre de l'écran), « clipboard »
//! (historique du presse-papiers), « screenshot » (capture de zone),
//! « clip » (enregistrer les dernières secondes), « record » (démarrer /
//! arrêter l'enregistrement d'écran) et « mood:<id> » (lancer un setup).

use std::collections::HashMap;
use std::str::FromStr;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

pub const ACTIONS: &[&str] = &["search", "clipboard", "screenshot", "clip", "record"];

/// Raccourcis par défaut, essayés dans l'ordre (le premier libre est gardé).
pub fn defaults(action: &str) -> &'static [&'static str] {
    match action {
        "search" => &["Alt+Space", "CommandOrControl+Shift+Space"],
        "clipboard" => &["CommandOrControl+Shift+V"],
        "screenshot" => &["PrintScreen", "CommandOrControl+Shift+S"],
        "clip" => &["Alt+F10", "CommandOrControl+Shift+F10"],
        "record" => &["Alt+F9", "CommandOrControl+Shift+F9"],
        _ => &[],
    }
}

#[derive(Default)]
pub struct HotkeyState(Mutex<HashMap<String, Shortcut>>);

/// Enregistre les raccourcis par défaut au lancement.
pub fn init(app: &AppHandle) {
    for action in ACTIONS {
        for accel in defaults(action) {
            if set(app, action, accel).is_ok() {
                break;
            }
        }
    }
}

pub fn set(app: &AppHandle, action: &str, accel: &str) -> Result<String, String> {
    if !ACTIONS.contains(&action) && !action.starts_with("mood:") {
        return Err(format!("Action inconnue : {action}"));
    }
    let new = Shortcut::from_str(accel).map_err(|e| format!("Raccourci invalide : {e}"))?;
    let state = app.state::<HotkeyState>();
    let mut map = state.0.lock().map_err(|e| e.to_string())?;
    if map.get(action) == Some(&new) {
        return Ok(new.into_string());
    }
    if map.iter().any(|(a, s)| a != action && *s == new) {
        return Err("Ce raccourci est déjà utilisé par une autre action d'EssentialsApp.".into());
    }
    let gs = app.global_shortcut();
    let old = map.get(action).copied();
    if let Some(o) = old {
        let _ = gs.unregister(o);
    }
    if let Err(e) = gs.register(new) {
        if let Some(o) = old {
            let _ = gs.register(o);
        }
        return Err(format!(
            "Impossible d'utiliser ce raccourci (déjà pris par une autre app ou par Windows ?) : {e}"
        ));
    }
    map.insert(action.to_string(), new);
    Ok(new.into_string())
}

/// Action associée au raccourci pressé, s'il y en a une.
pub fn action_for(app: &AppHandle, shortcut: &Shortcut) -> Option<String> {
    let state = app.state::<HotkeyState>();
    let map = state.0.lock().ok()?;
    map.iter()
        .find(|(_, s)| *s == shortcut)
        .map(|(a, _)| a.clone())
}

#[tauri::command]
pub async fn hotkey_set(app: AppHandle, action: String, accelerator: String) -> Result<String, String> {
    set(&app, &action, &accelerator)
}

#[tauri::command]
pub fn hotkey_get_all(state: State<'_, HotkeyState>) -> HashMap<String, String> {
    state
        .0
        .lock()
        .map(|m| {
            m.iter()
                .map(|(a, s)| (a.clone(), s.into_string()))
                .collect()
        })
        .unwrap_or_default()
}

/// Raccourcis par défaut de chaque action (pour le bouton « Par défaut »).
#[tauri::command]
pub async fn hotkey_defaults() -> HashMap<String, String> {
    ACTIONS.iter().map(|a| (a.to_string(), defaults(a).first().copied().unwrap_or("").to_string())).collect()
}

/// Retire le raccourci d'une action (ex. un mood supprimé).
#[tauri::command]
pub async fn hotkey_clear(app: AppHandle, action: String) {
    let state = app.state::<HotkeyState>();
    if let Ok(mut map) = state.0.lock() {
        if let Some(s) = map.remove(&action) {
            let _ = app.global_shortcut().unregister(s);
        }
    }
}
