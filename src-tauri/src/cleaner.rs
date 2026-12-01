//! Nettoyeur : fichiers temporaires, caches des navigateurs et des apps,
//! corbeille, anciens téléchargements (option).
//!
//! Sécurité :
//! - le frontend n'envoie jamais de chemin, seulement l'identifiant d'une
//!   catégorie définie ici ;
//! - on ne suit jamais les liens / jonctions ;
//! - chaque catégorie a un âge minimum (fichiers récents laissés en place) ;
//! - un fichier en cours d'utilisation ne peut pas être supprimé : il est
//!   simplement ignoré ;
//! - les documents de l'utilisateur ne sont jamais touchés, sauf la catégorie
//!   « anciens téléchargements », jamais cochée d'office, qui envoie les
//!   fichiers à la corbeille (récupérables).

// Hors Windows, une partie des catégories (corbeille, logos d'apps…) n'existe pas.
#![cfg_attr(not(windows), allow(dead_code))]

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const HOUR: u64 = 3600;
const DAY: u64 = 24 * HOUR;
/// Nombre de plus gros fichiers renvoyés par catégorie (liste détaillée).
const TOP: usize = 12;

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    /// Supprimer les fichiers des dossiers.
    Dirs,
    /// Vider la corbeille (API Windows).
    RecycleBin,
    /// Envoyer à la corbeille les fichiers du dossier (sans sous-dossiers).
    TrashTopLevel,
}

struct Target {
    id: &'static str,
    label: String,
    description: &'static str,
    /// "windows" | "browsers" | "apps" | "optional"
    group: &'static str,
    /// Emoji de secours si l'icône de l'app n'est pas trouvée.
    emoji: &'static str,
    /// Exécutable dont on affiche l'icône (logo du navigateur…).
    app_icon: Option<PathBuf>,
    paths: Vec<PathBuf>,
    min_age: Duration,
    /// Filtre sur le nom de fichier (en minuscules).
    filter: Option<fn(&str) -> bool>,
    kind: Kind,
    /// Le nettoyage complet demande l'autorisation administrateur.
    admin: bool,
    opt_in: bool,
    /// Processus à fermer pour un nettoyage complet (en minuscules).
    processes: &'static [&'static str],
    app_name: &'static str,
    note: Option<&'static str>,
    /// Supprimer aussi les sous-dossiers vidés (caches, temporaires).
    prune_dirs: bool,
}

impl Target {
    fn new(id: &'static str, label: &str, description: &'static str, group: &'static str, emoji: &'static str) -> Self {
        Target {
            id,
            label: label.into(),
            description,
            group,
            emoji,
            app_icon: None,
            paths: Vec::new(),
            min_age: Duration::from_secs(DAY),
            filter: None,
            kind: Kind::Dirs,
            admin: false,
            opt_in: false,
            processes: &[],
            app_name: "",
            note: None,
            prune_dirs: true,
        }
    }
    fn paths(mut self, p: Vec<PathBuf>) -> Self {
        self.paths = p.into_iter().filter(|p| p.is_dir()).collect();
        self
    }
    fn age(mut self, secs: u64) -> Self {
        self.min_age = Duration::from_secs(secs);
        self
    }
    fn icon(mut self, candidates: Vec<PathBuf>) -> Self {
        self.app_icon = candidates.into_iter().find(|p| p.is_file());
        self
    }
    fn app(mut self, name: &'static str, processes: &'static [&'static str]) -> Self {
        self.app_name = name;
        self.processes = processes;
        self
    }
    fn note(mut self, n: &'static str) -> Self {
        self.note = Some(n);
        self
    }
}

// ------------------------------------------------------------------ Cibles

/// Dossiers de cache des navigateurs Chromium / apps Electron sous `root`
/// (profils compris), sans descendre dans les caches trouvés.
fn cache_dirs(root: &Path, names: &[&str], depth: u32) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let Ok(rd) = fs::read_dir(root) else { return out };
    for e in rd.flatten() {
        let p = e.path();
        let Ok(meta) = p.symlink_metadata() else { continue };
        if !meta.is_dir() || is_link(&meta) {
            continue;
        }
        let name = e.file_name().to_string_lossy().to_string();
        if names.iter().any(|n| n.eq_ignore_ascii_case(&name)) {
            out.push(p);
        } else if depth > 0 {
            out.extend(cache_dirs(&p, names, depth - 1));
        }
    }
    out
}

