//! Apps et jeux à proposer dans l'éditeur de setups, pour ne pas avoir à
//! chercher l'exécutable à la main :
//! - jeux installés : Steam, Epic Games, Riot (Valorant, League of Legends),
//!   Xbox / Microsoft Store, GOG Galaxy, Ubisoft Connect ;
//! - apps lancées récemment (historique « UserAssist » de Windows) ;
//! - toutes les apps du menu Démarrer.

use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Debug)]
pub struct Launchable {
    name: String,
    /// Programme, raccourci ou lien (steam://…) à lancer.
    path: String,
    args: String,
    /// Nom du processus de la fenêtre (pour la placer), deviné si possible.
    process: String,
    /// « Steam », « Epic », « Riot », « Récent », « Menu Démarrer ».
    source: String,
    /// Image (jaquette Steam) si disponible.
    image: String,
    /// Dernière utilisation (secondes Unix), pour les apps récentes.
    last_used: u64,
    /// Jaquette portrait 600×900 (bibliothèque de jeux), si connue.
    cover: String,
    /// Grande image de fond 1920×620, si connue.
    hero: String,
    /// Logo du jeu (PNG transparent), si connu.
    logo: String,
    /// Dossier d'installation, si connu (« Ouvrir l'emplacement »).
    dir: String,
    /// Identifiant Steam du jeu (vide pour les autres boutiques).
    appid: String,
}

fn item(name: &str, path: String, args: &str, process: String, source: &str) -> Launchable {
    Launchable {
        name: name.to_string(),
        path,
        args: args.to_string(),
        process,
        source: source.to_string(),
        image: String::new(),
        last_used: 0,
        cover: String::new(),
        hero: String::new(),
        logo: String::new(),
        dir: String::new(),
        appid: String::new(),
    }
}

/// Images Steam d'un jeu (CDN public) : bannière, jaquette, fond, logo.
fn with_steam_art(mut g: Launchable, id: &str) -> Launchable {
    let base = format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}");
    g.image = format!("{base}/header.jpg");
    g.cover = format!("{base}/library_600x900.jpg");
    g.hero = format!("{base}/library_hero.jpg");
    g.logo = format!("{base}/logo.png");
    g.appid = id.to_string();
    g
}

/// Exécutables à ignorer quand on devine celui d'un jeu.
fn noise(name: &str) -> bool {
    let n = name.to_lowercase();
    ["crash", "unins", "setup", "redist", "vc_", "vcredist", "dxsetup", "prereq", "easyanticheat", "beservice", "battleye", "helper", "report", "updater", "launcherpatcher", "dotnet", "directx", "uninstall", "install"]
        .iter()
        .any(|w| n.contains(w))
}

/// Le plus gros .exe d'un dossier de jeu (jusqu'à 4 niveaux), hors utilitaires.
fn guess_exe(dir: &Path) -> Option<String> {
    let mut best: Option<(u64, String)> = None;
    let mut stack = vec![(dir.to_path_buf(), 0u8)];
    let mut seen = 0;
    while let Some((d, depth)) = stack.pop() {
        let Ok(read) = std::fs::read_dir(&d) else { continue };
        for e in read.flatten() {
            seen += 1;
            if seen > 4000 {
                break;
            }
            let p = e.path();
            if p.is_dir() {
                if depth < 4 {
                    stack.push((p, depth + 1));
                }
            } else if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")) {
                let name = e.file_name().to_string_lossy().into_owned();
                if noise(&name) {
                    continue;
                }
                let size = e.metadata().map(|m| m.len()).unwrap_or(0);
                if best.as_ref().is_none_or(|(s, _)| size > *s) {
                    best = Some((size, name));
                }
            }
        }
    }
    best.map(|(_, n)| n)
}

