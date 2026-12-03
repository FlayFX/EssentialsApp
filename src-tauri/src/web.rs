//! Navigateur multi-vues : de vraies pages web (webviews natives) placées
//! par-dessus les cases de la grille de l'interface.
//!
//! L'interface envoie la position et la taille de chaque case (en pixels
//! logiques, relatives à la fenêtre) ; chaque vue est une webview enfant de
//! la fenêtre principale, sans accès aux commandes de l'app.

use tauri::webview::{NewWindowResponse, WebviewBuilder};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl};

/// Titre actuel de chaque vue (« (3) WhatsApp »…), pour les pastilles de
/// messages non lus. Rempli par la webview elle-même quand le titre change.
fn titles() -> &'static Mutex<HashMap<String, String>> {
    static TITLES: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    TITLES.get_or_init(Default::default)
}

/// Que faire quand une page veut ouvrir une nouvelle fenêtre (lien
/// target=_blank, window.open) : « same » (dans la même vue, par défaut),
/// « browser » (navigateur du PC) ou « emit » (l'interface décide, via
/// l'événement `web-new-window`). Sans ça, WebView2 ouvre une fenêtre nue
/// hors de l'app.
fn popups() -> &'static Mutex<HashMap<String, String>> {
    static POPUPS: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    POPUPS.get_or_init(Default::default)
}

#[derive(Clone, serde::Serialize)]
struct NewWindow {
    id: String,
    url: String,
}

/// Choisit où s'ouvrent les nouvelles fenêtres d'une vue.
#[tauri::command]
pub async fn web_popups(id: String, mode: String) -> Result<(), String> {
    let mode = match mode.as_str() {
        "same" | "browser" | "emit" => mode,
        _ => return Err("Mode inconnu".into()),
    };
    if let Ok(mut p) = popups().lock() {
        p.insert(label(&id), mode);
    }
    Ok(())
}

/// Mise en veille des pages cachées : chaque page web (WebView2 = Chromium
/// sous Windows) coûte beaucoup de mémoire. Une page cachée depuis plus de
/// `SLEEP_MINUTES` est fermée pour de bon après avoir noté son adresse ; elle
/// est recréée à la même adresse, au même endroit, quand on la réaffiche.
/// Tout se passe ici : l'interface (webpane.ts, Multi-vues…) n'y voit rien.
struct View {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    mobile: bool,
    zoom: Option<f64>,
    /// L'interface veut la voir (web_visible true) ?
    wanted: bool,
    /// Cachée depuis…
    hidden_since: Option<Instant>,
    /// En veille : la webview est fermée, voici l'adresse à rouvrir.
    asleep: Option<String>,
    /// Fenêtre principale à laquelle la page appartient (voir `MAIN_GEN`).
    generation: u32,
}

/// Change à chaque fermeture de la fenêtre principale (l'app peut rester
/// ouverte avec l'Accueil sur le Bureau, puis rouvrir la fenêtre). Les pages
/// d'une fenêtre fermée meurent avec elle : leur état est oublié et rien
/// n'est recréé dans une fenêtre en train de se fermer.
static MAIN_GEN: AtomicU32 = AtomicU32::new(0);

/// Appelé (fil principal, sans verrou) quand la fenêtre principale se ferme.
pub fn main_window_closing() {
    MAIN_GEN.fetch_add(1, Ordering::SeqCst);
}

/// Minutes avant la mise en veille d'une page cachée (0 = jamais).
static SLEEP_MINUTES: AtomicU32 = AtomicU32::new(10);
/// Mode jeu : toutes les pages restent cachées jusqu'à la fin du jeu.
static GAME: AtomicBool = AtomicBool::new(false);

/// État des pages, par label. Le verrou est gardé pendant les opérations sur
/// les webviews pour qu'une page ne soit jamais endormie et réveillée en même
/// temps. Le fil principal (fenêtres) ne le prend jamais : pas d'interblocage.
fn views() -> MutexGuard<'static, HashMap<String, View>> {
    static VIEWS: OnceLock<Mutex<HashMap<String, View>>> = OnceLock::new();
    let mut all = VIEWS.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner());
    let current = MAIN_GEN.load(Ordering::SeqCst);
    all.retain(|_, v| v.generation == current);
    all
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

