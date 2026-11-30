//! Informations système affichées sur le tableau de bord.

use serde::Serialize;
use sysinfo::{Disks, System};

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
    cpu_usage: f32,
    mem_total: u64,
    mem_used: u64,
    uptime: u64,
    disks: Vec<DiskInfo>,
}

fn collect() -> Result<SystemInfo, String> {
    let mut sys = System::new_all().map_err(|e| e.to_string())?;
    // La mesure du CPU a besoin de deux relevés espacés.
    std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
    sys.refresh_cpu_usage();

    let disks = Disks::new_with_refreshed_list()
        .map(|list| {
            list.iter()
                .map(|d| DiskInfo {
                    name: d.name().to_string_lossy().into_owned(),
                    mount: d.mount_point().to_string_lossy().into_owned(),
                    total: d.total_space(),
                    available: d.available_space(),
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(SystemInfo {
        os: System::name().unwrap_or_else(|_| "Inconnu".into()),
        os_version: System::os_version().unwrap_or_default(),
        host: System::host_name().unwrap_or_default(),
        cpu: sys
            .cpus()
            .first()
            .map(|c| c.brand().trim().to_string())
            .unwrap_or_default(),
        cores: sys.cpus().len(),
        cpu_usage: sys.global_cpu_usage(),
        mem_total: sys.total_memory(),
        mem_used: sys.used_memory(),
        uptime: System::uptime().unwrap_or_default(),
        disks,
    })
}

#[tauri::command]
pub async fn system_info() -> Result<SystemInfo, String> {
    tauri::async_runtime::spawn_blocking(collect)
        .await
        .map_err(|e| e.to_string())?
}
