//! Gestionnaire de tâches : liste des programmes en cours (processeur,
//! mémoire, disque) et fin de tâche.
//!
//! Le regroupement par application est fait par l'interface ; ici on renvoie
//! un relevé par processus, avec quelques indices pour le classement :
//! fenêtre visible (« Applications »), exécutable dans le dossier Windows
//! (« Processus Windows »), sinon « En arrière-plan ».

use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::Instant;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tauri::{AppHandle, Manager};

use crate::system::{with_system, SysState};

#[derive(Serialize)]
pub struct ProcInfo {
    pid: u32,
    parent: Option<u32>,
    /// Nom de l'exécutable (sans « .exe »).
    name: String,
    /// Chemin complet de l'exécutable (vide si Windows le refuse).
    exe: String,
    /// Nom lisible (« Google Chrome ») tiré du fichier, si disponible.
    title: String,
    /// Part du processeur entier, 0 à 100.
    cpu: f32,
    mem: u64,
    /// Octets lus + écrits par seconde.
    disk: f64,
    /// Possède une fenêtre visible (rangé dans « Applications »).
    window: bool,
    /// Exécutable de Windows (rangé dans « Processus Windows »).
    system: bool,
    /// Fin de tâche refusée (processus vital ou l'app elle-même).
    protected: bool,
}

#[derive(Serialize)]
pub struct ProcList {
    procs: Vec<ProcInfo>,
    self_pid: u32,
    cpu_total: f32,
    mem_total: u64,
    mem_used: u64,
}

#[derive(Serialize)]
pub struct KillResult {
    killed: usize,
    failed: usize,
    /// Message lisible à afficher si quelque chose n'a pas marché.
    message: Option<String>,
}

/// Programmes que Windows ne supporte pas de voir fermés (écran bleu, session fermée).
const CRITICAL: &[&str] = &[
    "system", "idle", "system idle process", "registry", "smss", "csrss", "wininit", "winlogon",
    "services", "lsass", "lsaiso", "memory compression", "secure system", "fontdrvhost", "dwm",
    "init", "systemd", "kthreadd", "launchd", "kernel_task", "loginwindow", "windowserver",
];

fn base_name(p: &sysinfo::Process) -> String {
    let n = p.name().to_string_lossy();
    let n = n.strip_suffix(".exe").or_else(|| n.strip_suffix(".EXE")).unwrap_or(&n);
    n.to_string()
}

fn is_protected(pid: u32, name: &str) -> bool {
    pid == 0 || pid == 4 || pid == std::process::id() || CRITICAL.contains(&name.to_lowercase().as_str())
}

/// Dernier relevé des processus, pour transformer les octets disque en débit.
static LAST_REFRESH: Mutex<Option<Instant>> = Mutex::new(None);

fn collect(sys: &mut System) -> ProcList {
    let secs = {
        let mut last = LAST_REFRESH.lock().unwrap_or_else(|e| e.into_inner());
        let s = last.map(|t| t.elapsed().as_secs_f64()).unwrap_or(0.0);
        *last = Some(Instant::now());
        s
    };
    sys.refresh_cpu_usage();
    sys.refresh_memory();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing()
            .with_cpu()
            .with_memory()
            .with_disk_usage()
            .with_exe(UpdateKind::OnlyIfNotSet),
    );
    let n = sys.cpus().len().max(1) as f32;
    let windows = win::window_pids();
    let sys_root = win::system_root();
    let self_pid = std::process::id();
    let mut guard = TITLES.lock().unwrap_or_else(|e| e.into_inner());
    let titles = guard.get_or_insert_with(HashMap::new);
    let procs = sys
        .processes()
        .values()
        // Sous Linux, sysinfo liste aussi les fils d'exécution : on les ignore.
        .filter(|p| p.thread_kind().is_none())
        .filter_map(|p| {
            let pid = p.pid().as_u32();
            let name = base_name(p);
            if pid == 0 || name.is_empty() || name == "System Idle Process" || name == "Idle" {
                return None;
            }
            let exe = p.exe().map(|e| e.to_string_lossy().into_owned()).unwrap_or_default();
            let title = if exe.is_empty() {
                String::new()
            } else {
                titles.entry(exe.clone()).or_insert_with(|| win::file_description(&exe)).clone().unwrap_or_default()
            };
            let du = p.disk_usage();
            let system = (!sys_root.is_empty() && exe.to_lowercase().starts_with(&sys_root)) || (exe.is_empty() && cfg!(windows));
            Some(ProcInfo {
                pid,
                parent: p.parent().map(|x| x.as_u32()),
                protected: is_protected(pid, &name),
                title,
                exe,
                cpu: (p.cpu_usage() / n).clamp(0.0, 100.0),
                mem: p.memory(),
                disk: if secs > 0.2 { (du.read_bytes + du.written_bytes) as f64 / secs } else { 0.0 },
                window: windows.contains(&pid),
                system,
                name,
            })
        })
        .collect();
    ProcList {
        procs,
        self_pid,
        cpu_total: sys.global_cpu_usage(),
        mem_total: sys.total_memory(),
        mem_used: sys.used_memory(),
    }
}

/// Noms lisibles déjà lus (une lecture du fichier par exécutable).
static TITLES: Mutex<Option<HashMap<String, Option<String>>>> = Mutex::new(None);

/// Liste des programmes en cours (relevé complet, à rafraîchir toutes les 2 s).
#[tauri::command]
pub async fn process_list(app: AppHandle) -> Result<ProcList, String> {
    tauri::async_runtime::spawn_blocking(move || with_system(&app.state::<SysState>(), collect))
        .await
        .map_err(|e| e.to_string())?
}

