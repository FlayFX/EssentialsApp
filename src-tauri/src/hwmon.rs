//! Moniteur détaillé : carte graphique, cœurs, réseau et programmes gourmands.
//!
//! Sources :
//! - sysinfo : cœurs, fréquence, programmes, réseau, cartes graphiques
//!   (utilisation et mémoire vidéo sous Windows) ;
//! - nvidia-smi (installé avec le pilote NVIDIA) : utilisation, consommation
//!   et fréquence de la carte graphique quand Windows ne les donne pas.
//!
//! Pas de températures : elles demandent un pilote noyau tiers sous Windows.

use serde::Serialize;
use std::collections::HashMap;
use std::process::Command;
use std::sync::Mutex;
use std::time::Instant;
use sysinfo::{Gpus, Networks, ProcessesToUpdate};
use tauri::State;

use crate::system::{with_system, SysState};

#[derive(Default)]
pub struct HwState(Mutex<Option<Hw>>);

struct Hw {
    gpus: Option<Gpus>,
    nets: Option<Networks>,
    last: Instant,
    /// nvidia-smi absent : on ne réessaie pas à chaque relevé.
    no_nvidia_smi: bool,
}

// Les relevés (requêtes de compteurs Windows) ne sont utilisés que sous le
// verrou du Mutex, un seul fil à la fois.
unsafe impl Send for Hw {}

#[derive(Serialize, Clone, Default)]
pub struct GpuInfo {
    name: String,
    vendor: String,
    usage: Option<f32>,
    mem_used: Option<u64>,
    mem_total: Option<u64>,
    power: Option<f32>,
    power_limit: Option<f32>,
    clock: Option<f32>,
    clock_mem: Option<f32>,
}

#[derive(Serialize)]
pub struct Proc {
    name: String,
    cpu: f32,
    mem: u64,
    count: usize,
}

#[derive(Serialize)]
pub struct Details {
    cores: Vec<f32>,
    freq_mhz: u64,
    swap_used: u64,
    swap_total: u64,
    procs_cpu: Vec<Proc>,
    procs_mem: Vec<Proc>,
    net_rx: f64,
    net_tx: f64,
    gpus: Vec<GpuInfo>,
    nvidia_smi: bool,
}