const CHROMIUM_CACHES: &[&str] = &[
    "Cache", "Code Cache", "GPUCache", "ShaderCache", "GrShaderCache", "GraphiteDawnCache", "DawnCache", "DawnWebGPUCache", "DawnGraphiteCache",
];

#[cfg(windows)]
fn steam_dir() -> Option<PathBuf> {
    use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_SZ, RegGetValueW};
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let mut buf = vec![0u16; 1024];
    let mut len = (buf.len() * 2) as u32;
    let r = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            wide(r"Software\Valve\Steam").as_ptr(),
            wide("SteamPath").as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buf.as_mut_ptr() as _,
            &mut len,
        )
    };
    let from_reg = (r == 0).then(|| {
        let n = (len as usize / 2).saturating_sub(1).min(buf.len());
        PathBuf::from(String::from_utf16_lossy(&buf[..n]).replace('/', "\\"))
    });
    from_reg
        .filter(|p| p.is_dir())
        .or_else(|| std::env::var("ProgramFiles(x86)").ok().map(|p| PathBuf::from(p).join("Steam")).filter(|p| p.is_dir()))
}

#[cfg(windows)]
fn targets() -> Vec<Target> {
    let env = |k: &str| std::env::var(k).ok().map(PathBuf::from);
    let local = dirs::data_local_dir().unwrap_or_default();
    let roaming = dirs::data_dir().unwrap_or_default();
    let home = dirs::home_dir().unwrap_or_default();
    let sysroot = env("SystemRoot").unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    let pd = env("ProgramData").unwrap_or_else(|| PathBuf::from(r"C:\ProgramData"));
    let pf = env("ProgramFiles").unwrap_or_else(|| PathBuf::from(r"C:\Program Files"));
    let pf86 = env("ProgramFiles(x86)").unwrap_or_else(|| PathBuf::from(r"C:\Program Files (x86)"));
    let explorer = sysroot.join("explorer.exe");

    let mut t = vec![
        Target::new("user_temp", "Fichiers temporaires", "Fichiers laissés par les programmes et les installations", "windows", "🗂️")
            .paths(vec![std::env::temp_dir()])
            .icon(vec![explorer.clone()]),
        {
            let mut x = Target::new("windows_temp", "Temporaires de Windows", "Dossier Windows\\Temp", "windows", "🪟")
                .paths(vec![sysroot.join("Temp")])
                .icon(vec![explorer.clone()]);
            x.admin = true;
            x
        },
        Target::new("inet_cache", "Cache Internet de Windows", "Fichiers Internet temporaires", "windows", "🌐")
            .paths(vec![local.join(r"Microsoft\Windows\INetCache")]),
        {
            let mut x = Target::new("thumbnails", "Miniatures des images", "Aperçus des photos et vidéos, Windows les recrée au besoin", "windows", "🖼️")
                .paths(vec![local.join(r"Microsoft\Windows\Explorer")])
                .age(0);
            x.filter = Some(|n| n.starts_with("thumbcache_") && n.ends_with(".db"));
            x
        },
        {
            let mut x = Target::new("windows_update", "Cache de Windows Update", "Mises à jour déjà installées, téléchargées en double", "windows", "🔄")
                .paths(vec![
                    sysroot.join(r"SoftwareDistribution\Download"),
                    sysroot.join(r"ServiceProfiles\NetworkService\AppData\Local\Microsoft\Windows\DeliveryOptimization\Cache"),
                ])
                .age(0);
            x.admin = true;
            x
        },
        Target::new("crash_dumps", "Rapports de plantage", "Fichiers créés quand un programme plante", "windows", "💥").paths(vec![
            local.join("CrashDumps"),
            local.join(r"Microsoft\Windows\WER\ReportArchive"),
            local.join(r"Microsoft\Windows\WER\ReportQueue"),
            pd.join(r"Microsoft\Windows\WER\ReportArchive"),
            pd.join(r"Microsoft\Windows\WER\ReportQueue"),
        ]),
        {
            let mut x = Target::new("logs", "Journaux de Windows", "Fichiers de suivi (.log) de plus d'une semaine", "windows", "📜")
                .paths(vec![sysroot.join("Logs"), sysroot.join(r"System32\LogFiles\setupcln"), local.join(r"Microsoft\CLR_v4.0\UsageLogs")])
                .age(7 * DAY);
            x.filter = Some(|n| n.ends_with(".log") || n.ends_with(".etl") || n.ends_with(".old") || n.ends_with(".lo_"));
            x.admin = true;
            x.prune_dirs = false; // les services Windows comptent sur leurs dossiers de journaux
            x
        },
        {
            let mut x = Target::new("recycle_bin", "Corbeille", "Fichiers que tu as déjà supprimés", "windows", "🗑️").age(0);
            x.kind = Kind::RecycleBin;
            x
        },
        // ---- Navigateurs
        Target::new("chrome", "Google Chrome", "Cache des pages web (tes mots de passe et ton historique restent)", "browsers", "🟡")
            .paths(cache_dirs(&local.join(r"Google\Chrome\User Data"), CHROMIUM_CACHES, 2))
            .icon(vec![pf.join(r"Google\Chrome\Application\chrome.exe"), pf86.join(r"Google\Chrome\Application\chrome.exe"), local.join(r"Google\Chrome\Application\chrome.exe")])
            .app("Chrome", &["chrome.exe"])
            .age(HOUR),
        Target::new("edge", "Microsoft Edge", "Cache des pages web (tes mots de passe et ton historique restent)", "browsers", "🔵")
            .paths(cache_dirs(&local.join(r"Microsoft\Edge\User Data"), CHROMIUM_CACHES, 2))
            .icon(vec![pf86.join(r"Microsoft\Edge\Application\msedge.exe"), pf.join(r"Microsoft\Edge\Application\msedge.exe")])
            .app("Edge", &["msedge.exe"])
            .age(HOUR),
        Target::new("firefox", "Mozilla Firefox", "Cache des pages web (tes mots de passe et ton historique restent)", "browsers", "🦊")
            .paths(cache_dirs(&local.join(r"Mozilla\Firefox\Profiles"), &["cache2", "startupCache", "thumbnails", "jumpListCache"], 1))
            .icon(vec![pf.join(r"Mozilla Firefox\firefox.exe"), pf86.join(r"Mozilla Firefox\firefox.exe")])
            .app("Firefox", &["firefox.exe"])
            .age(HOUR),
        Target::new("brave", "Brave", "Cache des pages web (tes mots de passe et ton historique restent)", "browsers", "🦁")
            .paths(cache_dirs(&local.join(r"BraveSoftware\Brave-Browser\User Data"), CHROMIUM_CACHES, 2))
            .icon(vec![pf.join(r"BraveSoftware\Brave-Browser\Application\brave.exe"), local.join(r"BraveSoftware\Brave-Browser\Application\brave.exe")])
            .app("Brave", &["brave.exe"])
            .age(HOUR),
        Target::new("opera", "Opera / Opera GX", "Cache des pages web (tes mots de passe et ton historique restent)", "browsers", "🔴")
            .paths({
                let mut v = cache_dirs(&local.join("Opera Software"), CHROMIUM_CACHES, 2);
                v.extend(cache_dirs(&roaming.join("Opera Software"), CHROMIUM_CACHES, 2));
                v
            })
            .icon(vec![local.join(r"Programs\Opera\opera.exe"), local.join(r"Programs\Opera GX\opera.exe"), pf.join(r"Opera\opera.exe")])
            .app("Opera", &["opera.exe"])
            .age(HOUR),
        Target::new("vivaldi", "Vivaldi", "Cache des pages web (tes mots de passe et ton historique restent)", "browsers", "🟥")
            .paths(cache_dirs(&local.join(r"Vivaldi\User Data"), CHROMIUM_CACHES, 2))
            .icon(vec![local.join(r"Vivaldi\Application\vivaldi.exe"), pf.join(r"Vivaldi\Application\vivaldi.exe")])
            .app("Vivaldi", &["vivaldi.exe"])
            .age(HOUR),
        // ---- Applications
        Target::new("discord", "Discord", "Images et vidéos déjà vues dans les salons", "apps", "💬")
            .paths({
                let mut v = Vec::new();
                for d in ["discord", "discordptb", "discordcanary"] {
                    v.extend(cache_dirs(&roaming.join(d), CHROMIUM_CACHES, 1));
                }
                v
            })
            .icon(vec![local.join(r"Discord\app.ico"), local.join(r"Discord\Update.exe")])
            .app("Discord", &["discord.exe", "discordptb.exe", "discordcanary.exe"])
            .age(HOUR),
        Target::new("spotify", "Spotify", "Musiques gardées en cache (elles se rechargent en streaming)", "apps", "🎵")
            .paths({
                let mut v = vec![local.join(r"Spotify\Data"), local.join(r"Packages\SpotifyAB.SpotifyMusic_zpdnekdrzrea0\LocalCache\Spotify\Data")];
                v.extend(cache_dirs(&local.join(r"Spotify\Browser"), CHROMIUM_CACHES, 1));
                v
            })
            .icon(vec![roaming.join(r"Spotify\Spotify.exe")])
            .app("Spotify", &["spotify.exe"])
            .age(HOUR),
        {
            let steam = steam_dir();
            let mut v = vec![local.join(r"Steam\htmlcache")];
            if let Some(s) = &steam {
                v.push(s.join(r"appcache\httpcache"));
                v.push(s.join(r"steamapps\shadercache"));
            }
            Target::new("steam", "Steam", "Cache web et shaders des jeux (recréés au besoin)", "apps", "🎮")
                .paths(v)
                .icon(steam.map(|s| vec![s.join("steam.exe")]).unwrap_or_default())
                .app("Steam", &["steam.exe", "steamwebhelper.exe"])
                .age(DAY)
                .note("Le premier lancement d'un jeu peut être un peu plus long.")
        },
        Target::new("shaders", "Shaders de la carte graphique", "Cache DirectX / NVIDIA / AMD, recréé par les jeux", "apps", "🖥️")
            .paths(vec![
                local.join("D3DSCache"),
                local.join(r"NVIDIA\DXCache"),
                local.join(r"NVIDIA\GLCache"),
                home.join(r"AppData\LocalLow\NVIDIA\PerDriverVersion\DXCache"),
                local.join(r"AMD\DxCache"),
                local.join(r"AMD\DxcCache"),
                local.join(r"AMD\VkCache"),
                local.join(r"Intel\ShaderCache"),
            ])
            .age(7 * DAY)
            .note("Le premier lancement d'un jeu peut être un peu plus long."),
    ];
    // ---- Option : anciens téléchargements
    if let Some(dl) = dirs::download_dir() {
        let mut x = Target::new("old_downloads", "Anciens téléchargements", "Fichiers du dossier Téléchargements pas modifiés depuis plus de 90 jours", "optional", "📥")
            .paths(vec![dl])
            .age(90 * DAY)
            .note("Ils vont dans la corbeille : tu peux encore les récupérer.");
        x.kind = Kind::TrashTopLevel;
        x.opt_in = true;
        t.push(x);
    }
    t
}

