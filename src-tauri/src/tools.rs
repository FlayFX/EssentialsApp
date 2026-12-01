//! Lanceur d'applications et raccourcis vers les outils système.

use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
pub struct SystemTool {
    id: &'static str,
    label: &'static str,
}

/// (id, libellé, programme, arguments) — liste fermée : le frontend ne peut
/// lancer que ces outils.
#[cfg(windows)]
const TOOLS: &[(&str, &str, &str, &[&str])] = &[
    ("taskmgr", "Gestionnaire des tâches", "taskmgr", &[]),
    (
        "devmgmt",
        "Gestionnaire de périphériques",
        "mmc",
        &["devmgmt.msc"],
    ),
    ("control", "Panneau de configuration", "control", &[]),
    ("msconfig", "Configuration du système", "msconfig", &[]),
    ("cleanmgr", "Nettoyage de disque Windows", "cleanmgr", &[]),
    ("services", "Services", "mmc", &["services.msc"]),
    ("diskmgmt", "Gestion des disques", "mmc", &["diskmgmt.msc"]),
    ("eventvwr", "Observateur d'événements", "eventvwr", &[]),
    ("resmon", "Moniteur de ressources", "resmon", &[]),
    ("winver", "Version de Windows", "winver", &[]),
];

#[cfg(target_os = "macos")]
const TOOLS: &[(&str, &str, &str, &[&str])] = &[
    (
        "activity",
        "Moniteur d'activité",
        "open",
        &["-a", "Activity Monitor"],
    ),
    (
        "disk",
        "Utilitaire de disque",
        "open",
        &["-a", "Disk Utility"],
    ),
    (
        "settings",
        "Réglages système",
        "open",
        &["-a", "System Settings"],
    ),
    ("terminal", "Terminal", "open", &["-a", "Terminal"]),
];

#[cfg(all(unix, not(target_os = "macos")))]
const TOOLS: &[(&str, &str, &str, &[&str])] = &[
    ("monitor", "Moniteur système", "gnome-system-monitor", &[]),
    ("disks", "Disques", "gnome-disks", &[]),
    ("settings", "Paramètres", "gnome-control-center", &[]),
    ("terminal", "Terminal", "x-terminal-emulator", &[]),
];

#[tauri::command]
pub async fn list_system_tools() -> Vec<SystemTool> {
    TOOLS
        .iter()
        .map(|(id, label, _, _)| SystemTool { id, label })
        .collect()
}

#[tauri::command]
pub async fn open_system_tool(id: String) -> Result<(), String> {
    let (_, label, program, args) = TOOLS
        .iter()
        .find(|(tid, ..)| *tid == id)
        .ok_or_else(|| format!("Outil inconnu : {id}"))?;
    Command::new(program)
        .args(*args)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Impossible d'ouvrir « {label} » : {e}"))
}

/// Lance une application ou un fichier choisi par l'utilisateur dans le lanceur.
#[tauri::command]
pub async fn launch_path(path: String) -> Result<(), String> {
    tauri_plugin_opener::open_path(&path, None::<&str>).map_err(|e| e.to_string())
}

/// Ouvre « Ce PC » (Windows), la racine du disque ailleurs.
#[tauri::command]
pub async fn open_this_pc() -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg("::{20D04FE0-3AEA-1069-A2D8-08002B30309D}")
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        tauri_plugin_opener::open_path("/", None::<&str>).map_err(|e| e.to_string())
    }
}

/// Lance l'app Spotify installée sur le PC (version classique ou Microsoft Store).
#[tauri::command]
pub async fn spotify_launch() -> Result<(), String> {
    spotify_start()
}

pub fn spotify_start() -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        if let Some(appdata) = std::env::var_os("APPDATA") {
            let exe = std::path::Path::new(&appdata).join("Spotify").join("Spotify.exe");
            if exe.is_file() {
                return std::process::Command::new(exe).spawn().map(|_| ()).map_err(|e| e.to_string());
            }
        }
        // Version Microsoft Store : on passe par le lien spotify:
        std::process::Command::new("cmd")
            .args(["/C", "start", "", "spotify:"])
            .creation_flags(0x0800_0000)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").args(["-a", "Spotify"]).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("spotify")
            .spawn()
            .map(|_| ())
            .or_else(|_| tauri_plugin_opener::open_url("spotify:", None::<&str>).map_err(|e| e.to_string()))
    }
}

/// Ouvre une adresse web dans le navigateur par défaut (http/https uniquement).
#[tauri::command]
pub async fn open_url(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Seules les adresses http(s) peuvent être ouvertes.".into());
    }
    tauri_plugin_opener::open_url(&url, None::<&str>).map_err(|e| e.to_string())
}
