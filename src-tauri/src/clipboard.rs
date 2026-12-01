//! Historique du presse-papiers (comme Windows + V).
//!
//! Un fil d'exécution surveille le presse-papiers et garde les derniers textes
//! copiés, enregistrés dans le dossier de données de l'app. Le raccourci
//! Ctrl+Maj+V ouvre une petite fenêtre près de la souris pour recopier une entrée.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

const MAX_ENTRIES: usize = 200;
const MAX_TEXT_LEN: usize = 100_000;
const POPUP: &str = "clipboard-popup";

#[derive(Clone, Serialize, Deserialize)]
pub struct ClipEntry {
    id: u64,
    text: String,
    /// Millisecondes depuis l'époque Unix.
    at: u64,
    pinned: bool,
}

#[derive(Default)]
struct Inner {
    entries: Vec<ClipEntry>,
    /// Dernier texte vu, pour ne pas ré-ajouter ce que l'app vient de copier.
    last_seen: String,
}

#[derive(Clone, Default)]
pub struct ClipState {
    inner: Arc<Mutex<Inner>>,
    paused: Arc<AtomicBool>,
    file: Arc<Mutex<Option<PathBuf>>>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

impl ClipState {
    fn save(&self, entries: &[ClipEntry]) {
        if let Some(path) = self.file.lock().ok().and_then(|f| f.clone()) {
            if let Ok(json) = serde_json::to_string(entries) {
                let _ = fs::write(path, json);
            }
        }
    }

    fn push(&self, text: String) -> bool {
        let Ok(mut inner) = self.inner.lock() else {
            return false;
        };
        if text == inner.last_seen {
            return false;
        }
        inner.last_seen = text.clone();
        if text.trim().is_empty() || text.len() > MAX_TEXT_LEN {
            return false;
        }
        // Un texte déjà présent remonte en tête (en gardant son épingle).
        let pinned = inner
            .entries
            .iter()
            .find(|e| e.text == text)
            .is_some_and(|e| e.pinned);
        inner.entries.retain(|e| e.text != text);
        inner.entries.insert(
            0,
            ClipEntry {
                id: now_ms(),
                text,
                at: now_ms(),
                pinned,
            },
        );
        // On supprime les plus anciennes non épinglées au-delà de la limite.
        while inner.entries.len() > MAX_ENTRIES {
            match inner.entries.iter().rposition(|e| !e.pinned) {
                Some(i) => {
                    inner.entries.remove(i);
                }
                None => break,
            }
        }
        self.save(&inner.entries);
        true
    }
}

/// Démarre la surveillance (appelé au lancement de l'app).
pub fn start(app: &AppHandle) {
    let state = app.state::<ClipState>().inner().clone();
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = fs::create_dir_all(&dir);
        let path = dir.join("clipboard.json");
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(entries) = serde_json::from_str::<Vec<ClipEntry>>(&raw) {
                if let Ok(mut inner) = state.inner.lock() {
                    inner.last_seen = entries.first().map(|e| e.text.clone()).unwrap_or_default();
                    inner.entries = entries;
                }
            }
        }
        if let Ok(mut f) = state.file.lock() {
            *f = Some(path);
        }
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        let mut clipboard = None;
        loop {
            std::thread::sleep(Duration::from_millis(600));
            if state.paused.load(Ordering::Relaxed) {
                continue;
            }
            if clipboard.is_none() {
                clipboard = arboard::Clipboard::new().ok();
            }
            let Some(cb) = clipboard.as_mut() else {
                continue;
            };
            if let Ok(text) = cb.get_text() {
                if state.push(text) {
                    let _ = handle.emit("clipboard-changed", ());
                }
            }
        }
    });
}

#[tauri::command]
pub fn clipboard_history(state: State<'_, ClipState>) -> Vec<ClipEntry> {
    state
        .inner
        .lock()
        .map(|i| i.entries.clone())
        .unwrap_or_default()
}

#[tauri::command]
pub fn clipboard_copy(app: AppHandle, state: State<'_, ClipState>, id: u64) -> Result<(), String> {
    let text = state
        .inner
        .lock()
        .map_err(|e| e.to_string())?
        .entries
        .iter()
        .find(|e| e.id == id)
        .map(|e| e.text.clone())
        .ok_or("Entrée introuvable")?;
    arboard::Clipboard::new()
        .and_then(|mut c| c.set_text(text.clone()))
        .map_err(|e| e.to_string())?;
    // Remonte l'entrée en tête de liste.
    if let Ok(mut inner) = state.inner.lock() {
        inner.last_seen.clear();
    }
    state.push(text);
    let _ = app.emit("clipboard-changed", ());
    Ok(())
}

#[tauri::command]
pub fn clipboard_pin(app: AppHandle, state: State<'_, ClipState>, id: u64, pinned: bool) {
    if let Ok(mut inner) = state.inner.lock() {
        if let Some(e) = inner.entries.iter_mut().find(|e| e.id == id) {
            e.pinned = pinned;
        }
        state.save(&inner.entries);
    }
    let _ = app.emit("clipboard-changed", ());
}

#[tauri::command]
pub fn clipboard_delete(app: AppHandle, state: State<'_, ClipState>, id: u64) {
    if let Ok(mut inner) = state.inner.lock() {
        inner.entries.retain(|e| e.id != id);
        state.save(&inner.entries);
    }
    let _ = app.emit("clipboard-changed", ());
}

/// Efface tout sauf les entrées épinglées.
#[tauri::command]
pub fn clipboard_clear(app: AppHandle, state: State<'_, ClipState>) {
    if let Ok(mut inner) = state.inner.lock() {
        inner.entries.retain(|e| e.pinned);
        state.save(&inner.entries);
    }
    let _ = app.emit("clipboard-changed", ());
}

#[tauri::command]
pub fn clipboard_set_paused(state: State<'_, ClipState>, paused: bool) {
    state.paused.store(paused, Ordering::Relaxed);
}

#[tauri::command]
pub fn clipboard_is_paused(state: State<'_, ClipState>) -> bool {
    state.paused.load(Ordering::Relaxed)
}

/// Ouvre (ou referme) la petite fenêtre d'historique près de la souris.
pub fn toggle_popup(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(POPUP) {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
            return;
        }
        let _ = w.close();
    }
    let (w, h) = (380.0, 460.0);
    let mut builder =
        WebviewWindowBuilder::new(app, POPUP, WebviewUrl::App("clipboard.html".into()))
            .title("Presse-papiers")
            .inner_size(w, h)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(true);
    if let Ok(pos) = app.cursor_position() {
        let scale = app
            .primary_monitor()
            .ok()
            .flatten()
            .map(|m| m.scale_factor())
            .unwrap_or(1.0);
        builder = builder.position(pos.x / scale - w / 2.0, pos.y / scale - 20.0);
    } else {
        builder = builder.center();
    }
    if let Ok(win) = builder.build() {
        let _ = win.set_focus();
    }
}

#[tauri::command]
pub async fn clipboard_popup_hide(app: AppHandle) {
    if let Some(w) = app.get_webview_window(POPUP) {
        let _ = w.close();
    }
}
