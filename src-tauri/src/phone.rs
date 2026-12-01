//! Téléphone Android via les outils officiels ADB (Android Platform Tools)
//! et scrcpy (affichage et contrôle de l'écran). Ils doivent être installés
//! et accessibles dans le PATH ; l'app les détecte et guide l'utilisateur.

use serde::Serialize;
use std::process::{Command, Stdio};

#[derive(Serialize)]
pub struct PhoneDevice {
    id: String,
    state: String,
    model: String,
    battery: Option<u32>,
    charging: bool,
    storage_used: Option<u64>,
    storage_total: Option<u64>,
}

#[derive(Serialize)]
pub struct PhoneStatus {
    adb: bool,
    scrcpy: bool,
    devices: Vec<PhoneDevice>,
}

fn cmd(program: &str) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c
}

fn run(program: &str, args: &[&str]) -> Option<String> {
    let out = cmd(program)
        .args(args)
        .stderr(Stdio::null())
        .output()
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Identifiant d'appareil sûr (lettres, chiffres, . : - _).
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() < 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".:-_".contains(c))
}

fn details(id: &str) -> PhoneDevice {
    let mut d = PhoneDevice {
        id: id.to_string(),
        state: "device".into(),
        model: run("adb", &["-s", id, "shell", "getprop", "ro.product.model"])
            .map(|s| s.trim().to_string())
            .unwrap_or_default(),
        battery: None,
        charging: false,
        storage_used: None,
        storage_total: None,
    };
    if let Some(b) = run("adb", &["-s", id, "shell", "dumpsys", "battery"]) {
        for l in b.lines().map(str::trim) {
            if let Some(v) = l.strip_prefix("level:") {
                d.battery = v.trim().parse().ok();
            }
            if l.starts_with("AC powered: true") || l.starts_with("USB powered: true") {
                d.charging = true;
            }
        }
    }
    // df -k /data : Filesystem 1K-blocks Used Available Use% Mounted
    if let Some(df) = run("adb", &["-s", id, "shell", "df", "-k", "/data"]) {
        if let Some(line) = df.lines().nth(1) {
            let cols: Vec<&str> = line.split_whitespace().collect();
            if cols.len() >= 3 {
                d.storage_total = cols[1].parse::<u64>().ok().map(|k| k * 1024);
                d.storage_used = cols[2].parse::<u64>().ok().map(|k| k * 1024);
            }
        }
    }
    d
}

#[tauri::command]
pub async fn phone_status() -> PhoneStatus {
    tauri::async_runtime::spawn_blocking(|| {
        let adb = run("adb", &["version"]).is_some();
        let scrcpy = run("scrcpy", &["--version"]).is_some();
        let mut devices = Vec::new();
        if adb {
            if let Some(list) = run("adb", &["devices"]) {
                for line in list.lines().skip(1) {
                    let mut parts = line.split_whitespace();
                    let (Some(id), Some(state)) = (parts.next(), parts.next()) else {
                        continue;
                    };
                    if !valid_id(id) {
                        continue;
                    }
                    if state == "device" {
                        devices.push(details(id));
                    } else {
                        devices.push(PhoneDevice {
                            id: id.into(),
                            state: state.into(),
                            model: String::new(),
                            battery: None,
                            charging: false,
                            storage_used: None,
                            storage_total: None,
                        });
                    }
                }
            }
        }
        PhoneStatus {
            adb,
            scrcpy,
            devices,
        }
    })
    .await
    .unwrap_or(PhoneStatus {
        adb: false,
        scrcpy: false,
        devices: Vec::new(),
    })
}

/// Ouvre la fenêtre scrcpy : l'écran du téléphone, contrôlable à la souris et au clavier.
#[tauri::command]
pub async fn phone_mirror(id: String, turn_screen_off: bool) -> Result<(), String> {
    if !valid_id(&id) {
        return Err("Appareil invalide".into());
    }
    let mut c = Command::new("scrcpy");
    c.args(["-s", &id, "--window-title", "EssentialsApp · Téléphone"]);
    if turn_screen_off {
        c.arg("--turn-screen-off");
    }
    c.spawn()
        .map(|_| ())
        .map_err(|e| format!("scrcpy introuvable ou impossible à lancer : {e}"))
}

/// Connexion sans fil (Android 11+ : débogage sans fil, adresse IP:port).
#[tauri::command]
pub async fn phone_connect(address: String) -> Result<String, String> {
    if !valid_id(&address) {
        return Err("Adresse invalide (format attendu : 192.168.1.20:5555)".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        run("adb", &["connect", &address])
            .map(|s| s.trim().to_string())
            .ok_or_else(|| "adb introuvable".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