#[cfg(not(windows))]
fn targets() -> Vec<Target> {
    let cache = dirs::cache_dir().unwrap_or_default();
    let data = dirs::data_dir().unwrap_or_default();
    let mut t = vec![
        Target::new("user_temp", "Fichiers temporaires", "Fichiers laissés par les programmes", "windows", "🗂️").paths(vec![std::env::temp_dir()]),
        Target::new("thumbnails", "Miniatures des images", "Aperçus générés par le gestionnaire de fichiers", "windows", "🖼️")
            .paths(vec![cache.join("thumbnails")])
            .age(0),
        Target::new("recycle_bin", "Corbeille", "Fichiers que tu as déjà supprimés", "windows", "🗑️")
            .paths(vec![data.join("Trash/files"), data.join("Trash/info")])
            .age(0),
        Target::new("chrome", "Google Chrome", "Cache des pages web", "browsers", "🟡")
            .paths(vec![cache.join("google-chrome"), cache.join("chromium")])
            .app("Chrome", &["chrome"])
            .age(HOUR),
        Target::new("firefox", "Mozilla Firefox", "Cache des pages web", "browsers", "🦊")
            .paths(vec![cache.join("mozilla/firefox")])
            .app("Firefox", &["firefox"])
            .age(HOUR),
    ];
    if let Some(dl) = dirs::download_dir() {
        let mut x = Target::new("old_downloads", "Anciens téléchargements", "Fichiers du dossier Téléchargements pas modifiés depuis plus de 90 jours", "optional", "📥")
            .paths(vec![dl])
            .age(90 * DAY)
            .note("Ils vont dans la corbeille : tu peux encore les récupérer.");
        x.kind = Kind::TrashTopLevel;
        x.opt_in = true;
        t.push(x);
    }
    t
}