/// Valeur d'une ligne « "clé"   "valeur" » des fichiers .vdf / .acf de Steam.
fn vdf_values<'a>(text: &'a str, key: &str) -> Vec<String> {
    let needle = format!("\"{key}\"");
    text.lines()
        .filter_map(|l| {
            let l = l.trim();
            let rest = l.strip_prefix(&needle)?.trim();
            Some(rest.trim_matches('"').replace("\\\\", "\\"))
        })
        .collect()
}

fn steam_root() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        if let Some(p) = reg::get_string(reg::HKCU, "Software\\Valve\\Steam", "SteamPath") {
            return Some(PathBuf::from(p.replace('/', "\\")));
        }
        let p = PathBuf::from("C:\\Program Files (x86)\\Steam");
        p.is_dir().then_some(p)
    }
    #[cfg(not(windows))]
    {
        let home = dirs::home_dir()?;
        [".steam/steam", ".local/share/Steam", "Library/Application Support/Steam"]
            .iter()
            .map(|s| home.join(s))
            .find(|p| p.is_dir())
    }
}

fn steam_games() -> Vec<Launchable> {
    let Some(root) = steam_root() else { return vec![] };
    let mut libs = vec![root.clone()];
    if let Ok(t) = std::fs::read_to_string(root.join("steamapps").join("libraryfolders.vdf")) {
        libs.extend(vdf_values(&t, "path").into_iter().map(PathBuf::from));
    }
    // La même bibliothèque peut être écrite de plusieurs façons
    // (« c:/program files (x86)/steam » et « C:\\Program Files (x86)\\Steam ») :
    // on compare les chemins réels pour ne pas lire deux fois les mêmes jeux.
    let key = |p: &PathBuf| {
        std::fs::canonicalize(p)
            .unwrap_or_else(|_| p.clone())
            .to_string_lossy()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase()
    };
    let mut seen = std::collections::HashSet::new();
    libs.retain(|l| seen.insert(key(l)));
    let mut out = Vec::new();
    for lib in libs {
        let apps = lib.join("steamapps");
        let Ok(read) = std::fs::read_dir(&apps) else { continue };
        for e in read.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if !n.starts_with("appmanifest_") {
                continue;
            }
            let Ok(t) = std::fs::read_to_string(e.path()) else { continue };
            let (Some(id), Some(name)) = (vdf_values(&t, "appid").into_iter().next(), vdf_values(&t, "name").into_iter().next()) else { continue };
            let low = name.to_lowercase();
            if ["redistributable", "steamworks", "proton", "steam linux runtime", "dedicated server"].iter().any(|w| low.contains(w)) {
                continue;
            }
            let dir = vdf_values(&t, "installdir").into_iter().next().map(|d| apps.join("common").join(d));
            let process = dir.as_deref().and_then(guess_exe).unwrap_or_default();
            let mut g = with_steam_art(item(&name, format!("steam://rungameid/{id}"), "", process, "Steam"), &id);
            g.dir = dir.map(|d| d.to_string_lossy().into_owned()).unwrap_or_default();
            out.push(g);
        }
    }
    out
}

fn epic_games() -> Vec<Launchable> {
    #[cfg(windows)]
    {
        let dir = PathBuf::from("C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests");
        let Ok(read) = std::fs::read_dir(dir) else { return vec![] };
        read.flatten()
            .filter(|e| e.path().extension().is_some_and(|x| x == "item"))
            .filter_map(|e| {
                let j: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(e.path()).ok()?).ok()?;
                let name = j["DisplayName"].as_str()?;
                let (ns, item_id, app) = (j["CatalogNamespace"].as_str()?, j["CatalogItemId"].as_str()?, j["AppName"].as_str()?);
                let exe = j["LaunchExecutable"].as_str().unwrap_or("");
                let process = Path::new(exe).file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default();
                let mut g = item(name, format!("com.epicgames.launcher://apps/{ns}%3A{item_id}%3A{app}?action=launch&silent=true"), "", process, "Epic");
                g.dir = j["InstallLocation"].as_str().unwrap_or("").to_string();
                Some(g)
            })
            .collect()
    }
    #[cfg(not(windows))]
    vec![]
}

