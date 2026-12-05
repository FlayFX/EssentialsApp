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

// ---------- Lecteur Spotify : l'app officielle ou Spotifast ----------
// Spotifast (github.com/crmne/spotifast, MIT) est un client Spotify natif
// et léger. Il s'affiche dans les contrôles média de Windows et ouvre les
// liens spotify: : on le pilote exactement comme l'app officielle.

/// 0 = automatique (Spotify s'il est installé, sinon Spotifast), 1 = Spotify, 2 = Spotifast.
static PLAYER: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

/// Cette session média (ou ce processus) est-elle un lecteur Spotify ?
#[cfg_attr(not(windows), allow(dead_code))]
pub fn is_spotify_app(id: &str) -> bool {
    let l = id.to_lowercase();
    l.contains("spotify") || l.contains("spotifast")
}

#[cfg_attr(not(windows), allow(dead_code))]
fn spotify_exe() -> Option<std::path::PathBuf> {
    let p = std::path::Path::new(&std::env::var_os("APPDATA")?).join("Spotify").join("Spotify.exe");
    p.is_file().then_some(p)
}

#[cfg_attr(not(windows), allow(dead_code))]
fn spotifast_exe() -> Option<std::path::PathBuf> {
    let mut dirs = Vec::new();
    if let Some(l) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(std::path::Path::new(&l).join("Programs").join("Spotifast"));
    }
    for v in ["ProgramFiles", "ProgramW6432"] {
        if let Some(p) = std::env::var_os(v) {
            dirs.push(std::path::Path::new(&p).join("Spotifast"));
        }
    }
    dirs.into_iter().map(|d| d.join("spotifast.exe")).find(|p| p.is_file())
}

#[derive(serde::Serialize)]
pub struct SpotifyPlayers {
    spotify: bool,
    spotifast: bool,
    /// « auto », « spotify » ou « spotifast ».
    chosen: String,
}

/// Lecteurs installés et lecteur choisi.
#[tauri::command]
pub async fn spotify_players() -> SpotifyPlayers {
    SpotifyPlayers {
        spotify: cfg!(windows) && spotify_exe().is_some(),
        spotifast: cfg!(windows) && spotifast_exe().is_some(),
        chosen: match PLAYER.load(std::sync::atomic::Ordering::Relaxed) {
            1 => "spotify",
            2 => "spotifast",
            _ => "auto",
        }
        .into(),
    }
}

/// Choisit le lecteur que l'app lance (« auto », « spotify », « spotifast »).
#[tauri::command]
pub async fn spotify_player_set(player: String) -> Result<(), String> {
    let v = match player.as_str() {
        "auto" => 0,
        "spotify" => 1,
        "spotifast" => 2,
        _ => return Err("Lecteur inconnu".into()),
    };
    PLAYER.store(v, std::sync::atomic::Ordering::Relaxed);
    Ok(())
}

pub fn spotify_start() -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let choice = PLAYER.load(std::sync::atomic::Ordering::Relaxed);
        let fast = spotifast_exe();
        if choice == 2 || (choice == 0 && spotify_exe().is_none()) {
            if let Some(exe) = fast {
                return std::process::Command::new(exe).spawn().map(|_| ()).map_err(|e| e.to_string());
            }
            if choice == 2 {
                return Err("Spotifast n'est pas installé (spotifast.rocks/download).".into());
            }
        }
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
