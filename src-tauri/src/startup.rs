//! Programmes lancés au démarrage de Windows : liste (nom lisible, éditeur,
//! impact estimé) et activation / désactivation.
//!
//! Même mécanisme que le Gestionnaire des tâches : on ne supprime rien, on
//! écrit dans `…\Explorer\StartupApproved\{Run,Run32,StartupFolder}` une valeur
//! binaire de 12 octets dont le premier vaut 0x02 (activé) ou 0x03 (désactivé,
//! suivi de la date). Réactiver remet exactement l'état d'origine.

use serde::Serialize;

#[derive(Serialize, Clone, Debug)]
pub struct StartupItem {
    /// « source|nom » : identifiant à renvoyer à `startup_set`.
    id: String,
    /// Nom lisible (ressources de l'exe, sinon nom de l'entrée).
    name: String,
    /// Nom de l'entrée dans le registre / du raccourci.
    entry: String,
    publisher: String,
    command: String,
    /// Exécutable (ou raccourci) : sert pour l'icône.
    path: String,
    enabled: bool,
    /// "high" | "medium" | "low" | "unknown" (estimation).
    impact: &'static str,
    size: u64,
    /// Pour tous les utilisateurs (changer demande l'autorisation administrateur).
    all_users: bool,
}

/// Impact estimé : apps lourdes connues, sinon taille de l'exécutable.
#[cfg_attr(not(windows), allow(dead_code))]
fn impact(name: &str, path: &str, size: u64) -> &'static str {
    const HEAVY: &[&str] = &[
        "teams", "onedrive", "steam", "epicgames", "epic games", "discord", "spotify", "adobe", "creative cloud",
        "battle.net", "riotclient", "riot client", "eadesktop", "ea desktop", "origin", "dropbox", "googledrive",
        "google drive", "icloud", "skype", "zoom", "ubisoft", "galaxyclient", "opera", "msedge", "chrome", "outlook",
        "wallpaper engine", "corsair", "icue", "razer", "armoury", "logitech g hub", "lghub",
    ];
    let hay = format!("{} {}", name.to_lowercase(), path.to_lowercase());
    if HEAVY.iter().any(|h| hay.contains(h)) || size > 60 * 1024 * 1024 {
        "high"
    } else if size > 6 * 1024 * 1024 {
        "medium"
    } else if size > 0 {
        "low"
    } else {
        "unknown"
    }
}

/// Exécutable au début d'une ligne de commande (guillemets, %VAR%, .exe).
#[cfg_attr(not(windows), allow(dead_code))]
fn exe_from_command(cmd: &str) -> String {
    let c = crate::exeicon::expand_env(cmd.trim());
    let exe = if let Some(rest) = c.strip_prefix('"') {
        rest.split('"').next().unwrap_or("").to_string()
    } else if let Some(i) = c.to_ascii_lowercase().find(".exe") {
        c[..i + 4].to_string()
    } else {
        c.split_whitespace().next().unwrap_or("").to_string()
    };
    #[cfg(windows)]
    if !exe.is_empty() && !exe.contains('\\') {
        if let Ok(root) = std::env::var("SystemRoot") {
            let p = std::path::Path::new(&root).join("System32").join(&exe);
            if p.is_file() {
                return p.to_string_lossy().into_owned();
            }
        }
    }
    exe
}

#[cfg(not(windows))]
pub fn list() -> Result<Vec<StartupItem>, String> {
    Err(crate::optimize::WINDOWS_ONLY.into())
}

#[tauri::command]
pub async fn startup_set(id: String, enabled: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || win::set(&id, enabled))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (id, enabled);
        Err(crate::optimize::WINDOWS_ONLY.into())
    }
}