fn riot_games() -> Vec<Launchable> {
    #[cfg(windows)]
    {
        // Chemin du client Riot écrit par l'installateur.
        let client = std::fs::read_to_string("C:\\ProgramData\\Riot Games\\RiotClientInstalls.json")
            .ok()
            .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
            .and_then(|j| j["rc_default"].as_str().or(j["rc_live"].as_str()).map(str::to_string))
            .unwrap_or_else(|| "C:\\Riot Games\\Riot Client\\RiotClientServices.exe".into());
        if !Path::new(&client).is_file() {
            return vec![];
        }
        let meta = Path::new("C:\\ProgramData\\Riot Games\\Metadata");
        let mut out = Vec::new();
        for (product, name, process) in [
            ("valorant", "VALORANT", "VALORANT-Win64-Shipping.exe"),
            ("league_of_legends", "League of Legends", "League of Legends.exe"),
            ("bacon", "Legends of Runeterra", "LoR.exe"),
        ] {
            if meta.join(format!("{product}.live")).is_dir() {
                out.push(item(name, client.clone(), &format!("--launch-product={product} --launch-patchline=live"), process.into(), "Riot"));
            }
        }
        out
    }
    #[cfg(not(windows))]
    vec![]
}

/// Attribut XML simple : `<Identity Name="…"` → valeur de Name.
#[allow(dead_code)]
fn xml_attr(xml: &str, tag: &str, attr: &str) -> Option<String> {
    // La balise exacte (pas « <Applications » quand on cherche « <Application »).
    let open = format!("<{tag}");
    let start = xml.match_indices(&open).map(|(i, _)| i).find(|&i| {
        xml[i + open.len()..].chars().next().is_some_and(|c| c.is_whitespace() || c == '>' || c == '/')
    })?;
    let rest = &xml[start..];
    let end = rest.find('>')?;
    let el = &rest[..end];
    let a = el.find(&format!("{attr}=\""))? + attr.len() + 2;
    let v = &el[a..];
    Some(v[..v.find('"')?].to_string())
}

/// Jeux Xbox / Microsoft Store installés dans les dossiers « XboxGames ».
fn xbox_games() -> Vec<Launchable> {
    #[cfg(windows)]
    {
        let packages = reg::subkeys(reg::HKCU, "Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages");
        let mut out = Vec::new();
        for letter in b'C'..=b'Z' {
            let root = PathBuf::from(format!("{}:\\XboxGames", letter as char));
            let Ok(read) = std::fs::read_dir(&root) else { continue };
            for e in read.flatten() {
                let content = e.path().join("Content");
                let Ok(manifest) = std::fs::read_to_string(content.join("appxmanifest.xml")) else { continue };
                let (Some(name), Some(app)) = (xml_attr(&manifest, "Identity", "Name"), xml_attr(&manifest, "Application", "Id")) else { continue };
                // Nom de famille du paquet = Nom + « _ » + identifiant de l'éditeur (fin du nom complet).
                let Some(full) = packages.iter().find(|p| p.starts_with(&format!("{name}_"))) else { continue };
                let Some(publisher) = full.rsplit("__").next() else { continue };
                let process = std::fs::read_to_string(content.join("MicrosoftGame.config"))
                    .ok()
                    .and_then(|c| xml_attr(&c, "Executable", "Name"))
                    .map(|n| n.rsplit(['\\', '/']).next().unwrap_or(&n).to_string())
                    .unwrap_or_default();
                let title = e.file_name().to_string_lossy().into_owned();
                let mut g = item(&title, "%SystemRoot%\\explorer.exe".into(), &format!("shell:AppsFolder\\{name}_{publisher}!{app}"), process, "Xbox");
                g.dir = content.to_string_lossy().into_owned();
                out.push(g);
            }
        }
        out
    }
    #[cfg(not(windows))]
    vec![]
}

