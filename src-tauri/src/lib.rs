mod audio;
mod cleaner;
mod clipboard;
mod desktop_layer;
mod devupdate;
mod disk;
mod fileops;
mod files;
mod finder;
mod hotkeys;
mod hwmon;
mod launchers;
mod media;
mod mood;
mod oauth;
mod optimize;
mod overlay;
mod phone;
mod projects;
mod quicksearch;
mod screenshot;
mod system;
mod tools;
mod web;

use tauri_plugin_global_shortcut::ShortcutState;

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
        // Transparente pour l'effet « verre » (Mica / Acrylique) ; l'interface
        // garde un fond opaque tant que l'effet n'est pas activé.
        .transparent(true)
        .build()?;
    let size = window
        .inner_size()?
        .to_logical::<f64>(window.scale_factor()?);
    let _main = window.add_child(
        WebviewBuilder::new("main", WebviewUrl::App("index.html".into())).auto_resize().transparent(true),
        LogicalPosition::new(0.0, 0.0),
        size,
    )?;
    #[cfg(target_os = "linux")]
    web::linux::setup(&_main);
    Ok(())
}

/// Ouvre l'app (depuis l'Accueil du Bureau Windows) : la fenêtre est recréée
/// si elle avait été fermée ; la page voulue est gardée par l'interface.
#[tauri::command]
fn open_main(app: tauri::AppHandle, route: String) -> Result<(), String> {
    use tauri::{Emitter, Manager};
    if let Some(w) = app.get_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        let _ = app.emit_to("main", "navigate-to", route);
        return Ok(());
    }
    create_main_window(&app).map_err(|e| e.to_string())
}

/// Effet « verre » de la fenêtre : "mica", "acrylic", "blur" ou "none".
#[tauri::command]
fn set_glass(app: tauri::AppHandle, effect: String) -> Result<(), String> {
    use tauri::window::{Effect, EffectsBuilder};
    use tauri::Manager;
    let w = app.get_window("main").ok_or("Fenêtre introuvable")?;
    let fx = match effect.as_str() {
        "mica" => Some(Effect::Mica),
        "acrylic" => Some(Effect::Acrylic),
        "blur" => Some(Effect::Blur),
        _ => None,
    };
    match fx {
        Some(e) => w.set_effects(EffectsBuilder::new().effect(e).build()),
        None => w.set_effects(None),
    }
    .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    use tauri::Emitter;
                    match hotkeys::action_for(app, shortcut).as_deref() {
                        Some("search") => quicksearch::hotkey(app),
                        Some("clipboard") => clipboard::toggle_popup(app),
                        Some("screenshot") => screenshot::hotkey_capture(app),
                        Some("clip") => media::hotkey_clip(app),
                        Some("record") => media::hotkey_record(app),
                        Some(a) if a.starts_with("mood:") => {
                            let _ = app.emit("mood-hotkey", a.trim_start_matches("mood:").to_string());
                        }
                        _ => {}
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_drag::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(system::SysState::default())
        .manage(hwmon::HwState::default())
        .manage(clipboard::ClipState::default())
        .manage(screenshot::CaptureState::default())
        .manage(hotkeys::HotkeyState::default())
        .manage(media::MediaState::default())
        .manage(finder::FinderState::default())
        .setup(|app| {
            create_main_window(app.handle())?;
            clipboard::start(app.handle());
            finder::start(&tauri::Manager::state::<finder::FinderState>(app));
            hotkeys::init(app.handle());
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
            files::wallpaper_import,
            oauth::oauth_listen,
            hotkeys::hotkey_set,
            hotkeys::hotkey_get_all,
            hotkeys::hotkey_defaults,
            hotkeys::hotkey_clear,
            mood::mood_monitors,
            mood::mood_windows,
            mood::mood_run,
            media::tools_status,
            media::tool_install,
            media::job_cancel,
            media::ytdlp_info,
            media::ytdlp_download,
            media::record_start,
            media::record_stop,
            media::record_status,
            media::audio_devices,
            media::clips_start,
            media::clips_stop,
            media::clip_save,
            media::video_probe,
            media::video_export,
            media::media_dir,
            media::media_list,
            files::image_read,
            files::image_save,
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
            tools::open_this_pc,
            tools::spotify_launch,
            fileops::dir_list,
            fileops::files_paste,
            fileops::files_trash,
            fileops::file_rename,
            fileops::folder_create,
            fileops::archive_extract,
            fileops::file_properties,
            fileops::clipboard_set_files,
            fileops::clipboard_get_files,
            launchers::games_list,
            launchers::apps_recent,
            launchers::apps_installed,
            launchers::game_art,
            devupdate::dev_status,
            devupdate::dev_update,
            devupdate::dev_launcher,
            devupdate::dev_launcher_status,
            finder::finder_search,
            desktop_layer::desktop_layer_show,
            desktop_layer::desktop_layer_hide,
            desktop_layer::desktop_layer_visible,
            desktop_layer::desktop_layer_cursor,
            desktop_layer::desktop_layer_passthrough,
            desktop_layer::desktop_layer_front,
            set_glass,
            open_main,
            hwmon::system_details,
            quicksearch::quicksearch_hide,
            quicksearch::quicksearch_navigate,
            quicksearch::is_fullscreen_app,
            finder::finder_status,
            finder::finder_reindex,
            finder::reveal_path,
            audio::audio_mixer,
            audio::audio_set,
            audio::audio_outputs,
            audio::audio_set_output,
            audio::audio_set_app_output,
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