/// Termine des processus (et leurs enfants si `tree`). Refuse les processus
/// vitaux de Windows et l'app elle-même.
#[tauri::command]
pub async fn process_kill(app: AppHandle, pids: Vec<u32>, tree: bool) -> Result<KillResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_system(&app.state::<SysState>(), |sys| {
            sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
            // Enfants de chaque processus, pour fermer tout l'arbre.
            let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
            for p in sys.processes().values() {
                if let Some(parent) = p.parent() {
                    children.entry(parent.as_u32()).or_default().push(p.pid().as_u32());
                }
            }
            let mut targets: Vec<u32> = Vec::new();
            let mut seen = HashSet::new();
            let mut stack: Vec<u32> = pids.clone();
            while let Some(pid) = stack.pop() {
                if !seen.insert(pid) {
                    continue;
                }
                targets.push(pid);
                if tree {
                    stack.extend(children.get(&pid).into_iter().flatten().copied());
                }
            }
            let (mut killed, mut failed, mut refused) = (0, 0, 0);
            // Les enfants d'abord, le parent ensuite (évite qu'il en relance).
            for pid in targets.into_iter().rev() {
                let Some(p) = sys.process(Pid::from_u32(pid)) else { continue };
                if is_protected(pid, &base_name(p)) {
                    refused += 1;
                    continue;
                }
                if p.kill() {
                    killed += 1;
                } else {
                    failed += 1;
                }
            }
            let message = if refused > 0 && killed == 0 && failed == 0 {
                Some("Ce programme est indispensable à Windows (ou à EssentialsApp) : il ne peut pas être fermé.".to_string())
            } else if failed > 0 {
                Some(format!(
                    "{failed} processus n'ont pas pu être fermés. Ils appartiennent sans doute à Windows ou à un autre compte : lance EssentialsApp en administrateur pour les fermer."
                ))
            } else {
                None
            };
            KillResult { killed, failed, message }
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(windows)]
mod win {
    use std::collections::HashSet;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindow, GetWindowTextLengthW, GetWindowThreadProcessId, IsWindowVisible, GW_OWNER,
    };

    /// Processus qui ont une fenêtre principale visible.
    pub fn window_pids() -> HashSet<u32> {
        let mut pids: HashSet<u32> = HashSet::new();
        unsafe {
            EnumWindows(Some(collect), &mut pids as *mut _ as LPARAM);
        }
        pids
    }

    unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
        unsafe {
            let set = &mut *(lparam as *mut HashSet<u32>);
            if IsWindowVisible(hwnd) != 0 && GetWindow(hwnd, GW_OWNER).is_null() && GetWindowTextLengthW(hwnd) > 0 {
                let mut pid = 0u32;
                GetWindowThreadProcessId(hwnd, &mut pid);
                if pid != 0 {
                    set.insert(pid);
                }
            }
            1
        }
    }

    /// Dossier Windows en minuscules (« c:\windows\ »).
    pub fn system_root() -> String {
        let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
        format!("{}\\", root.trim_end_matches('\\').to_lowercase())
    }

    fn wide(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    /// « Description du fichier » de l'exécutable (ex. « Google Chrome »).
    pub fn file_description(path: &str) -> Option<String> {
        unsafe {
            let wpath = wide(path);
            let mut handle = 0u32;
            let size = GetFileVersionInfoSizeW(wpath.as_ptr(), &mut handle);
            if size == 0 {
                return None;
            }
            let mut data = vec![0u8; size as usize];
            if GetFileVersionInfoW(wpath.as_ptr(), 0, size, data.as_mut_ptr().cast()) == 0 {
                return None;
            }
            // Langue et page de code de la première traduction.
            let mut ptr: *mut core::ffi::c_void = std::ptr::null_mut();
            let mut len = 0u32;
            let q = wide("\\VarFileInfo\\Translation");
            let (lang, cp) = if VerQueryValueW(data.as_ptr().cast(), q.as_ptr(), &mut ptr, &mut len) != 0 && len >= 4 && !ptr.is_null() {
                let pair = ptr as *const u16;
                (*pair, *pair.add(1))
            } else {
                (0x0409, 0x04B0)
            };
            for (l, c) in [(lang, cp), (0x0409, 0x04B0), (0x0409, 0x04E4), (0x040C, 0x04B0)] {
                let key = wide(&format!("\\StringFileInfo\\{l:04x}{c:04x}\\FileDescription"));
                let mut p: *mut core::ffi::c_void = std::ptr::null_mut();
                let mut n = 0u32;
                if VerQueryValueW(data.as_ptr().cast(), key.as_ptr(), &mut p, &mut n) != 0 && n > 1 && !p.is_null() {
                    let s = std::slice::from_raw_parts(p as *const u16, n as usize);
                    let end = s.iter().position(|&ch| ch == 0).unwrap_or(s.len());
                    let text = String::from_utf16_lossy(&s[..end]).trim().to_string();
                    if !text.is_empty() {
                        return Some(text);
                    }
                }
            }
            None
        }
    }
}

#[cfg(not(windows))]
mod win {
    use std::collections::HashSet;

    pub fn window_pids() -> HashSet<u32> {
        HashSet::new()
    }

    pub fn system_root() -> String {
        String::new()
    }

    pub fn file_description(_path: &str) -> Option<String> {
        None
    }
}