#[cfg(windows)]
pub fn list() -> Result<Vec<StartupItem>, String> {
    win::list()
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::path::PathBuf;
    use windows_sys::Win32::System::Registry::*;

    const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved";

    #[derive(Clone, Copy, PartialEq)]
    enum Kind {
        Reg(HKEY, &'static str),
        Folder(bool), // true = dossier commun (tous les utilisateurs)
    }

    struct Source {
        id: &'static str,
        kind: Kind,
        approved_root: HKEY,
        approved_sub: &'static str,
        all_users: bool,
    }

    fn sources() -> Vec<Source> {
        vec![
            Source {
                id: "hkcu_run",
                kind: Kind::Reg(HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run"),
                approved_root: HKEY_CURRENT_USER,
                approved_sub: "Run",
                all_users: false,
            },
            Source {
                id: "hklm_run",
                kind: Kind::Reg(HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Run"),
                approved_root: HKEY_LOCAL_MACHINE,
                approved_sub: "Run",
                all_users: true,
            },
            Source {
                id: "hklm_run32",
                kind: Kind::Reg(HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run"),
                approved_root: HKEY_LOCAL_MACHINE,
                approved_sub: "Run32",
                all_users: true,
            },
            Source {
                id: "user_folder",
                kind: Kind::Folder(false),
                approved_root: HKEY_CURRENT_USER,
                approved_sub: "StartupFolder",
                all_users: false,
            },
            Source {
                id: "common_folder",
                kind: Kind::Folder(true),
                approved_root: HKEY_LOCAL_MACHINE,
                approved_sub: "StartupFolder",
                all_users: true,
            },
        ]
    }

    fn folder(common: bool) -> Option<PathBuf> {
        if common {
            std::env::var("ProgramData")
                .ok()
                .map(|p| PathBuf::from(p).join(r"Microsoft\Windows\Start Menu\Programs\StartUp"))
        } else {
            dirs::data_dir().map(|d| d.join(r"Microsoft\Windows\Start Menu\Programs\Startup"))
        }
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Toutes les valeurs d'une clé : (nom, type, données).
    fn values(root: HKEY, key: &str) -> Vec<(String, u32, Vec<u8>)> {
        let mut out = Vec::new();
        unsafe {
            let mut h: HKEY = std::ptr::null_mut();
            if RegOpenKeyExW(root, wide(key).as_ptr(), 0, KEY_READ, &mut h) != 0 {
                return out;
            }
            for i in 0..4096u32 {
                let mut name = vec![0u16; 1024];
                let mut name_len = name.len() as u32;
                let mut data = vec![0u8; 16 * 1024];
                let mut data_len = data.len() as u32;
                let mut kind = 0u32;
                let r = RegEnumValueW(h, i, name.as_mut_ptr(), &mut name_len, std::ptr::null(), &mut kind, data.as_mut_ptr(), &mut data_len);
                if r == 259 {
                    break; // ERROR_NO_MORE_ITEMS
                }
                if r != 0 {
                    continue;
                }
                data.truncate(data_len as usize);
                out.push((String::from_utf16_lossy(&name[..name_len as usize]), kind, data));
            }
            RegCloseKey(h);
        }
        out
    }

    fn reg_text(data: &[u8]) -> String {
        let w: Vec<u16> = data.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        let end = w.iter().position(|&c| c == 0).unwrap_or(w.len());
        String::from_utf16_lossy(&w[..end])
    }

    /// Entrées d'une source : (nom, commande, chemin pour l'icône / la version).
    fn entries(src: &Source) -> Vec<(String, String, String)> {
        match src.kind {
            Kind::Reg(root, key) => values(root, key)
                .into_iter()
                .filter(|(n, k, _)| !n.is_empty() && (*k == REG_SZ || *k == REG_EXPAND_SZ))
                .map(|(n, _, d)| {
                    let cmd = reg_text(&d);
                    let exe = exe_from_command(&cmd);
                    (n, cmd, exe)
                })
                .collect(),
            Kind::Folder(common) => {
                let Some(dir) = folder(common) else { return Vec::new() };
                let Ok(rd) = std::fs::read_dir(&dir) else { return Vec::new() };
                rd.flatten()
                    .filter(|e| e.path().is_file())
                    .filter_map(|e| {
                        let p = e.path();
                        let file = p.file_name()?.to_string_lossy().into_owned();
                        if file.eq_ignore_ascii_case("desktop.ini") {
                            return None;
                        }
                        let target = if file.to_ascii_lowercase().ends_with(".lnk") {
                            std::fs::read(&p)
                                .ok()
                                .and_then(|b| crate::files::lnk_target(&b))
                                .map(|t| t.to_string_lossy().into_owned())
                                .unwrap_or_else(|| p.to_string_lossy().into_owned())
                        } else {
                            p.to_string_lossy().into_owned()
                        };
                        Some((file, p.to_string_lossy().into_owned(), target))
                    })
                    .collect()
            }
        }
    }

    /// État dans StartupApproved : absent = activé ; 1er octet impair = désactivé.
    fn approved(src: &Source) -> std::collections::HashMap<String, bool> {
        values(src.approved_root, &format!(r"{APPROVED}\{}", src.approved_sub))
            .into_iter()
            .filter(|(_, k, d)| *k == REG_BINARY && !d.is_empty())
            .map(|(n, _, d)| (n.to_lowercase(), d[0] & 1 == 0))
            .collect()
    }

    pub fn list() -> Result<Vec<StartupItem>, String> {
        let mut out = Vec::new();
        for src in sources() {
            let states = approved(&src);
            for (entry, command, exe) in entries(&src) {
                let enabled = states.get(&entry.to_lowercase()).copied().unwrap_or(true);
                let size = std::fs::metadata(&exe).map(|m| m.len()).unwrap_or(0);
                let info = if exe.to_ascii_lowercase().ends_with(".exe") {
                    crate::exeicon::version_info(&exe)
                } else {
                    Default::default()
                };
                let base = entry.trim_end_matches(".lnk").trim_end_matches(".LNK").to_string();
                let name = info.display_name().unwrap_or_else(|| base.clone());
                // Icône : l'exe, sinon le raccourci lui-même.
                let icon_path = if std::path::Path::new(&exe).is_file() {
                    exe.clone()
                } else if matches!(src.kind, Kind::Folder(_)) {
                    command.clone()
                } else {
                    exe.clone()
                };
                out.push(StartupItem {
                    id: format!("{}|{}", src.id, entry),
                    impact: impact(&name, &exe, size),
                    name,
                    entry: base,
                    publisher: info.company.unwrap_or_default(),
                    command,
                    path: icon_path,
                    enabled,
                    size,
                    all_users: src.all_users,
                });
            }
        }
        out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(out)
    }

    fn approved_bytes(enabled: bool) -> Vec<u8> {
        let mut v = vec![0u8; 12];
        if enabled {
            v[0] = 0x02;
        } else {
            v[0] = 0x03;
            // Date de désactivation (FILETIME), comme le Gestionnaire des tâches.
            let secs = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos() / 100)
                .unwrap_or(0) as u64;
            let ft = secs + 116_444_736_000_000_000;
            v[4..12].copy_from_slice(&ft.to_le_bytes());
        }
        v
    }

    fn write_binary(root: HKEY, key: &str, name: &str, data: &[u8]) -> u32 {
        // Crée la sous-clé si elle n'existe pas encore.
        unsafe { RegSetKeyValueW(root, wide(key).as_ptr(), wide(name).as_ptr(), REG_BINARY, data.as_ptr() as *const _, data.len() as u32) }
    }

    pub fn set(id: &str, enabled: bool) -> Result<(), String> {
        let (src_id, entry) = id.split_once('|').ok_or("Programme inconnu")?;
        let src = sources().into_iter().find(|s| s.id == src_id).ok_or("Programme inconnu")?;
        // Seulement une entrée qui existe vraiment dans cette source.
        if !entries(&src).iter().any(|(n, _, _)| n == entry) {
            return Err("Ce programme n'est plus dans la liste de démarrage.".into());
        }
        let key = format!(r"{APPROVED}\{}", src.approved_sub);
        let data = approved_bytes(enabled);
        match write_binary(src.approved_root, &key, entry, &data) {
            0 => Ok(()),
            5 if src.approved_root == HKEY_LOCAL_MACHINE => {
                // Accès refusé : programme pour tous les utilisateurs -> reg.exe en administrateur.
                if entry.contains('"') {
                    return Err("Nom de programme non pris en charge.".into());
                }
                let hex: String = data.iter().map(|b| format!("{b:02X}")).collect();
                let q = crate::optimize::ps_quote;
                let script = format!(
                    "& reg.exe add {} /v {} /t REG_BINARY /d {hex} /f | Out-Null; exit $LASTEXITCODE",
                    q(&format!(r"HKLM\{key}")),
                    q(entry)
                );
                crate::optimize::powershell_elevated(&script)
            }
            e => Err(format!("Impossible de modifier ce programme (erreur {e}).")),
        }
    }
}