/// Jeux GOG Galaxy (registre) : lancés directement.
fn gog_games() -> Vec<Launchable> {
    #[cfg(windows)]
    {
        let base = "SOFTWARE\\WOW6432Node\\GOG.com\\Games";
        reg::subkeys(reg::HKLM, base)
            .into_iter()
            .filter_map(|id| {
                let k = format!("{base}\\{id}");
                let name = reg::get_string(reg::HKLM, &k, "gameName")?;
                let exe = reg::get_string(reg::HKLM, &k, "exe")?;
                let process = Path::new(&exe).file_name()?.to_string_lossy().into_owned();
                let dir = reg::get_string(reg::HKLM, &k, "path").unwrap_or_default();
                let mut g = item(&name, exe, "", process, "GOG");
                g.dir = dir;
                Some(g)
            })
            .collect()
    }
    #[cfg(not(windows))]
    vec![]
}

/// Jeux Ubisoft Connect (registre) : lancés par uplay://.
fn ubisoft_games() -> Vec<Launchable> {
    #[cfg(windows)]
    {
        let base = "SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs";
        reg::subkeys(reg::HKLM, base)
            .into_iter()
            .filter_map(|id| {
                let dir = reg::get_string(reg::HKLM, &format!("{base}\\{id}"), "InstallDir")?;
                let p = PathBuf::from(dir.replace('/', "\\"));
                let name = p.components().next_back()?.as_os_str().to_string_lossy().into_owned();
                let process = guess_exe(&p).unwrap_or_default();
                let mut g = item(&name, format!("uplay://launch/{id}/0"), "", process, "Ubisoft");
                g.dir = p.to_string_lossy().into_owned();
                Some(g)
            })
            .collect()
    }
    #[cfg(not(windows))]
    vec![]
}

/// Jeux installés (Steam, Epic, Riot, Xbox, GOG, Ubisoft), triés par nom.
#[tauri::command]
pub async fn games_list() -> Vec<Launchable> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut v = [steam_games(), epic_games(), riot_games(), xbox_games(), gog_games(), ubisoft_games()].concat();
        // Un jeu peut être vu deux fois (même appli Steam, ou même jeu sur deux
        // boutiques) : on ne garde que la première occurrence de chaque nom.
        let norm = |n: &str| n.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect::<String>();
        let mut seen = std::collections::HashSet::new();
        v.retain(|g| seen.insert(norm(&g.name)) && seen.insert(format!("{}|{}", g.path.to_lowercase(), g.args)));
        v.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        v
    })
    .await
    .unwrap_or_default()
}

// ------------------------------------------------------------------ Windows

#[cfg(windows)]
mod reg {
    use windows_sys::Win32::System::Registry::*;
    pub const HKCU: HKEY = HKEY_CURRENT_USER;
    pub const HKLM: HKEY = HKEY_LOCAL_MACHINE;

    /// Noms des sous-clés d'une clé.
    pub fn subkeys(root: HKEY, key: &str) -> Vec<String> {
        let mut out = Vec::new();
        unsafe {
            let mut h: HKEY = std::ptr::null_mut();
            if RegOpenKeyExW(root, wide(key).as_ptr(), 0, KEY_READ, &mut h) != 0 {
                return out;
            }
            for i in 0.. {
                let mut name = vec![0u16; 512];
                let mut len = name.len() as u32;
                let r = RegEnumKeyExW(h, i, name.as_mut_ptr(), &mut len, std::ptr::null(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut());
                if r != 0 {
                    break;
                }
                out.push(String::from_utf16_lossy(&name[..len as usize]));
            }
            RegCloseKey(h);
        }
        out
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn get_string(root: HKEY, key: &str, value: &str) -> Option<String> {
        let mut buf = vec![0u16; 1024];
        let mut len = (buf.len() * 2) as u32;
        let r = unsafe { RegGetValueW(root, wide(key).as_ptr(), wide(value).as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), buf.as_mut_ptr() as _, &mut len) };
        if r != 0 {
            return None;
        }
        let n = (len as usize / 2).saturating_sub(1);
        Some(String::from_utf16_lossy(&buf[..n]))
    }

    /// Toutes les valeurs binaires d'une clé : (nom, données).
    pub fn values(root: HKEY, key: &str) -> Vec<(String, Vec<u8>)> {
        let mut out = Vec::new();
        unsafe {
            let mut h: HKEY = std::ptr::null_mut();
            if RegOpenKeyExW(root, wide(key).as_ptr(), 0, KEY_READ, &mut h) != 0 {
                return out;
            }
            for i in 0.. {
                let mut name = vec![0u16; 2048];
                let mut name_len = name.len() as u32;
                let mut data = vec![0u8; 512];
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
                out.push((String::from_utf16_lossy(&name[..name_len as usize]), data));
            }
            RegCloseKey(h);
        }
        out
    }
}

/// ROT13 : Windows brouille ainsi les noms de programmes de UserAssist.
fn rot13(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'a'..='z' => (((c as u8 - b'a' + 13) % 26) + b'a') as char,
            'A'..='Z' => (((c as u8 - b'A' + 13) % 26) + b'A') as char,
            _ => c,
        })
        .collect()
}

