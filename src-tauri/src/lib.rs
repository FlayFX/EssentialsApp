mod cleaner;
mod clipboard;
mod disk;
mod files;
mod oauth;
mod optimize;
mod overlay;
mod phone;
mod projects;
mod screenshot;
mod system;
mod tools;
mod web;

use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut, ShortcutState};

/// La fenêtre principale est créée ici (et non dans tauri.conf.json) pour
/// pouvoir accueillir plusieurs webviews : l'interface, plus les pages du
/// navigateur multi-vues posées par-dessus.
fn create_main_window(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::webview::WebviewBuilder;
    use tauri::window::WindowBuilder;
    use tauri::{LogicalPosition, WebviewUrl};

    let window = WindowBuilder::new(app, "main")
        .title("EssentialsApp")
        .inner_size(1280.0, 800.0)
        .min_inner_size(860.0, 560.0)
        .center()
        .build()?;
    let size = window
        .inner_size()?
        .to_logical::<f64>(window.scale_factor()?);
    let _main = window.add_child(
        WebviewBuilder::new("main", WebviewUrl::App("index.html".into())).auto_resize(),
        LogicalPosition::new(0.0, 0.0),
        size,
    )?;
    #[cfg(target_os = "linux")]
    web::linux::setup(&_main);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Ctrl+Maj+V (Cmd+Maj+V sur macOS) : historique du presse-papiers.
    #[cfg(target_os = "macos")]
    let clip_mods = Modifiers::SUPER | Modifiers::SHIFT;
    #[cfg(not(target_os = "macos"))]
    let clip_mods = Modifiers::CONTROL | Modifiers::SHIFT;
    let clip_shortcut = Shortcut::new(Some(clip_mods), Code::KeyV);

    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_shortcuts([clip_shortcut])
                .expect("raccourci invalide")
                .with_handler(move |app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if shortcut == &clip_shortcut {
                        clipboard::toggle_popup(app);
                    } else if screenshot::is_capture_hotkey(app, shortcut) {
                        screenshot::hotkey_capture(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(system::SysState::default())
        .manage(clipboard::ClipState::default())
        .manage(screenshot::CaptureState::default())
        .setup(|app| {
            create_main_window(app.handle())?;
            clipboard::start(app.handle());
            screenshot::init_hotkey(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            system::system_info,
            system::system_stats,
            system::list_disks,
            cleaner::scan_junk,
            cleaner::clean_junk,
            clipboard::clipboard_history,
            clipboard::clipboard_copy,
            clipboard::clipboard_pin,
            clipboard::clipboard_delete,
            clipboard::clipboard_clear,
            clipboard::clipboard_set_paused,
            clipboard::clipboard_is_paused,
            clipboard::clipboard_popup_hide,
            disk::disk_scan,
            files::user_folders,
            files::recent_files,
            files::list_images,
            files::read_text_file,
            files::write_text_file,
            oauth::oauth_listen,
            optimize::drivers_list,
            optimize::drivers_backup,
            optimize::startup_list,
            optimize::power_plans,
            optimize::power_set,
            optimize::open_windows_settings,
            phone::phone_status,
            phone::phone_mirror,
            phone::phone_connect,
            overlay::overlay_show,
            overlay::overlay_hide,
            projects::project_run,
            projects::project_open_editor,
            projects::project_git_summary,
            projects::claude_status,
            projects::claude_sessions,
            projects::claude_session_messages,
            screenshot::screenshot_dir,
            screenshot::screenshot_windows,
            screenshot::screenshot_capture,
            screenshot::screenshot_save_edit,
            screenshot::screenshot_copy,
            screenshot::screenshot_delete,
            screenshot::screenshot_read,
            screenshot::screenshot_region,
            screenshot::capture_pending_image,
            screenshot::capture_overlay_close,
            screenshot::screenshot_save_data,
            screenshot::screenshot_copy_data,
            screenshot::screenshot_upload,
            screenshot::screenshot_set_hotkey,
            screenshot::screenshot_get_hotkey,
            tools::list_system_tools,
            tools::open_system_tool,
            tools::launch_path,
            tools::open_url,
            web::web_open,
            web::web_bounds,
            web::web_reload,
            web::web_zoom,
            web::web_visible,
            web::web_close,
            web::web_url,
            web::web_back,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
