//! Mises à jour de pilotes via Windows Update (API COM Microsoft.Update.Session),
//! point de restauration, et liens vers les outils officiels des fabricants
//! de cartes graphiques. La liste des pilotes installés est dans optimize.rs.

use serde::Serialize;

#[derive(Serialize)]
pub struct DriverUpdate {
    /// UpdateID de Windows Update.
    id: String,
    title: String,
    model: String,
    manufacturer: String,
    class: String,
    date: String,
    size: u64,
}

#[derive(Serialize, Default)]
pub struct InstallResult {
    installed: u64,
    failed: u64,
    reboot: bool,
}

#[cfg(windows)]
fn is_update_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// Recherche les pilotes proposés par Windows Update (sans les installer).
#[tauri::command]
pub async fn drivers_check_updates() -> Result<Vec<DriverUpdate>, String> {
    #[cfg(windows)]
    {
        use crate::optimize::{jstr, json_list, powershell};
        tauri::async_runtime::spawn_blocking(|| {
            let json = powershell(
                "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='Stop'; \
                 $s=New-Object -ComObject Microsoft.Update.Session; $s.ClientApplicationID='EssentialsApp'; \
                 $r=$s.CreateUpdateSearcher().Search(\"IsInstalled=0 and Type='Driver'\"); \
                 $o=@(foreach ($u in $r.Updates) { [pscustomobject]@{ id=[string]$u.Identity.UpdateID; title=[string]$u.Title; \
                   model=[string]$u.DriverModel; manufacturer=[string]$u.DriverManufacturer; class=[string]$u.DriverClass; \
                   date=$(if ($u.DriverVerDate) { ([datetime]$u.DriverVerDate).ToString('yyyy-MM-dd') } else { '' }); \
                   size=[int64]$u.MaxDownloadSize } }); \
                 ConvertTo-Json -InputObject $o -Compress",
            )
            .map_err(|e| {
                if e.is_empty() {
                    "Windows Update ne répond pas.".to_string()
                } else {
                    format!("Windows Update ne répond pas : {}", e.lines().next().unwrap_or(""))
                }
            })?;
            Ok(json_list(&json)?
                .iter()
                .map(|x| DriverUpdate {
                    id: jstr(x, "id"),
                    title: jstr(x, "title"),
                    model: jstr(x, "model"),
                    manufacturer: jstr(x, "manufacturer"),
                    class: jstr(x, "class"),
                    date: jstr(x, "date"),
                    size: x.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
                })
                .filter(|u| !u.id.is_empty())
                .collect())
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    Err(crate::optimize::WINDOWS_ONLY.into())
}

/// Télécharge et installe les mises à jour de pilotes choisies (administrateur).
#[tauri::command]
pub async fn drivers_install_updates(ids: Vec<String>) -> Result<InstallResult, String> {
    #[cfg(windows)]
    {
        use crate::optimize::{powershell_elevated, ps_quote, read_result_file, temp_result_file};
        if ids.is_empty() || ids.len() > 200 || !ids.iter().all(|i| is_update_id(i)) {
            return Err("Liste de mises à jour invalide".into());
        }
        tauri::async_runtime::spawn_blocking(move || {
            let out = temp_result_file("drivers-install");
            let list = ids.iter().map(|i| ps_quote(i)).collect::<Vec<_>>().join(",");
            let script = format!(
                "$ErrorActionPreference='Stop'\n\
                 $res=@{{installed=0;failed=0;reboot=$false}}\n\
                 try {{\n\
                   $ids=@({list})\n\
                   $s=New-Object -ComObject Microsoft.Update.Session; $s.ClientApplicationID='EssentialsApp'\n\
                   $r=$s.CreateUpdateSearcher().Search(\"IsInstalled=0 and Type='Driver'\")\n\
                   $c=New-Object -ComObject Microsoft.Update.UpdateColl\n\
                   foreach ($u in $r.Updates) {{ if ($ids -contains [string]$u.Identity.UpdateID) {{ if (-not $u.EulaAccepted) {{ $u.AcceptEula() }}; [void]$c.Add($u) }} }}\n\
                   if ($c.Count -gt 0) {{\n\
                     $d=$s.CreateUpdateDownloader(); $d.Updates=$c; [void]$d.Download()\n\
                     $i=$s.CreateUpdateInstaller(); $i.Updates=$c; $x=$i.Install()\n\
                     for ($k=0; $k -lt $c.Count; $k++) {{ $rc=$x.GetUpdateResult($k).ResultCode; if ($rc -eq 2 -or $rc -eq 3) {{ $res.installed++ }} else {{ $res.failed++ }} }}\n\
                     $res.reboot=[bool]$x.RebootRequired\n\
                   }}\n\
                 }} catch {{ $res.error=$_.Exception.Message }}\n\
                 $res | ConvertTo-Json -Compress | Set-Content -Encoding UTF8 -LiteralPath {}\n",
                ps_quote(&out.to_string_lossy())
            );
            powershell_elevated(&script)?;
            let text = read_result_file(&out).ok_or("L'installation n'a pas abouti.")?;
            let v: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
            if let Some(e) = v.get("error").and_then(|e| e.as_str()) {
                return Err(format!("Windows Update : {e}"));
            }
            Ok(InstallResult {
                installed: v.get("installed").and_then(|x| x.as_u64()).unwrap_or(0),
                failed: v.get("failed").and_then(|x| x.as_u64()).unwrap_or(0),
                reboot: v.get("reboot").and_then(|x| x.as_bool()).unwrap_or(false),
            })
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = ids;
        Err(crate::optimize::WINDOWS_ONLY.into())
    }
}

/// Crée un point de restauration système (administrateur).
/// Renvoie "ok", ou "limit" si Windows en a déjà créé un aujourd'hui.
#[tauri::command]
pub async fn drivers_restore_point() -> Result<String, String> {
    #[cfg(windows)]
    {
        use crate::optimize::{powershell_elevated, ps_quote, read_result_file, temp_result_file};
        tauri::async_runtime::spawn_blocking(|| {
            let out = temp_result_file("restore-point");
            let script = format!(
                "$r = $( try {{ \
                   Checkpoint-Computer -Description 'EssentialsApp - avant mise a jour des pilotes' -RestorePointType MODIFY_DEVICE_DRIVERS -WarningVariable w -WarningAction SilentlyContinue -ErrorAction Stop; \
                   if ($w) {{ 'limit' }} else {{ 'ok' }} \
                 }} catch {{ \
                   try {{ Enable-ComputerRestore -Drive \"$env:SystemDrive\\\" -ErrorAction Stop; \
                     Checkpoint-Computer -Description 'EssentialsApp - avant mise a jour des pilotes' -RestorePointType MODIFY_DEVICE_DRIVERS -ErrorAction Stop; 'enabled' }} \
                   catch {{ 'error:' + $_.Exception.Message }} \
                 }} )\n\
                 Set-Content -Encoding UTF8 -LiteralPath {} -Value $r\n",
                ps_quote(&out.to_string_lossy())
            );
            powershell_elevated(&script)?;
            let r = read_result_file(&out).ok_or("Le point de restauration n'a pas été créé.")?;
            match r.strip_prefix("error:") {
                Some(e) => Err(format!("Point de restauration impossible : {}", e.trim())),
                None => Ok(r),
            }
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    Err(crate::optimize::WINDOWS_ONLY.into())
}

/// Ouvre la page officielle de l'outil de pilotes d'un fabricant (liste fermée).
#[tauri::command]
pub async fn drivers_open_vendor(vendor: String) -> Result<(), String> {
    let url = match vendor.as_str() {
        "nvidia" => "https://www.nvidia.com/fr-fr/software/nvidia-app/",
        "amd" => "https://www.amd.com/fr/support/download/drivers.html",
        "intel" => "https://www.intel.fr/content/www/fr/fr/support/detect.html",
        _ => return Err("Fabricant inconnu".into()),
    };
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}
