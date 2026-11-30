//! Informations système (module « Système » et widgets).
//!
//! Un seul `System` est gardé en mémoire pour que les rafraîchissements
//! fréquents des widgets restent légers.

use serde::Serialize;
use std::sync::Mutex;
use sysinfo::{Disks, System};
use tauri::State;

#[derive(Default)]
pub struct SysState(Mutex<Option<System>>);

#[derive(Serialize)]
pub struct DiskInfo {
    name: String,
    mount: String,
    total: u64,
    available: u64,
}

#[derive(Serialize)]
pub struct SystemInfo {
    os: String,
    os_version: String,
    host: String,
    cpu: String,
    cores: usize,
    uptime: u64,
}

#[derive(Serialize)]
pub struct SystemStats {
    cpu_usage: f32,
    mem_total: u64,
    mem_used: u64,
}

pub(crate) fn with_system<T>(state: &SysState, f: impl FnOnce(&mut System) -> T) -> Result<T, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        let mut sys = System::new_all().map_err(|e| e.to_string())?;
        // La mesure du CPU a besoin de deux relevés espacés.
        std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
        sys.refresh_cpu_usage();
        *guard = Some(sys);
    }
    Ok(f(guard.as_mut().expect("initialisé ci-dessus")))
}

#[tauri::command]
pub async fn system_info(state: State<'_, SysState>) -> Result<SystemInfo, String> {
    with_system(&state, |sys| SystemInfo {
        os: System::name().unwrap_or_else(|_| "Inconnu".into()),
        os_version: System::os_version().unwrap_or_default(),
        host: System::host_name().unwrap_or_default(),
        cpu: sys
            .cpus()
            .first()
            .map(|c| c.brand().trim().to_string())
            .unwrap_or_default(),
        cores: sys.cpus().len(),
        uptime: System::uptime().unwrap_or_default(),
    })
}

#[tauri::command]
pub async fn system_stats(state: State<'_, SysState>) -> Result<SystemStats, String> {
    with_system(&state, |sys| {
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        SystemStats {
            cpu_usage: sys.global_cpu_usage(),
            mem_total: sys.total_memory(),
            mem_used: sys.used_memory(),
        }
    })
}

#[tauri::command]
pub async fn list_disks() -> Vec<DiskInfo> {
    Disks::new_with_refreshed_list()
        .map(|list| {
            list.iter()
                .filter(|d| d.total_space() > 0)
                .map(|d| DiskInfo {
                    name: d.name().to_string_lossy().into_owned(),
                    mount: d.mount_point().to_string_lossy().into_owned(),
                    total: d.total_space(),
                    available: d.available_space(),
                })
                .collect()
        })
        .unwrap_or_default()
}
