//! Recherche sur le Bureau : le raccourci de recherche ouvre une petite
//! fenêtre transparente au centre de l'écran, même quand l'app est cachée
//! derrière d'autres fenêtres… sauf pendant un jeu en plein écran.

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "quicksearch";

/// Vrai si l'app au premier plan occupe tout l'écran (jeu, vidéo plein écran).
/// Le Bureau lui-même (Progman / WorkerW) ne compte pas.
pub fn foreground_fullscreen() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::Foundation::RECT;
        use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
        use windows_sys::Win32::UI::Shell::SHQueryUserNotificationState;
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, GetShellWindow, GetWindowRect};

        // Windows le sait déjà pour les jeux DirectX en plein écran exclusif.
        let mut state = 0;
        if SHQueryUserNotificationState(&mut state) == 0 && state == 3 {
            return true; // QUNS_RUNNING_D3D_FULL_SCREEN
        }
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() || hwnd == GetShellWindow() {
            return false;
        }
        let mut buf = [0u16; 64];
        let n = GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        let class = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
        if class == "Progman" || class == "WorkerW" || class == "Shell_TrayWnd" {
            return false;
        }
        let mut r: RECT = std::mem::zeroed();
        if GetWindowRect(hwnd, &mut r) == 0 {
            return false;
        }
        let mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(mon, &mut info) == 0 {
            return false;
        }
        let m = info.rcMonitor;
        // Fenêtre sans bordure qui couvre tout l'écran (barre des tâches comprise).
        r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom
    }
    #[cfg(not(windows))]
    false
}

/// Raccourci de recherche : dans l'app si elle est devant, sinon fenêtre de
/// recherche sur le Bureau (rien pendant un jeu en plein écran).
pub fn hotkey(app: &AppHandle) {
    let main_focused = app.get_webview_window("main").is_some_and(|w| w.is_focused().unwrap_or(false) && w.is_visible().unwrap_or(false));
    if main_focused {
        let _ = app.emit("open-search", ());
        return;
    }
    if let Some(w) = app.get_webview_window(LABEL) {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
            return;
        }
    }
    if foreground_fullscreen() {
        return;
    }
    show(app);
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.center();
        let _ = w.show();
        let _ = w.set_focus();
        let _ = app.emit_to(LABEL, "open-search", ());
        return;
    }
    let built = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("quicksearch.html".into()))
        .title("Recherche")
        .inner_size(780.0, 620.0)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .center()
        .focused(true)
        .build();
    if let Ok(w) = built {
        let _ = w.set_focus();
    }
}

/// Cache la fenêtre de recherche du Bureau.
#[tauri::command]
pub async fn quicksearch_hide(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.hide();
    }
}

/// Depuis la recherche du Bureau : ouvre l'app sur la bonne page.
#[tauri::command]
pub async fn quicksearch_navigate(app: AppHandle, route: String) {
    quicksearch_hide(app.clone()).await;
    if let Some(w) = app.get_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    let _ = app.emit_to("main", "navigate-to", route);
}

/// Jeu en plein écran au premier plan ? (pour l'interface)
#[tauri::command]
pub async fn is_fullscreen_app() -> bool {
    foreground_fullscreen()
}
