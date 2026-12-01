//! Optimisation Windows : pilotes, programmes au démarrage, plans
//! d'alimentation. Sur macOS / Linux ces commandes renvoient une erreur claire.
//!
//! Les fonctions d'aide (PowerShell caché, PowerShell administrateur…) sont
//! partagées avec `cleaner`, `drivers` et `startup`.

use serde::Serialize;
#[cfg(windows)]
use std::process::Command;

#[derive(Serialize)]
pub struct Driver {
    name: String,
    version: String,
    date: String,
    manufacturer: String,
    /// Éditeur du pilote (« Microsoft » = pilote fourni avec Windows).
    provider: String,
    class: String,
    device_id: String,
    /// Code d'erreur du Gestionnaire de périphériques (0 = fonctionne).
    error_code: i64,
}

#[derive(Serialize)]
pub struct PowerPlan {
    guid: String,
    name: String,
    active: bool,
}

#[cfg(not(windows))]
pub(crate) const WINDOWS_ONLY: &str = "Disponible uniquement sur Windows.";

/// Lance une commande sans ouvrir de fenêtre de console.
#[cfg(windows)]
pub(crate) fn silent(program: &str) -> Command {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut c = Command::new(program);
    c.creation_flags(CREATE_NO_WINDOW);
    c
}

#[cfg(windows)]
pub(crate) fn powershell(script: &str) -> Result<String, String> {
    let out = silent("powershell")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Lance `script` dans un PowerShell administrateur (Windows affiche sa
/// demande d'autorisation) et attend la fin. Le script est passé encodé
/// (-EncodedCommand) : aucun souci de guillemets.
#[cfg(windows)]
pub(crate) fn powershell_elevated(script: &str) -> Result<(), String> {
    use base64::Engine;
    let utf16: Vec<u8> = script.encode_utf16().flat_map(|c| c.to_le_bytes()).collect();
    let enc = base64::engine::general_purpose::STANDARD.encode(utf16);
    let outer = format!(
        "$ErrorActionPreference='Stop'; \
         $p = Start-Process powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden \
         -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','{enc}'; \
         exit $p.ExitCode"
    );
    let out = silent("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &outer])
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        return Ok(());
    }
    let err = String::from_utf8_lossy(&out.stderr).to_lowercase();
    if err.contains("annul") || err.contains("cancel") {
        Err("Autorisation refusée : Windows n'a rien changé.".into())
    } else {
        Err("L'opération administrateur n'a pas abouti.".into())
    }
}

/// L'app tourne-t-elle déjà en administrateur ?
#[cfg(windows)]
pub(crate) fn is_elevated() -> bool {
    unsafe { windows_sys::Win32::UI::Shell::IsUserAnAdmin() != 0 }
}

/// Fichier temporaire où un script administrateur écrit son résultat.
#[cfg(windows)]
pub(crate) fn temp_result_file(tag: &str) -> std::path::PathBuf {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    std::env::temp_dir().join(format!("essentials-{tag}-{}-{ts}.txt", std::process::id()))
}

/// Lit (puis supprime) un fichier résultat écrit par PowerShell (UTF-8, BOM possible).
#[cfg(windows)]
pub(crate) fn read_result_file(path: &std::path::Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    let _ = std::fs::remove_file(path);
    let s = String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').trim().to_string();
    (!s.is_empty()).then_some(s)
}

/// Littéral PowerShell entre apostrophes.
#[cfg(windows)]
pub(crate) fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// Tableau JSON (ou objet seul) renvoyé par ConvertTo-Json -> liste.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn json_list(text: &str) -> Result<Vec<serde_json::Value>, String> {
    let t = text.trim();
    if t.is_empty() {
        return Ok(Vec::new());
    }
    let v: serde_json::Value = serde_json::from_str(t).map_err(|e| e.to_string())?;
    Ok(match v {
        serde_json::Value::Array(a) => a,
        serde_json::Value::Null => Vec::new(),
        other => vec![other],
    })
}

#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn jstr(x: &serde_json::Value, k: &str) -> String {
    x.get(k).and_then(|v| v.as_str()).unwrap_or("").trim().to_string()
}

// ---------- Pilotes ----------

#[tauri::command]
pub async fn drivers_list() -> Result<Vec<Driver>, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(|| {
            // Pilotes signés + périphériques en erreur (dont ceux sans pilote, code 28).
            let json = powershell(
                "[Console]::OutputEncoding=[Text.Encoding]::UTF8; \
                 $err=@{}; Get-CimInstance Win32_PnPEntity | Where-Object { $_.ConfigManagerErrorCode -ne 0 } | \
                   ForEach-Object { $err[[string]$_.PNPDeviceID]=$_ }; \
                 $seen=@{}; \
                 $o=@(Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceName } | ForEach-Object { \
                   $id=[string]$_.DeviceID; $seen[$id]=1; $e=$err[$id]; \
                   [pscustomobject]@{ name=[string]$_.DeviceName; version=[string]$_.DriverVersion; \
                     date=$(if ($_.DriverDate) { $_.DriverDate.ToString('yyyy-MM-dd') } else { '' }); \
                     manufacturer=[string]$_.Manufacturer; provider=[string]$_.DriverProviderName; \
                     class=[string]$_.DeviceClass; device_id=$id; \
                     error_code=$(if ($e) { [int]$e.ConfigManagerErrorCode } else { 0 }) } }); \
                 $o += @($err.Values | Where-Object { -not $seen[[string]$_.PNPDeviceID] } | ForEach-Object { \
                   [pscustomobject]@{ name=[string]$_.Name; version=''; date=''; manufacturer=[string]$_.Manufacturer; \
                     provider=''; class=[string]$_.PNPClass; device_id=[string]$_.PNPDeviceID; \
                     error_code=[int]$_.ConfigManagerErrorCode } }); \
                 ConvertTo-Json -InputObject $o -Compress",
            )?;
            let mut list: Vec<Driver> = json_list(&json)?
                .iter()
                .map(|x| Driver {
                    name: Some(jstr(x, "name")).filter(|n| !n.is_empty()).unwrap_or_else(|| "Périphérique inconnu".into()),
                    version: jstr(x, "version"),
                    date: jstr(x, "date"),
                    manufacturer: jstr(x, "manufacturer"),
                    provider: jstr(x, "provider"),
                    class: jstr(x, "class"),
                    device_id: jstr(x, "device_id"),
                    error_code: x.get("error_code").and_then(|v| v.as_i64()).unwrap_or(0),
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

// ---------- Démarrage (voir startup.rs) ----------

#[tauri::command]
pub async fn startup_list() -> Result<Vec<crate::startup::StartupItem>, String> {
    tauri::async_runtime::spawn_blocking(crate::startup::list)
        .await
        .map_err(|e| e.to_string())?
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
        tauri::async_runtime::spawn_blocking(|| {
            let o = silent("powercfg").arg("/list").output().map_err(|e| e.to_string())?;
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
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    Err(WINDOWS_ONLY.into())
}

#[tauri::command]
pub async fn power_set(guid: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || power_set_sync(guid))
        .await
        .map_err(|e| e.to_string())?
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