// ------------------------------------------------------------------ Parcours

#[derive(Serialize, Clone)]
pub struct TopFile {
    name: String,
    path: String,
    bytes: u64,
    /// Âge en jours (dernière modification).
    days: u64,
}

#[derive(Serialize)]
pub struct ScanResult {
    id: String,
    label: String,
    description: String,
    group: String,
    emoji: String,
    /// Exécutable pour `exe_icon` (logo de l'app), si trouvé.
    app_icon: Option<String>,
    exists: bool,
    files: u64,
    bytes: u64,
    /// Le nettoyage complet demandera l'autorisation administrateur.
    admin: bool,
    opt_in: bool,
    /// App ouverte en ce moment : une partie du cache est bloquée.
    running: Option<String>,
    note: Option<String>,
    top: Vec<TopFile>,
}

#[derive(Serialize, Default)]
pub struct CleanResult {
    id: String,
    deleted_files: u64,
    freed_bytes: u64,
    skipped: u64,
    /// Message pour l'utilisateur (autorisation refusée…).
    note: Option<String>,
}

#[derive(Default)]
struct Acc {
    files: u64,
    bytes: u64,
    skipped: u64,
    top: Vec<(u64, PathBuf, u64)>,
}

impl Acc {
    fn push_top(&mut self, size: u64, path: &Path, days: u64) {
        self.top.push((size, path.to_path_buf(), days));
        if self.top.len() > TOP * 4 {
            self.top.sort_by(|a, b| b.0.cmp(&a.0));
            self.top.truncate(TOP);
        }
    }
}