/// Remplace les dossiers connus ({GUID}\…) par leur vrai chemin.
#[allow(dead_code)]
fn known_folder(p: &str) -> String {
    let env = |v: &str| std::env::var(v).unwrap_or_default();
    let map = [
        ("{6D809377-6AF0-444B-8957-A3773F02200E}", env("ProgramFiles")),
        ("{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}", env("ProgramFiles(x86)")),
        ("{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}", format!("{}\\System32", env("SystemRoot"))),
        ("{F38BF404-1D43-42F2-9305-67DE0B28FC23}", env("SystemRoot")),
        ("{D65231B0-B2F1-4857-A4CE-A8E7C6EA7D27}", format!("{}\\SysWOW64", env("SystemRoot"))),
        ("{A77F5D77-2E2B-44C3-A6A2-ABA601054A51}", format!("{}\\Microsoft\\Windows\\Start Menu\\Programs", env("APPDATA"))),
        ("{0139D44E-6AFE-49F2-8690-3DAFCAE6FFB8}", format!("{}\\Microsoft\\Windows\\Start Menu\\Programs", env("ProgramData"))),
    ];
    for (guid, real) in map {
        if let Some(rest) = p.strip_prefix(guid) {
            return format!("{real}{rest}");
        }
    }
    p.to_string()
}

/// Apps lancées récemment, de la plus récente à la plus ancienne.
#[tauri::command]
pub async fn apps_recent() -> Vec<Launchable> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(|| {
            let base = "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\UserAssist";
            let mut out: Vec<Launchable> = Vec::new();
            for guid in ["{CEBFF5CD-ACE2-4F4F-9178-9926F41749EA}", "{F4E57C4B-2036-45F0-A9AB-443BCFE33D9F}"] {
                for (name, data) in reg::values(reg::HKCU, &format!("{base}\\{guid}\\Count")) {
                    if data.len() < 68 {
                        continue;
                    }
                    let path = known_folder(&rot13(&name));
                    let lower = path.to_lowercase();
                    if !(lower.ends_with(".exe") || lower.ends_with(".lnk")) || lower.contains("\\windows\\system32\\") || noise(&lower) && !lower.ends_with(".lnk") {
                        continue;
                    }
                    let p = Path::new(&path);
                    if !p.is_file() {
                        continue;
                    }
                    // Date du dernier lancement : FILETIME (100 ns depuis 1601) à l'octet 60.
                    let ft = u64::from_le_bytes(data[60..68].try_into().unwrap());
                    let last = if ft > 116_444_736_000_000_000 { (ft - 116_444_736_000_000_000) / 10_000_000 } else { 0 };
                    if last == 0 {
                        continue;
                    }
                    let target = if lower.ends_with(".lnk") {
                        std::fs::read(p).ok().and_then(|b| crate::files::lnk_target(&b)).unwrap_or_else(|| p.to_path_buf())
                    } else {
                        p.to_path_buf()
                    };
                    let display = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                    let process = target.file_name().map(|s| s.to_string_lossy().into_owned()).filter(|s| s.to_lowercase().ends_with(".exe")).unwrap_or_default();
                    if out.iter().any(|x| x.path.eq_ignore_ascii_case(&path) || (!process.is_empty() && x.process.eq_ignore_ascii_case(&process))) {
                        continue;
                    }
                    let mut it = item(&display, path.clone(), "", process, "Récent");
                    it.last_used = last;
                    out.push(it);
                }
            }
            out.sort_by(|a, b| b.last_used.cmp(&a.last_used));
            out.truncate(60);
            out
        })
        .await
        .unwrap_or_default()
    }
    #[cfg(not(windows))]
    {
        let _ = rot13;
        vec![]
    }
}

