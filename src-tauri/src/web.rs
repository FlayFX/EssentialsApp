//! Navigateur multi-vues : de vraies pages web (webviews natives) placées
//! par-dessus les cases de la grille de l'interface.
//!
//! L'interface envoie la position et la taille de chaque case (en pixels
//! logiques, relatives à la fenêtre) ; chaque vue est une webview enfant de
//! la fenêtre principale, sans accès aux commandes de l'app.

use tauri::webview::WebviewBuilder;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl};

/// Titre actuel de chaque vue (« (3) WhatsApp »…), pour les pastilles de
/// messages non lus. Rempli par la webview elle-même quand le titre change.
fn titles() -> &'static Mutex<HashMap<String, String>> {
    static TITLES: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    TITLES.get_or_init(Default::default)
}

/// Sous Linux, Tauri empile les webviews enfants dans une boîte verticale au
/// lieu de les positionner. On place donc l'interface dans un `gtk::Overlay`
/// et les pages web dans un `gtk::Fixed` posé par-dessus, où l'on peut les
/// placer au pixel près. (Windows et macOS positionnent nativement.)
#[cfg(target_os = "linux")]
pub mod linux {
    use gtk::prelude::*;
    use std::cell::RefCell;

    thread_local! {
        static FIXED: RefCell<Option<gtk::Fixed>> = const { RefCell::new(None) };
    }

    /// À appeler une fois, avec la webview de l'interface.
    pub fn setup(main: &tauri::Webview) {
        let _ = main.with_webview(|pv| {
            let wv = pv.inner();
            let Some(parent) = wv.parent().and_then(|p| p.downcast::<gtk::Box>().ok()) else {
                return;
            };
            parent.remove(&wv);
            let overlay = gtk::Overlay::new();
            overlay.add(&wv);
            let fixed = gtk::Fixed::new();
            overlay.add_overlay(&fixed);
            overlay.set_overlay_pass_through(&fixed, true);
            parent.pack_start(&overlay, true, true, 0);
            overlay.show_all();
            FIXED.with(|f| *f.borrow_mut() = Some(fixed));
        });
    }

    /// Place une page web à (x, y) avec la taille donnée (pixels logiques).
    pub fn place(wv: &tauri::Webview, x: f64, y: f64, w: f64, h: f64) {
        let _ = wv.with_webview(move |pv| {
            let widget = pv.inner();
            FIXED.with(|f| {
                let Some(fixed) = f.borrow().clone() else {
                    return;
                };
                let in_fixed = widget
                    .parent()
                    .is_some_and(|p| p == *fixed.upcast_ref::<gtk::Widget>());
                if in_fixed {
                    fixed.move_(&widget, x as i32, y as i32);
                } else {
                    if let Some(p) = widget
                        .parent()
                        .and_then(|p| p.downcast::<gtk::Container>().ok())
                    {
                        p.remove(&widget);
                    }
                    fixed.put(&widget, x as i32, y as i32);
                }
                widget.set_size_request(w.max(1.0) as i32, h.max(1.0) as i32);
                widget.show();
            });
        });
    }
}

/// Identifiant de navigateur mobile : les sites s'affichent en version
/// téléphone, idéale pour les petits widgets (TikTok, Instagram…).
const MOBILE_UA: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

fn label(id: &str) -> String {
    let clean: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .take(40)
        .collect();
    format!("web-{clean}")
}