/// Lien symbolique, jonction ou autre point d'analyse : jamais suivi.
fn is_link(meta: &fs::Metadata) -> bool {
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return true;
        }
    }
    false
}

fn age_of(meta: &fs::Metadata) -> Option<Duration> {
    meta.modified().ok().and_then(|m| SystemTime::now().duration_since(m).ok())
}

fn walk(dir: &Path, t: &Target, delete: bool, acc: &mut Acc, depth: u32) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = path.symlink_metadata() else { continue };
        if is_link(&meta) {
            continue;
        }
        let age = age_of(&meta).unwrap_or_default();
        if meta.is_dir() {
            if t.kind == Kind::TrashTopLevel || depth > 40 {
                continue; // sous-dossiers des Téléchargements : jamais touchés
            }
            walk(&path, t, delete, acc, depth + 1);
            if delete && t.prune_dirs && age >= t.min_age {
                // Ne réussit que si le dossier est vide.
                let _ = fs::remove_dir(&path);
            }
            continue;
        }
        if age < t.min_age {
            continue;
        }
        if let Some(f) = t.filter {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if !f(&name) {
                continue;
            }
        }
        let size = meta.len();
        if delete {
            let ok = match t.kind {
                Kind::TrashTopLevel => trash::delete(&path).is_ok(),
                _ => fs::remove_file(&path).is_ok(),
            };
            if !ok {
                acc.skipped += 1; // en cours d'utilisation ou protégé : on laisse
                continue;
            }
        }
        acc.files += 1;
        acc.bytes += size;
        if !delete {
            acc.push_top(size, &path, age.as_secs() / DAY);
        }
    }
}