fn run_hidden(program: &str, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new(program);
    cmd.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Infos NVIDIA (une ligne par carte).
fn nvidia_smi() -> Option<Vec<GpuInfo>> {
    let out = run_hidden(
        "nvidia-smi",
        &[
            "--query-gpu=name,utilization.gpu,memory.used,memory.total,power.draw,power.limit,clocks.gr,clocks.mem",
            "--format=csv,noheader,nounits",
        ],
    )?;
    let num = |s: &str| s.trim().parse::<f32>().ok();
    Some(
        out.lines()
            .filter(|l| !l.trim().is_empty())
            .map(|l| {
                let f: Vec<&str> = l.split(',').collect();
                let g = |i: usize| f.get(i).copied().unwrap_or("");
                GpuInfo {
                    name: g(0).trim().to_string(),
                    vendor: "NVIDIA".into(),
                    usage: num(g(1)),
                    mem_used: num(g(2)).map(|m| (m as u64) * 1024 * 1024),
                    mem_total: num(g(3)).map(|m| (m as u64) * 1024 * 1024),
                    power: num(g(4)),
                    power_limit: num(g(5)),
                    clock: num(g(6)),
                    clock_mem: num(g(7)),
                }
            })
            .collect(),
    )
}

fn top(procs: &HashMap<String, Proc>, by_cpu: bool) -> Vec<Proc> {
    let mut v: Vec<&Proc> = procs.values().collect();
    if by_cpu {
        v.sort_by(|a, b| b.cpu.total_cmp(&a.cpu));
    } else {
        v.sort_by(|a, b| b.mem.cmp(&a.mem));
    }
    v.into_iter().take(6).map(|p| Proc { name: p.name.clone(), cpu: p.cpu, mem: p.mem, count: p.count }).collect()
}

#[tauri::command]
pub async fn system_details(sys: State<'_, SysState>, hw: State<'_, HwState>) -> Result<Details, String> {
    // Programmes et cœurs (même relevé que les jauges CPU / RAM).
    let (cores, freq_mhz, swap_used, swap_total, procs_cpu, procs_mem) = with_system(&sys, |s| {
        s.refresh_cpu_all();
        s.refresh_memory();
        s.refresh_processes(ProcessesToUpdate::All, true);
        let n = s.cpus().len().max(1) as f32;
        let mut by_name: HashMap<String, Proc> = HashMap::new();
        // Sous Linux, sysinfo liste aussi les fils d'exécution : on les ignore.
        for p in s.processes().values().filter(|p| p.thread_kind().is_none()) {
            let name = p.name().to_string_lossy().trim_end_matches(".exe").to_string();
            if name.is_empty() || name == "System Idle Process" || name == "Idle" {
                continue;
            }
            let e = by_name.entry(name.to_lowercase()).or_insert(Proc { name, cpu: 0.0, mem: 0, count: 0 });
            e.cpu += p.cpu_usage() / n;
            e.mem += p.memory();
            e.count += 1;
        }
        (
            s.cpus().iter().map(|c| c.usage()).collect::<Vec<_>>(),
            s.cpus().first().map(|c| c.frequency()).unwrap_or(0),
            s.used_swap(),
            s.total_swap(),
            top(&by_name, true),
            top(&by_name, false),
        )
    })?;

    let mut guard = hw.0.lock().map_err(|e| e.to_string())?;
    let first = guard.is_none();
    let h = guard.get_or_insert_with(|| Hw {
        gpus: Gpus::new_with_refreshed_list().ok(),
        nets: Networks::new_with_refreshed_list().ok(),
        last: Instant::now(),
        no_nvidia_smi: false,
    });

    // Réseau : octets échangés depuis le dernier relevé.
    let secs = h.last.elapsed().as_secs_f64().max(0.2);
    h.last = Instant::now();
    if let (false, Some(n)) = (first, h.nets.as_mut()) {
        n.refresh(true);
    }
    let (rx, tx) = h.nets.iter().flat_map(|n| n.values()).fold((0u64, 0u64), |(r, t), n| (r + n.received(), t + n.transmitted()));
    let (net_rx, net_tx) = if first { (0.0, 0.0) } else { (rx as f64 / secs, tx as f64 / secs) };

    // Cartes graphiques.
    if let (Some(g), false) = (h.gpus.as_mut(), first) {
        g.refresh(true);
    }
    let mut gpus: Vec<GpuInfo> = h
        .gpus
        .iter()
        .flat_map(|g| g.iter())
        .filter(|g| !g.model().unwrap_or("").contains("Basic Render"))
        .map(|g| GpuInfo {
            name: g.model().unwrap_or("Carte graphique").to_string(),
            vendor: g.vendor().unwrap_or("").to_string(),
            usage: g.usage(),
            mem_used: g.used_memory(),
            mem_total: g.total_memory(),
            ..Default::default()
        })
        .collect();
    let mut nvidia_ok = false;
    if !h.no_nvidia_smi {
        match nvidia_smi() {
            Some(nv) => {
                nvidia_ok = true;
                for n in nv {
                    // Complète la carte déjà trouvée (même nom), sinon l'ajoute.
                    let key = n.name.to_lowercase();
                    if let Some(g) = gpus.iter_mut().find(|g| g.name.to_lowercase().contains(&key) || key.contains(&g.name.to_lowercase())) {
                        g.power = n.power;
                        g.power_limit = n.power_limit;
                        g.clock = n.clock;
                        g.clock_mem = n.clock_mem;
                        g.usage = g.usage.or(n.usage);
                        g.mem_used = g.mem_used.or(n.mem_used);
                        g.mem_total = g.mem_total.or(n.mem_total);
                    } else {
                        gpus.push(n);
                    }
                }
            }
            None => h.no_nvidia_smi = true,
        }
    }

    Ok(Details {
        cores,
        freq_mhz,
        swap_used,
        swap_total,
        procs_cpu,
        procs_mem,
        net_rx,
        net_tx,
        gpus,
        nvidia_smi: nvidia_ok,
    })
}
