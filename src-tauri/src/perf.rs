//! Sobriété de l'app : mémoire utilisée (app + pages web) et « mode jeu ».
//!
//! Mode jeu : un fil regarde toutes les 2 s si un jeu (ou une vidéo) occupe
//! tout l'écran. Si oui, l'app se fait oublier : pages web et Bureau cachés,
//! index des fichiers reporté, et l'interface arrête ses rafraîchissements
//! (événement `game-mode`). Tout revient à la fin du jeu.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

/// Mode jeu automatique activé (réglage « Mode jeu automatique »).
static ENABLED: AtomicBool = AtomicBool::new(true);
/// Un jeu est en cours (et le mode jeu est activé).
static ACTIVE: AtomicBool = AtomicBool::new(false);

/// Un jeu en plein écran est en cours : les tâches de fond attendent.
pub fn gaming() -> bool {
    ACTIVE.load(Ordering::Relaxed)
}

#[derive(Clone, Serialize)]
pub struct GameMode {
    active: bool,
    enabled: bool,
}

fn state() -> GameMode {
    GameMode { active: gaming(), enabled: ENABLED.load(Ordering::Relaxed) }
}

/// La fenêtre au premier plan est-elle à nous (app en plein écran, F11) ?
fn foreground_is_ours() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return false;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        pid == std::process::id()
    }
    #[cfg(not(windows))]
    false
}

/// Un jeu ou une vidéo d'une autre app occupe tout l'écran ?
fn game_in_front() -> bool {
    crate::quicksearch::foreground_fullscreen() && !foreground_is_ours()
}

fn apply(app: &AppHandle, active: bool) {
    ACTIVE.store(active, Ordering::Relaxed);
    crate::web::set_game_mode(app, active);
    crate::desktop_layer::set_game_hidden(app, active);
    let _ = app.emit("game-mode", state());
}

/// Lancé au démarrage. Quelques appels Windows toutes les 2 s : rien de mesurable.
pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        // Deux relevés « plus de jeu » d'affilée avant de tout réafficher :
        // un Alt+Tab éclair ne fait pas clignoter l'app.
        let mut calm = 0u8;
        loop {
            std::thread::sleep(Duration::from_secs(2));
            let active = gaming();
            if !ENABLED.load(Ordering::Relaxed) {
                if active {
                    apply(&app, false);
                }
                continue;
            }
            let game = game_in_front();
            if game {
                calm = 0;
                if !active {
                    apply(&app, true);
                }
            } else if active {
                calm += 1;
                if calm >= 2 || foreground_is_ours() {
                    calm = 0;
                    apply(&app, false);
                }
            }
        }
    });
}

/// Mode jeu : actif maintenant ? activé dans les réglages ?
#[tauri::command]
pub async fn game_mode_status() -> GameMode {
    state()
}

/// Réglage « Mode jeu automatique ».
#[tauri::command]
pub async fn game_mode_config(enabled: bool) -> GameMode {
    ENABLED.store(enabled, Ordering::Relaxed);
    state()
}

#[derive(Serialize)]
pub struct AppMemory {
    /// Mémoire vive (working set) de l'app et de tous ses processus enfants, en octets.
    bytes: u64,
    /// Nombre de processus comptés (l'app + WebView2…).
    processes: usize,
    /// Pages web ouvertes.
    web_views: usize,
    /// Pages web en veille (fermées, rouvertes quand on revient).
    sleeping: usize,
}

/// Mémoire utilisée par l'app : son processus et tous ses descendants
/// (sous Windows, les processus msedgewebview2.exe des pages web).
#[tauri::command]
pub async fn app_memory(app: AppHandle) -> Result<AppMemory, String> {
    let (web_views, sleeping) = crate::web::counts(&app);
    let (bytes, processes) = tauri::async_runtime::spawn_blocking(tree_memory)
        .await
        .map_err(|e| e.to_string())??;
    Ok(AppMemory { bytes, processes, web_views, sleeping })
}

fn tree_memory() -> Result<(u64, usize), String> {
    use std::collections::{HashMap, HashSet};
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    let mut sys = System::new().map_err(|e| format!("{e:?}"))?;
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_memory());
    let procs = sys.processes();
    let root = Pid::from_u32(std::process::id());
    // Enfants de chaque processus. Un parent mort dont le numéro a été
    // réutilisé est écarté : l'enfant doit être né après son parent.
    let mut children: HashMap<Pid, Vec<Pid>> = HashMap::new();
    for (pid, p) in procs {
        if let Some(parent) = p.parent() {
            let born_after = procs.get(&parent).is_none_or(|pp| p.start_time() >= pp.start_time());
            if born_after && parent != *pid {
                children.entry(parent).or_default().push(*pid);
            }
        }
    }
    let mut seen = HashSet::new();
    let mut stack = vec![root];
    let mut total = 0u64;
    while let Some(pid) = stack.pop() {
        if !seen.insert(pid) {
            continue;
        }
        if let Some(p) = procs.get(&pid) {
            total += p.memory();
        }
        if let Some(kids) = children.get(&pid) {
            stack.extend(kids.iter().copied());
        }
    }
    Ok((total, seen.len()))
}