fn running_processes() -> Vec<String> {
    let Ok(mut s) = sysinfo::System::new() else { return Vec::new() };
    s.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    s.processes().values().map(|p| p.name().to_string_lossy().to_lowercase()).collect()
}

#[cfg(windows)]
fn recycle_bin_size() -> (u64, u64) {
    use windows_sys::Win32::UI::Shell::{SHQUERYRBINFO, SHQueryRecycleBinW};
    let mut info: SHQUERYRBINFO = unsafe { std::mem::zeroed() };
    info.cbSize = std::mem::size_of::<SHQUERYRBINFO>() as u32;
    if unsafe { SHQueryRecycleBinW(std::ptr::null(), &mut info) } != 0 {
        return (0, 0);
    }
    (info.i64NumItems.max(0) as u64, info.i64Size.max(0) as u64)
}

fn scan_target(t: &Target, procs: &[String]) -> ScanResult {
    let mut acc = Acc::default();
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut exists = !t.paths.is_empty();
    match t.kind {
        #[cfg(windows)]
        Kind::RecycleBin => {
            let (n, b) = recycle_bin_size();
            acc.files = n;
            acc.bytes = b;
            exists = true;
        }
        _ => {
            for p in &t.paths {
                walk(p, t, false, &mut acc, 0);
            }
        }
    }
    acc.top.sort_by(|a, b| b.0.cmp(&a.0));
    acc.top.truncate(TOP);
    let running = (!t.processes.is_empty() && procs.iter().any(|p| t.processes.contains(&p.as_str()))).then(|| t.app_name.to_string());
    #[cfg(windows)]
    let admin = t.admin && !crate::optimize::is_elevated();
    #[cfg(not(windows))]
    let admin = t.admin;
    ScanResult {
        id: t.id.into(),
        label: t.label.clone(),
        description: t.description.into(),
        group: t.group.into(),
        emoji: t.emoji.into(),
        app_icon: t.app_icon.as_ref().map(|p| p.to_string_lossy().into_owned()),
        exists,
        files: acc.files,
        bytes: acc.bytes,
        admin,
        opt_in: t.opt_in,
        running,
        note: t.note.map(String::from),
        top: acc
            .top
            .into_iter()
            .map(|(bytes, path, days)| TopFile {
                name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
                path: path.to_string_lossy().into_owned(),
                bytes,
                days,
            })
            .collect(),
    }
}

fn scan_all() -> Vec<ScanResult> {
    let ts = targets();
    let procs = running_processes();
    // Une catégorie par fil : l'analyse complète reste rapide.
    std::thread::scope(|s| {
        let handles: Vec<_> = ts.iter().map(|t| s.spawn(|| scan_target(t, &procs))).collect();
        handles.into_iter().filter_map(|h| h.join().ok()).collect()
    })
}

/// Taille actuelle des dossiers d'une catégorie (pour mesurer un nettoyage administrateur).
#[cfg(windows)]
fn size_now(t: &Target) -> (u64, u64) {
    let mut acc = Acc::default();
    for p in &t.paths {
        walk(p, t, false, &mut acc, 0);
    }
    (acc.files, acc.bytes)
}

