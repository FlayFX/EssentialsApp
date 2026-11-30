mod cleaner;
mod disk;
mod files;
mod overlay;
mod system;
mod tools;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(system::SysState::default())
        .invoke_handler(tauri::generate_handler![
            system::system_info,
            system::system_stats,
            system::list_disks,
            cleaner::scan_junk,
            cleaner::clean_junk,
            disk::disk_scan,
            files::user_folders,
            files::recent_files,
            files::list_images,
            files::read_text_file,
            files::write_text_file,
            overlay::overlay_show,
            overlay::overlay_hide,
            tools::list_system_tools,
            tools::open_system_tool,
            tools::launch_path,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