fn parse_url(url: &str) -> Result<Url, String> {
    let url = url.trim();
    let full = if url.contains("://") {
        url.to_string()
    } else if url.contains('.') && !url.contains(' ') {
        format!("https://{url}")
    } else {
        format!("https://duckduckgo.com/?q={}", url.replace(' ', "+"))
    };
    let parsed = Url::parse(&full).map_err(|e| format!("Adresse invalide : {e}"))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        s => Err(format!("Protocole non autorisé : {s}")),
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn web_open(
    app: AppHandle,
    id: String,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    mobile: Option<bool>,
) -> Result<String, String> {
    let url = parse_url(&url)?;
    let lbl = label(&id);
    if let Some(wv) = app.get_webview(&lbl) {
        wv.navigate(url.clone()).map_err(|e| e.to_string())?;
        return Ok(url.to_string());
    }
    let window = app
        .get_window("main")
        .ok_or("Fenêtre principale introuvable")?;
    let title_key = lbl.clone();
    let mut builder = WebviewBuilder::new(&lbl, WebviewUrl::External(url.clone()))
        .on_document_title_changed(move |_, title| {
            if let Ok(mut t) = titles().lock() {
                t.insert(title_key.clone(), title);
            }
        });
    if mobile.unwrap_or(false) {
        builder = builder.user_agent(MOBILE_UA);
    }
    window
        .add_child(
            builder,
            LogicalPosition::new(x, y),
            LogicalSize::new(width.max(1.0), height.max(1.0)),
        )
        .map_err(|e| e.to_string())?;
    #[cfg(target_os = "linux")]
    if let Some(wv) = app.get_webview(&lbl) {
        linux::place(&wv, x, y, width, height);
    }
    Ok(url.to_string())
}

#[tauri::command]
pub async fn web_bounds(
    app: AppHandle,
    id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let Some(wv) = app.get_webview(&label(&id)) else {
        return Ok(());
    };
    #[cfg(target_os = "linux")]
    {
        linux::place(&wv, x, y, width, height);
        return Ok(());
    }
    #[allow(unreachable_code)]
    wv.set_position(LogicalPosition::new(x, y))
        .map_err(|e| e.to_string())?;
    wv.set_size(LogicalSize::new(width.max(1.0), height.max(1.0)))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn web_reload(app: AppHandle, ids: Vec<String>) -> Result<(), String> {
    for id in ids {
        if let Some(wv) = app.get_webview(&label(&id)) {
            wv.reload().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn web_zoom(app: AppHandle, id: String, zoom: f64) -> Result<(), String> {
    match app.get_webview(&label(&id)) {
        Some(wv) => wv
            .set_zoom(zoom.clamp(0.25, 3.0))
            .map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

/// Affiche ou masque des vues (masquées quand on quitte la page ou qu'une
/// fenêtre modale doit passer au-dessus).
#[tauri::command]
pub async fn web_visible(app: AppHandle, ids: Vec<String>, visible: bool) -> Result<(), String> {
    for id in ids {
        if let Some(wv) = app.get_webview(&label(&id)) {
            if visible {
                wv.show().map_err(|e| e.to_string())?;
            } else {
                wv.hide().map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn web_close(app: AppHandle, ids: Vec<String>) -> Result<(), String> {
    for id in ids {
        let lbl = label(&id);
        if let Ok(mut t) = titles().lock() {
            t.remove(&lbl);
        }
        if let Some(wv) = app.get_webview(&lbl) {
            wv.close().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Adresse actuellement affichée par une vue.
#[tauri::command]
pub async fn web_url(app: AppHandle, id: String) -> Option<String> {
    app.get_webview(&label(&id))
        .and_then(|wv| wv.url().ok())
        .map(|u| u.to_string())
}

/// Page précédente.
#[tauri::command]
pub async fn web_back(app: AppHandle, id: String) -> Result<(), String> {
    match app.get_webview(&label(&id)) {
        Some(wv) => wv.eval("history.back()").map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

/// Es-tu connecté à ce site ? Une page invisible ouvre l'adresse (avec les
/// cookies de l'app) et on regarde où elle atterrit après quelques secondes :
/// une page de connexion veut dire « pas connecté ». Renvoie l'adresse finale.
#[tauri::command]
pub async fn web_probe(app: AppHandle, id: String, url: String) -> Result<String, String> {
    let url = parse_url(&url)?;
    let lbl = label(&format!("probe-{id}"));
    let window = app.get_window("main").ok_or("Fenêtre principale introuvable")?;
    if let Some(old) = app.get_webview(&lbl) {
        let _ = old.close();
    }
    window
        .add_child(
            WebviewBuilder::new(&lbl, WebviewUrl::External(url)),
            LogicalPosition::new(-3000.0, -3000.0),
            LogicalSize::new(400.0, 300.0),
        )
        .map_err(|e| e.to_string())?;
    // Les redirections vers la page de connexion arrivent en général en 1 à 4 s.
    let mut last = String::new();
    for _ in 0..12 {
        tokio_sleep(700).await;
        if let Some(wv) = app.get_webview(&lbl) {
            last = wv.url().map(|u| u.to_string()).unwrap_or_default();
        }
    }
    if let Some(wv) = app.get_webview(&lbl) {
        let _ = wv.close();
    }
    Ok(last)
}

async fn tokio_sleep(ms: u64) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(std::time::Duration::from_millis(ms))).await;
}

/// Page suivante.
#[tauri::command]
pub async fn web_forward(app: AppHandle, id: String) -> Result<(), String> {
    match app.get_webview(&label(&id)) {
        Some(wv) => wv.eval("history.forward()").map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

/// Titre de la page affichée par une vue (None si inconnu).
#[tauri::command]
pub async fn web_title(id: String) -> Option<String> {
    titles().lock().ok()?.get(&label(&id)).cloned()
}