/// Nettoyage administrateur (une seule demande d'autorisation pour toutes
/// les catégories concernées) : fichiers seulement, sans suivre les jonctions.
#[cfg(windows)]
fn clean_elevated(ts: &[&Target]) -> Result<(), String> {
    use crate::optimize::ps_quote;
    let mut script = String::from(
        "$ErrorActionPreference='SilentlyContinue'\n\
         function W($d, $c, $x) { Get-ChildItem -LiteralPath $d -Force | ForEach-Object { \
           if ($_.Attributes -band 1024) { return }; \
           if ($_.PSIsContainer) { W $_.FullName $c $x; if ($x.Count -eq 0 -and $_.LastWriteTime -lt $c -and -not (Get-ChildItem -LiteralPath $_.FullName -Force)) { Remove-Item -LiteralPath $_.FullName -Force } } \
           elseif ($_.LastWriteTime -lt $c -and ($x.Count -eq 0 -or $x -contains $_.Extension.ToLower())) { Remove-Item -LiteralPath $_.FullName -Force } } }\n",
    );
    let wu = ts.iter().any(|t| t.id == "windows_update");
    if wu {
        script.push_str("Stop-Service wuauserv,bits,dosvc -Force\n");
    }
    for t in ts {
        let exts: &[&str] = if t.id == "logs" { &[".log", ".etl", ".old", ".lo_"] } else { &[] };
        let list = exts.iter().map(|e| ps_quote(e)).collect::<Vec<_>>().join(",");
        for p in &t.paths {
            script.push_str(&format!(
                "W {} (Get-Date).AddSeconds(-{}) @({list})\n",
                ps_quote(&p.to_string_lossy()),
                t.min_age.as_secs()
            ));
        }
    }
    if wu {
        script.push_str("Start-Service wuauserv,bits,dosvc\n");
    }
    script.push_str("exit 0\n");
    crate::optimize::powershell_elevated(&script)
}

fn clean_ids(ids: Vec<String>) -> Vec<CleanResult> {
    let ts: Vec<Target> = targets().into_iter().filter(|t| ids.iter().any(|id| id == t.id)).collect();
    let mut results: Vec<CleanResult> = Vec::new();
    #[cfg(windows)]
    let elevated = crate::optimize::is_elevated();
    #[cfg(windows)]
    let mut need_admin: Vec<&Target> = Vec::new();
    for t in &ts {
        let mut r = CleanResult {
            id: t.id.into(),
            ..Default::default()
        };
        match t.kind {
            #[cfg(windows)]
            Kind::RecycleBin => {
                use windows_sys::Win32::UI::Shell::{SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI, SHERB_NOSOUND, SHEmptyRecycleBinW};
                let (n, b) = recycle_bin_size();
                let hr = unsafe {
                    SHEmptyRecycleBinW(std::ptr::null_mut(), std::ptr::null(), SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND)
                };
                let (n2, b2) = recycle_bin_size();
                if hr == 0 || b2 < b {
                    r.deleted_files = n.saturating_sub(n2);
                    r.freed_bytes = b.saturating_sub(b2);
                }
                r.skipped = n2;
            }
            _ => {
                let mut acc = Acc::default();
                for p in &t.paths {
                    walk(p, t, true, &mut acc, 0);
                }
                r.deleted_files = acc.files;
                r.freed_bytes = acc.bytes;
                r.skipped = acc.skipped;
                #[cfg(windows)]
                if t.admin && !elevated && (acc.skipped > 0 || t.id == "windows_update") {
                    need_admin.push(t);
                }
            }
        }
        results.push(r);
    }
    // Ce qui reste demande les droits administrateur : une seule demande.
    #[cfg(windows)]
    if !need_admin.is_empty() {
        let before: Vec<(u64, u64)> = need_admin.iter().map(|t| size_now(t)).collect();
        let outcome = clean_elevated(&need_admin);
        for (t, (f0, b0)) in need_admin.iter().zip(before) {
            let Some(r) = results.iter_mut().find(|r| r.id == t.id) else { continue };
            match &outcome {
                Ok(()) => {
                    let (f1, b1) = size_now(t);
                    r.deleted_files += f0.saturating_sub(f1);
                    r.freed_bytes += b0.saturating_sub(b1);
                    r.skipped = f1;
                }
                Err(e) => r.note = Some(e.clone()),
            }
        }
    }
    results
}

#[tauri::command]
pub async fn scan_junk() -> Result<Vec<ScanResult>, String> {
    tauri::async_runtime::spawn_blocking(scan_all)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn clean_junk(ids: Vec<String>) -> Result<Vec<CleanResult>, String> {
    tauri::async_runtime::spawn_blocking(move || clean_ids(ids))
        .await
        .map_err(|e| e.to_string())
}