/// Crée la webview d'une page à l'adresse et à la place données.
#[allow(clippy::too_many_arguments)]
fn create(app: &AppHandle, lbl: &str, url: Url, x: f64, y: f64, width: f64, height: f64, mobile: bool) -> Result<(), String> {
    let window = app
        .get_window("main")
        .ok_or("Fenêtre principale introuvable")?;
    let title_key = lbl.to_string();
    let popup_key = lbl.to_string();
    let popup_app = app.clone();
    let mut builder = WebviewBuilder::new(lbl, WebviewUrl::External(url))
        .on_document_title_changed(move |_, title| {
            if let Ok(mut t) = titles().lock() {
                t.insert(title_key.clone(), title);
            }
        })
        .on_new_window(move |url, _features| {
            if matches!(url.scheme(), "http" | "https") {
                let mode = popups()
                    .lock()
                    .ok()
                    .and_then(|p| p.get(&popup_key).cloned())
                    .unwrap_or_else(|| "same".into());
                match mode.as_str() {
                    "browser" => {
                        let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
                    }
                    "emit" => {
                        let id = popup_key.trim_start_matches("web-").to_string();
                        let _ = popup_app.emit("web-new-window", NewWindow { id, url: url.to_string() });
                    }
                    _ => {
                        // Hors du gestionnaire : naviguer pendant l'appel peut bloquer WebView2.
                        let app = popup_app.clone();
                        let lbl = popup_key.clone();
                        tauri::async_runtime::spawn(async move {
                            if let Some(wv) = app.get_webview(&lbl) {
                                let _ = wv.navigate(url);
                            }
                        });
                    }
                }
            }
            NewWindowResponse::Deny
        });
    if mobile {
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
    if let Some(wv) = app.get_webview(lbl) {
        linux::place(&wv, x, y, width, height);
    }
    Ok(())
}

/// Réveille une page en veille (même adresse, même place, même zoom).
fn wake(app: &AppHandle, lbl: &str, v: &mut View) -> Result<(), String> {
    if v.generation != MAIN_GEN.load(Ordering::SeqCst) {
        return Err("Fenêtre principale fermée".into());
    }
    let Some(addr) = v.asleep.take() else {
        return Ok(());
    };
    let url = match parse_url(&addr) {
        Ok(u) => u,
        Err(e) => {
            v.asleep = Some(addr);
            return Err(e);
        }
    };
    if let Err(e) = create(app, lbl, url, v.x, v.y, v.w, v.h, v.mobile) {
        v.asleep = Some(addr);
        return Err(e);
    }
    if let (Some(z), Some(wv)) = (v.zoom, app.get_webview(lbl)) {
        let _ = wv.set_zoom(z);
    }
    Ok(())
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
    let mobile = mobile.unwrap_or(false);
    let mut all = views();
    if let Some(wv) = app.get_webview(&lbl) {
        wv.navigate(url.clone()).map_err(|e| e.to_string())?;
        return Ok(url.to_string());
    }
    create(&app, &lbl, url.clone(), x, y, width, height, mobile)?;
    let gaming = GAME.load(Ordering::Relaxed);
    let v = all.entry(lbl.clone()).or_insert(View {
        x,
        y,
        w: width,
        h: height,
        mobile,
        zoom: None,
        wanted: true,
        hidden_since: None,
        asleep: None,
        generation: MAIN_GEN.load(Ordering::SeqCst),
    });
    let was_asleep = v.asleep.take().is_some();
    (v.x, v.y, v.w, v.h, v.mobile) = (x, y, width, height, mobile);
    // Une page endormie qui était cachée le reste (comme une page ouverte
    // dont on change l'adresse) ; pendant un jeu, tout reste caché.
    if (was_asleep && !v.wanted) || gaming {
        if let Some(wv) = app.get_webview(&lbl) {
            let _ = wv.hide();
        }
        if !v.wanted {
            v.hidden_since.get_or_insert_with(Instant::now);
        }
    }
    if let (Some(z), Some(wv)) = (v.zoom, app.get_webview(&lbl)) {
        let _ = wv.set_zoom(z);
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
    let lbl = label(&id);
    let mut all = views();
    if let Some(v) = all.get_mut(&lbl) {
        (v.x, v.y, v.w, v.h) = (x, y, width, height);
        if v.asleep.is_some() {
            return Ok(());
        }
    }
    let Some(wv) = app.get_webview(&lbl) else {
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
    let lbl = label(&id);
    if let Some(v) = views().get_mut(&lbl) {
        v.zoom = Some(zoom.clamp(0.25, 3.0));
    }
    match app.get_webview(&lbl) {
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
    let gaming = GAME.load(Ordering::Relaxed);
    let mut all = views();
    for id in ids {
        let lbl = label(&id);
        if let Some(v) = all.get_mut(&lbl) {
            v.wanted = visible;
            if visible {
                v.hidden_since = None;
                if v.asleep.is_some() {
                    if !gaming {
                        // Réveillée ici, sinon à la fin du jeu.
                        wake(&app, &lbl, v)?;
                    }
                    continue;
                }
            } else {
                v.hidden_since.get_or_insert_with(Instant::now);
            }
        }
        if let Some(wv) = app.get_webview(&lbl) {
            if visible && !gaming {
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
    let mut all = views();
    for id in ids {
        let lbl = label(&id);
        all.remove(&lbl);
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
    let lbl = label(&id);
    if let Some(addr) = views().get(&lbl).and_then(|v| v.asleep.clone()) {
        return Some(addr);
    }
    app.get_webview(&lbl)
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

/// Endort les pages cachées depuis plus de `older_than` (toutes les pages
/// cachées si None). Renvoie le nombre de pages endormies.
fn sleep_hidden(app: &AppHandle, older_than: Option<Duration>) -> usize {
    let mut all = views();
    let mut gone = Vec::new();
    let mut slept = 0;
    for (lbl, v) in all.iter_mut() {
        if v.wanted || v.asleep.is_some() {
            continue;
        }
        let old_enough = match (older_than, v.hidden_since) {
            (None, _) => true,
            (Some(d), Some(t)) => t.elapsed() >= d,
            (Some(_), None) => false,
        };
        if !old_enough {
            continue;
        }
        let Some(wv) = app.get_webview(lbl) else {
            gone.push(lbl.clone());
            continue;
        };
        // Adresse illisible (page en plein chargement…) : on réessaiera.
        let Ok(addr) = wv.url() else { continue };
        if wv.close().is_ok() {
            v.asleep = Some(addr.to_string());
            slept += 1;
        }
    }
    for lbl in gone {
        all.remove(&lbl);
    }
    slept
}

/// Regarde toutes les 30 s s'il y a des pages à endormir (coût négligeable).
pub fn start_sleeper(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(30));
        let minutes = SLEEP_MINUTES.load(Ordering::Relaxed);
        if minutes > 0 {
            sleep_hidden(&app, Some(Duration::from_secs(u64::from(minutes) * 60)));
        }
    });
}

/// Délai de mise en veille des pages cachées, en minutes (0 = jamais).
#[tauri::command]
pub async fn web_sleep_config(minutes: u32) {
    SLEEP_MINUTES.store(minutes.min(24 * 60), Ordering::Relaxed);
}

/// « Libérer la mémoire » : endort tout de suite toutes les pages cachées.
#[tauri::command]
pub async fn web_sleep_now(app: AppHandle) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || sleep_hidden(&app, None))
        .await
        .map_err(|e| e.to_string())
}

/// Pages web ouvertes (webviews vivantes) et pages en veille.
pub fn counts(app: &AppHandle) -> (usize, usize) {
    let open = app
        .webviews()
        .keys()
        .filter(|l| l.starts_with("web-") && !l.starts_with("web-probe-"))
        .count();
    let asleep = views().values().filter(|v| v.asleep.is_some()).count();
    (open, asleep)
}

/// Mode jeu : cache toutes les pages (début du jeu) ou réaffiche celles que
/// l'interface montrait, en réveillant celles qui ont dormi (fin du jeu).
pub fn set_game_mode(app: &AppHandle, active: bool) {
    GAME.store(active, Ordering::Relaxed);
    let mut all = views();
    for (lbl, v) in all.iter_mut() {
        if !v.wanted {
            continue;
        }
        if v.asleep.is_some() {
            if !active {
                let _ = wake(app, lbl, v);
            }
            continue;
        }
        if let Some(wv) = app.get_webview(lbl) {
            let _ = if active { wv.hide() } else { wv.show() };
        }
    }
}
