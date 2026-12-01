//! Optimisation Windows : pilotes, programmes au démarrage, plans
//! d'alimentation. Sur macOS / Linux ces commandes renvoient une erreur claire.

use serde::Serialize;
#[cfg(windows)]
use std::process::Command;

#[derive(Serialize)]
pub struct Driver {
    name: String,
    version: String,
    date: String,
    manufacturer: String,
    class: String,
}

#[derive(Serialize)]
pub struct StartupItem {
    name: String,
    command: String,
    location: String,
}

#[derive(Serialize)]
pub struct PowerPlan {
    guid: String,
    name: String,
    active: bool,
}

#[cfg(not(windows))]
const WINDOWS_ONLY: &str = "Disponible uniquement sur Windows.";

/// Lance une commande sans ouvrir de fenêtre de console.
#[cfg(windows)]
fn silent(program: &str) -> Command {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut c = Command::new(program);
    c.creation_flags(CREATE_NO_WINDOW);
    c
}

#[cfg(windows)]
fn powershell(script: &str) -> Result<String, String> {
    let out = silent("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

// ---------- Pilotes ----------

#[tauri::command]
pub async fn drivers_list() -> Result<Vec<Driver>, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(|| {
            let json = powershell(
                "[Console]::OutputEncoding=[Text.Encoding]::UTF8; \
                 Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceName } | \
                 Select-Object @{n='name';e={$_.DeviceName}}, @{n='version';e={[string]$_.DriverVersion}}, \
                 @{n='date';e={ if ($_.DriverDate) { $_.DriverDate.ToString('yyyy-MM-dd') } else { '' } }}, \
                 @{n='manufacturer';e={[string]$_.Manufacturer}}, @{n='class';e={[string]$_.DeviceClass}} | \
                 ConvertTo-Json -Compress",
            )?;
            let v: serde_json::Value = serde_json::from_str(json.trim()).map_err(|e| e.to_string())?;
            let items = match v {
                serde_json::Value::Array(a) => a,
                other => vec![other],
            };
            let s = |x: &serde_json::Value, k: &str| x.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
            let mut list: Vec<Driver> = items
                .iter()
                .map(|x| Driver {
                    name: s(x, "name"),
                    version: s(x, "version"),
                    date: s(x, "date"),
                    manufacturer: s(x, "manufacturer"),
                    class: s(x, "class"),
                })
                .collect();
            list.sort_by(|a, b| a.class.cmp(&b.class).then(a.name.cmp(&b.name)));
            Ok(list)
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    Err(WINDOWS_ONLY.into())
}

/// Exporte tous les pilotes tiers dans `dest` (demande les droits administrateur).
#[tauri::command]
pub async fn drivers_backup(dest: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        if !std::path::Path::new(&dest).is_dir() {
            return Err("Dossier de destination introuvable".into());
        }
        let safe = dest.replace('\'', "''");
        tauri::async_runtime::spawn_blocking(move || {
            powershell(&format!(
                "Start-Process pnputil -ArgumentList '/export-driver','*','\"{safe}\"' -Verb RunAs -Wait -WindowStyle Hidden"
            ))
            .map(|_| ())
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = dest;
        Err(WINDOWS_ONLY.into())
    }
}

// ---------- Démarrage ----------

#[tauri::command]
pub async fn startup_list() -> Result<Vec<StartupItem>, String> {
    #[cfg(windows)]
    {
        let mut out = Vec::new();
        for (hive, label) in [
            (
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "Utilisateur (registre)",
            ),
            (
                r"HKLM\Software\Microsoft\Windows\CurrentVersion\Run",
                "Tous les utilisateurs (registre)",
            ),
        ] {
            let Ok(o) = silent("reg").args(["query", hive]).output() else {
                continue;
            };
            for line in String::from_utf8_lossy(&o.stdout).lines() {
                let line = line.trim();
                if let Some(idx) = line.find("REG_") {
                    let name = line[..idx].trim().to_string();
                    let rest = &line[idx..];
                    let command = rest
                        .split_once(char::is_whitespace)
                        .map(|(_, v)| v.trim().to_string())
                        .unwrap_or_default();
                    if !name.is_empty() {
                        out.push(StartupItem {
                            name,
                            command,
                            location: label.into(),
                        });
                    }
                }
            }
        }
        if let Some(dir) =
            dirs::data_dir().map(|d| d.join(r"Microsoft\Windows\Start Menu\Programs\Startup"))
        {
            if let Ok(entries) = std::fs::read_dir(&dir) {
                for e in entries.flatten() {
                    let p = e.path();
                    if p.extension().is_some_and(|x| x != "ini") {
                        out.push(StartupItem {
                            name: p
                                .file_stem()
                                .map(|s| s.to_string_lossy().into_owned())
                                .unwrap_or_default(),
                            command: p.to_string_lossy().into_owned(),
                            location: "Dossier Démarrage".into(),
                        });
                    }
                }
            }
        }
        Ok(out)
    }
    #[cfg(not(windows))]
    Err(WINDOWS_ONLY.into())
}

// ---------- Alimentation ----------

#[cfg(windows)]
fn is_guid(s: &str) -> bool {
    s.len() == 36 && s.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

#[tauri::command]
pub async fn power_plans() -> Result<Vec<PowerPlan>, String> {
    #[cfg(windows)]
    {
        let o = silent("powercfg")
            .arg("/list")
            .output()
            .map_err(|e| e.to_string())?;
        // Lignes du type « … GUID : 381b4222-…  (Utilisation normale) * » (texte traduit selon la langue).
        let text = String::from_utf8_lossy(&o.stdout).into_owned();
        Ok(text
            .lines()
            .filter_map(|l| {
                let guid = l.split_whitespace().find(|w| is_guid(w))?.to_string();
                let name = l.split_once('(')?.1.rsplit_once(')')?.0.to_string();
                Some(PowerPlan {
                    guid,
                    name,
                    active: l.trim_end().ends_with('*'),
                })
            })
            .collect())
    }
    #[cfg(not(windows))]
    Err(WINDOWS_ONLY.into())
}

#[tauri::command]
pub async fn power_set(guid: String) -> Result<(), String> {
    power_set_sync(guid)
}

pub fn power_set_sync(guid: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        if !is_guid(&guid) {
            return Err("Identifiant de plan invalide".into());
        }
        let ok = silent("powercfg")
            .args(["/setactive", &guid])
            .status()
            .map_err(|e| e.to_string())?;
        if ok.success() {
            Ok(())
        } else {
            Err("Impossible d'activer ce plan".into())
        }
    }
    #[cfg(not(windows))]
    {
        let _ = guid;
        Err(WINDOWS_ONLY.into())
    }
}

/// Ouvre une page des Paramètres Windows (liste fermée).
#[tauri::command]
pub async fn open_windows_settings(page: String) -> Result<(), String> {
    const PAGES: &[&str] = &[
        "windowsupdate",
        "windowsupdate-optionalupdates",
        "startupapps",
        "powersleep",
        "storagesense",
    ];
    if !PAGES.contains(&page.as_str()) {
        return Err("Page inconnue".into());
    }
    #[cfg(windows)]
    {
        tauri_plugin_opener::open_url(format!("ms-settings:{page}"), None::<&str>)
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    Err(WINDOWS_ONLY.into())
}
