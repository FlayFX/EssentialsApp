//! Moniteur détaillé : carte graphique, températures, cœurs, réseau et
//! programmes gourmands.
//!
//! Sources, de la plus simple à la plus complète :
//! - sysinfo : cœurs, fréquence, programmes, réseau, cartes graphiques
//!   (utilisation et mémoire vidéo sous Windows), capteurs exposés par le système ;
//! - nvidia-smi (installé avec le pilote NVIDIA) : température, puissance,
//!   ventilateur et fréquence de la carte graphique ;
//! - LibreHardwareMonitor, s'il tourne avec son « Remote Web Server » :
//!   toutes les températures (processeur compris) et les ventilateurs.

use serde::Serialize;
use std::collections::HashMap;
use std::process::Command;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use sysinfo::{Components, Gpus, Networks, ProcessesToUpdate};
use tauri::State;

use crate::system::{with_system, SysState};

#[derive(Default)]
pub struct HwState(Mutex<Option<Hw>>);

struct Hw {
    gpus: Option<Gpus>,
    nets: Option<Networks>,
    comps: Option<Components>,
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
    temp: Option<f32>,
    power: Option<f32>,
    power_limit: Option<f32>,
    fan: Option<f32>,
    clock: Option<f32>,
    clock_mem: Option<f32>,
}

#[derive(Serialize)]
pub struct Sensor {
    hardware: String,
    label: String,
    value: f32,
    max: Option<f32>,
    /// « temp », « fan » (tr/min) ou « power » (W).
    kind: &'static str,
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
    sensors: Vec<Sensor>,
    /// LibreHardwareMonitor répond (températures complètes).
    lhm: bool,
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
            "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,power.limit,fan.speed,clocks.gr,clocks.mem",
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
                    temp: num(g(4)),
                    power: num(g(5)),
                    power_limit: num(g(6)),
                    fan: num(g(7)),
                    clock: num(g(8)),
                    clock_mem: num(g(9)),
                }
            })
            .collect(),
    )
}

/// Capteurs de LibreHardwareMonitor (Options → Remote Web Server, port 8085).
fn lhm_sensors() -> Option<Vec<Sensor>> {
    let client = reqwest::blocking::Client::builder().timeout(Duration::from_millis(400)).build().ok()?;
    let text = client.get("http://127.0.0.1:8085/data.json").send().ok()?.text().ok()?;
    let root: serde_json::Value = serde_json::from_str(&text).ok()?;
    let mut out = Vec::new();
    fn parse(v: &str) -> Option<f32> {
        let n: String = v.chars().take_while(|c| c.is_ascii_digit() || *c == '.' || *c == ',' || *c == '-').collect();
        n.replace(',', ".").parse().ok()
    }
    fn walk(node: &serde_json::Value, depth: usize, hardware: &str, out: &mut Vec<Sensor>) {
        let text = node.get("Text").and_then(|t| t.as_str()).unwrap_or("");
        // Racine → ordinateur → matériel (processeur, carte graphique…) → groupes → capteurs.
        let hw = if depth == 2 { text } else { hardware };
        if let (Some(value), true) = (node.get("Value").and_then(|v| v.as_str()), node.get("Children").and_then(|c| c.as_array()).is_none_or(|c| c.is_empty())) {
            let kind = if value.contains("°C") {
                Some("temp")
            } else if value.contains("RPM") {
                Some("fan")
            } else if value.ends_with(" W") {
                Some("power")
            } else {
                None
            };
            if let (Some(kind), Some(val)) = (kind, parse(value)) {
                let max = node.get("Max").and_then(|m| m.as_str()).and_then(parse);
                out.push(Sensor { hardware: hw.to_string(), label: text.to_string(), value: val, max, kind });
            }
        }
        if let Some(children) = node.get("Children").and_then(|c| c.as_array()) {
            for c in children {
                walk(c, depth + 1, hw, out);
            }
        }
    }
    walk(&root, 0, "", &mut out);
    Some(out)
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
        for p in s.processes().values() {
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
        comps: Components::new_with_refreshed_list().ok(),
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
                        g.temp = n.temp;
                        g.power = n.power;
                        g.power_limit = n.power_limit;
                        g.fan = n.fan;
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

    // Températures : LibreHardwareMonitor si présent, sinon capteurs du système.
    let lhm = lhm_sensors();
    let sensors = match &lhm {
        Some(list) if !list.is_empty() => {
            // Température des cartes graphiques depuis LHM si nvidia-smi n'en donne pas.
            for g in gpus.iter_mut().filter(|g| g.temp.is_none()) {
                let first_word = g.name.split_whitespace().last().unwrap_or("").to_lowercase();
                g.temp = list
                    .iter()
                    .find(|s| s.kind == "temp" && s.hardware.to_lowercase().contains(&first_word) && s.label.to_lowercase().contains("core"))
                    .map(|s| s.value);
            }
            lhm.unwrap_or_default()
        }
        _ => {
            if let Some(c) = h.comps.as_mut() {
                c.refresh(true);
            }
            h.comps
                .iter()
                .flat_map(|c| c.iter())
                .filter_map(|c| {
                    Some(Sensor { hardware: String::new(), label: c.label().to_string(), value: c.temperature()?, max: c.max(), kind: "temp" })
                })
                .filter(|s| s.value > 0.0 && s.value < 150.0)
                .collect()
        }
    };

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
        lhm: sensors.iter().any(|s| !s.hardware.is_empty()),
        sensors,
        nvidia_smi: nvidia_ok,
    })
}