/// Toutes les apps du menu Démarrer (raccourcis .lnk), par nom.
#[tauri::command]
pub async fn apps_installed() -> Vec<Launchable> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        let roots: Vec<PathBuf> = ["ProgramData", "APPDATA"]
            .iter()
            .filter_map(|v| std::env::var_os(v))
            .map(|r| PathBuf::from(r).join("Microsoft\\Windows\\Start Menu\\Programs"))
            .collect();
        #[cfg(not(windows))]
        let roots: Vec<PathBuf> = vec![PathBuf::from("/usr/share/applications"), dirs::data_dir().map(|d| d.join("applications")).unwrap_or_default()];
        let mut out: Vec<Launchable> = Vec::new();
        let mut stack: Vec<(PathBuf, u8)> = roots.into_iter().map(|r| (r, 0)).collect();
        while let Some((d, depth)) = stack.pop() {
            let Ok(read) = std::fs::read_dir(&d) else { continue };
            for e in read.flatten() {
                let p = e.path();
                if p.is_dir() {
                    if depth < 3 {
                        stack.push((p, depth + 1));
                    }
                    continue;
                }
                let name = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                let low = name.to_lowercase();
                if noise(&low) || low.contains("readme") || low.contains("documentation") || low.contains("website") {
                    continue;
                }
                #[cfg(windows)]
                {
                    if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")) {
                        continue;
                    }
                    let target = std::fs::read(&p).ok().and_then(|b| crate::files::lnk_target(&b));
                    let process = target.as_ref().and_then(|t| t.file_name()).map(|s| s.to_string_lossy().into_owned()).filter(|s| s.to_lowercase().ends_with(".exe")).unwrap_or_default();
                    out.push(item(&name, p.to_string_lossy().into_owned(), "", process, "Menu Démarrer"));
                }
                #[cfg(not(windows))]
                {
                    if !p.extension().is_some_and(|x| x == "desktop") {
                        continue;
                    }
                    let Ok(t) = std::fs::read_to_string(&p) else { continue };
                    let get = |k: &str| t.lines().find_map(|l| l.strip_prefix(k)).map(str::to_string);
                    if get("NoDisplay=").as_deref() == Some("true") {
                        continue;
                    }
                    let exec = get("Exec=").unwrap_or_default().split_whitespace().next().unwrap_or("").to_string();
                    let display = get("Name=").unwrap_or(name);
                    let process = Path::new(&exec).file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                    out.push(item(&display, exec, "", process, "Applications"));
                }
            }
        }
        out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        out.dedup_by(|a, b| a.name.eq_ignore_ascii_case(&b.name));
        out
    })
    .await
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rot13_and_vdf() {
        assert_eq!(rot13("P:\\Cebtenz Svyrf\\Fcbgvsl.rkr"), "C:\\Program Files\\Spotify.exe");
        let acf = "\"AppState\"\n{\n\t\"appid\"\t\t\"730\"\n\t\"name\"\t\t\"Counter-Strike 2\"\n\t\"installdir\"\t\t\"Counter-Strike Global Offensive\"\n}";
        assert_eq!(vdf_values(acf, "appid"), vec!["730"]);
        assert_eq!(vdf_values(acf, "name"), vec!["Counter-Strike 2"]);
        let lib = "\"0\"\n{\n\t\t\"path\"\t\t\"D:\\\\SteamLibrary\"\n}";
        assert_eq!(vdf_values(lib, "path"), vec!["D:\\SteamLibrary"]);
        assert!(noise("UnityCrashHandler64.exe"));
        assert!(!noise("cs2.exe"));
        let m = r#"<Package><Identity Name="Microsoft.624F8B84B80" Publisher="CN=X" Version="1.0"/><Applications><Application Id="Game" Executable="gamelaunchhelper.exe"></Application></Applications></Package>"#;
        assert_eq!(xml_attr(m, "Identity", "Name").as_deref(), Some("Microsoft.624F8B84B80"));
        assert_eq!(xml_attr(m, "Application", "Id").as_deref(), Some("Game"));
    }
}

