mod audio;
mod cleaner;
mod clipboard;
mod desktop_layer;
mod devupdate;
mod disk;
mod drawings;
mod drivers;
mod exeicon;
mod fileops;
mod files;
mod finder;
mod hotkeys;
mod hwmon;
mod launchers;
mod media;
mod mediactl;
mod medialib;
mod mediatags;
mod mood;
mod oauth;
mod optimize;
mod overlay;
mod perf;
mod phone;
mod projects;
mod quicksearch;
mod screenshot;
mod speedtest;
mod status;
mod startup;
mod system;
mod taskmgr;
mod spotify_engine;
mod tools;
mod visionnage;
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
async fn open_main(app: tauri::AppHandle, route: String) -> Result<(), String> {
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
    // Plantage du cœur : on garde une trace lisible (Personnaliser > Système > Journal).
    std::panic::set_hook(Box::new(|info| {
        let line = format!("[{}] {info}\n", chrono_now());
        eprintln!("{line}");
        if let Some(dir) = dirs::data_dir() {
            let dir = dir.join("EssentialsApp");
            let _ = std::fs::create_dir_all(&dir);
            use std::io::Write;
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("crash.log")) {
                let _ = f.write_all(line.as_bytes());
            }
        }
    }));
    tauri::Builder::default()
        // Doit être le premier plugin : une 2e ouverture (raccourci de setup, double-clic)
        // réveille l'app déjà lancée au lieu d'en ouvrir une autre.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            use tauri::{Emitter, Manager};
            match setup_arg(&argv) {
                Some(id) => {
                    let _ = app.emit("mood-hotkey", id);
                }
                None => {
                    if let Some(w) = app.get_window("main") {
                        let _ = w.unminimize();
                        let _ = w.show();
                        let _ = w.set_focus();
                    }
                }
            }
        }))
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
            web::start_sleeper(app.handle().clone());
            perf::start(app.handle().clone());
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
            disk::disk_scan_start,
            disk::disk_scan_status,
            disk::disk_scan_cancel,
            disk::disk_summary,
            disk::disk_children,
            disk::disk_node,
            disk::disk_ancestors,
            disk::disk_extensions,
            disk::disk_top,
            disk::disk_treemap,
            disk::disk_forget,
            disk::disk_clear,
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
            mood::mood_window_rects,
            mood::mood_min_sizes,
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
            drawings::drawings_list,
            drawings::drawings_load,
            drawings::drawings_save,
            drawings::drawings_rename,
            drawings::drawings_duplicate,
            drawings::drawings_delete,
            optimize::drivers_list,
            optimize::drivers_backup,
            optimize::startup_list,
            optimize::power_plans,
            optimize::power_set,
            optimize::open_windows_settings,
            exeicon::exe_icon,
            startup::startup_set,
            drivers::drivers_check_updates,
            drivers::drivers_install_updates,
            drivers::drivers_restore_point,
            drivers::drivers_open_vendor,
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
            spotify_engine::spotify_engine_state,
            spotify_engine::spotify_engine_connect,
            spotify_engine::spotify_engine_cmd,
            spotify_engine::spotify_engine_stop,
            tools::spotify_players,
            tools::spotify_player_set,
            fileops::dir_list,
            medialib::media_library,
            medialib::media_meta,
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
            launchers::process_running,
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
            launch_setup,
            setup_shortcut,
            mediactl::media_now,
            mediactl::media_control,
            crash_log,
            open_main,
            hwmon::system_details,
            taskmgr::process_list,
            taskmgr::process_kill,
            speedtest::speedtest_run,
            speedtest::speedtest_cancel,
            status::services_status,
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
            web::web_popups,
            web::web_probe,
            web::web_back,
            web::web_forward,
            web::web_title,
            web::web_sleep_config,
            web::web_sleep_now,
            perf::app_memory,
            perf::game_mode_status,
            perf::game_mode_config,
            visionnage::visionnage_fetch,
        ])
        // Fermer la fenêtre principale quitte vraiment l'app (fenêtres cachées comprises),
        // sauf si l'Accueil est posé sur le Bureau Windows : il reste en place.
        .on_window_event(|window, event| {
            use tauri::Manager;
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                if window.label() == "main" {
                    web::main_window_closing();
                    let app = window.app_handle();
                    let layer = desktop_layer::is_on(app);
                    if !layer {
                        app.exit(0);
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// « --setup <id> » dans la ligne de commande (raccourci de setup sur le Bureau).
fn setup_arg(argv: &[String]) -> Option<String> {
    let i = argv.iter().position(|a| a == "--setup")?;
    argv.get(i + 1).filter(|id| id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')).cloned()
}

/// Setup demandé au lancement de l'app (raccourci du Bureau), lu une seule fois par l'interface.
#[tauri::command]
async fn launch_setup() -> Option<String> {
    static TAKEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if TAKEN.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return None;
    }
    setup_arg(&std::env::args().collect::<Vec<_>>())
}

/// Crée un raccourci sur le Bureau qui lance un setup (même si l'app est fermée).
#[tauri::command]
async fn setup_shortcut(id: String, name: String) -> Result<String, String> {
    if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("Setup invalide".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let desktop = dirs::desktop_dir().ok_or("Bureau introuvable")?;
        let clean: String = name.chars().filter(|c| !r#"\/:*?"<>|"#.contains(*c)).collect::<String>().trim().to_string();
        let file = desktop.join(format!("{}.lnk", if clean.is_empty() { "Setup".into() } else { clean }));
        let q = |s: &std::path::Path| s.to_string_lossy().replace('\'', "''");
        let script = format!(
            "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('{}');$s.TargetPath='{}';$s.Arguments='--setup {}';$s.IconLocation='{},0';$s.Description='Lancer le setup avec EssentialsApp';$s.Save()",
            q(&file), q(&exe), id, q(&exe)
        );
        let out = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .creation_flags(0x0800_0000)
            .output()
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        Ok(file.to_string_lossy().into_owned())
    }
    #[cfg(not(windows))]
    {
        let _ = (id, name);
        Err("Disponible sur Windows.".into())
    }
}

/// Date et heure (UTC) pour le journal des plantages.
fn chrono_now() -> String {
    let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (d, t) = (s / 86400, s % 86400);
    format!("jour {d} {:02}:{:02}:{:02} UTC", t / 3600, t % 3600 / 60, t % 60)
}

/// Journal des plantages (vide s'il n'y en a pas eu).
#[tauri::command]
async fn crash_log() -> String {
    dirs::data_dir()
        .and_then(|d| std::fs::read_to_string(d.join("EssentialsApp").join("crash.log")).ok())
        .unwrap_or_default()
}