#[derive(Serialize)]
pub struct GameArt {
    appid: u64,
    name: String,
    /// Bannière 616×353 (cartes), puis 460×215 en secours.
    capsule: String,
    header: String,
    /// Grande image de fond (1920×620).
    hero: String,
    /// Jaquette portrait 600×900 (bibliothèque de jeux).
    cover: String,
    /// Logo du jeu (PNG transparent).
    logo: String,
}

/// Image d'un jeu d'après son nom, via la recherche de la boutique Steam
/// (fonctionne aussi pour un jeu installé ailleurs s'il existe sur Steam).
#[tauri::command]
pub async fn game_art(term: String) -> Option<GameArt> {
    tauri::async_runtime::spawn_blocking(move || {
        let url = format!(
            "https://store.steampowered.com/api/storesearch/?term={}&l=french&cc=FR",
            term.trim().replace(' ', "%20").replace('&', "%26").replace('#', "%23")
        );
        let client = reqwest::blocking::Client::builder().timeout(std::time::Duration::from_secs(8)).build().ok()?;
        let text = client.get(url).send().ok()?.text().ok()?;
        let j: serde_json::Value = serde_json::from_str(&text).ok()?;
        let first = j["items"].as_array()?.first()?;
        let id = first["id"].as_u64()?;
        Some(art_for(id, first["name"].as_str().unwrap_or("")))
    })
    .await
    .ok()
    .flatten()
}

fn art_for(id: u64, name: &str) -> GameArt {
    let base = format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}");
    GameArt {
        appid: id,
        name: name.to_string(),
        capsule: format!("{base}/capsule_616x353.jpg"),
        header: format!("{base}/header.jpg"),
        hero: format!("{base}/library_hero.jpg"),
        cover: format!("{base}/library_600x900.jpg"),
        logo: format!("{base}/logo.png"),
    }
}

/// Parmi `names` (ex. « cs2.exe »), ceux qui tournent en ce moment.
/// Sert à mesurer le temps de jeu des jeux lancés depuis l'app.
#[tauri::command]
pub async fn process_running(app: tauri::AppHandle, names: Vec<String>) -> Result<Vec<String>, String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        if names.iter().all(|n| n.trim().is_empty()) {
            return Ok(vec![]);
        }
        crate::system::with_system(&app.state::<crate::system::SysState>(), |sys| {
            sys.refresh_processes_specifics(sysinfo::ProcessesToUpdate::All, true, sysinfo::ProcessRefreshKind::nothing());
            let running: std::collections::HashSet<String> = sys.processes().values().map(|p| p.name().to_string_lossy().to_lowercase()).collect();
            names
                .iter()
                .filter(|n| {
                    let low = n.trim().to_lowercase();
                    // « cs2.exe » ou « cs2 » (Linux / macOS n'ont pas d'extension).
                    !low.is_empty() && (running.contains(&low) || running.contains(low.trim_end_matches(".exe")))
                })
                .cloned()
                .collect()
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
