import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every, fmtBytes, fmtUptime, meter, pageHeader } from "../../core/ui";

interface Info { os: string; os_version: string; host: string; cpu: string; cores: number; uptime: number }
interface Stats { cpu_usage: number; mem_total: number; mem_used: number }
interface Disk { name: string; mount: string; total: number; available: number }
interface Gpu { name: string; vendor: string; usage: number | null; mem_used: number | null; mem_total: number | null; temp: number | null; power: number | null; power_limit: number | null; fan: number | null; clock: number | null; clock_mem: number | null }
interface Sensor { hardware: string; label: string; value: number; max: number | null; kind: "temp" | "fan" | "power" }
interface Proc { name: string; cpu: number; mem: number; count: number }
interface Details {
  cores: number[]; freq_mhz: number; swap_used: number; swap_total: number; procs_cpu: Proc[]; procs_mem: Proc[];
  net_rx: number; net_tx: number; gpus: Gpu[]; sensors: Sensor[]; lhm: boolean; nvidia_smi: boolean;
}

/** Couleur d'une température : vert, orange, rouge. */
const heat = (t: number) => (t >= 85 ? "hot" : t >= 70 ? "warm" : "cool");
const deg = (t: number | null | undefined) => (t == null ? "–" : `${t.toFixed(0)} °C`);
const rate = (b: number) => `${fmtBytes(b)}/s`;
const pct = (n: number | null | undefined) => (n == null ? "–" : `${n.toFixed(0)} %`);

function gpuCard(g: Gpu): string {
  const mem = g.mem_used != null && g.mem_total ? (g.mem_used / g.mem_total) * 100 : null;
  const facts = [
    g.clock != null ? ["Fréquence", `${g.clock.toFixed(0)} MHz`] : null,
    g.clock_mem != null ? ["Mémoire", `${g.clock_mem.toFixed(0)} MHz`] : null,
    g.power != null ? ["Consommation", `${g.power.toFixed(0)} W${g.power_limit ? ` / ${g.power_limit.toFixed(0)}` : ""}`] : null,
    g.fan != null ? ["Ventilateur", `${g.fan.toFixed(0)} %`] : null,
  ].filter(Boolean) as [string, string][];
  return `<div class="card gpu-card">
    <div class="row"><div class="label grow">Carte graphique</div>${g.temp != null ? `<span class="temp-pill ${heat(g.temp)}">${deg(g.temp)}</span>` : ""}</div>
    <div class="value small ellipsis" title="${esc(g.name)}">${esc(g.name)}</div>
    <div class="stat-line"><span>Utilisation</span><b>${pct(g.usage)}</b></div>${g.usage != null ? meter(g.usage) : ""}
    ${mem != null ? `<div class="stat-line"><span>Mémoire vidéo</span><b>${fmtBytes(g.mem_used!)} / ${fmtBytes(g.mem_total!)}</b></div>${meter(mem)}` : ""}
    ${facts.length ? `<div class="gpu-facts">${facts.map(([k, v]) => `<div><span class="sub">${k}</span><b>${v}</b></div>`).join("")}</div>` : ""}
  </div>`;
}

function sensorsHtml(d: Details): string {
  const temps = d.sensors.filter((s) => s.kind === "temp");
  const fans = d.sensors.filter((s) => s.kind === "fan" && s.value > 0);
  if (!temps.length && !fans.length) {
    return `<p class="sub">Windows ne donne pas la température du processeur aux applications.
      Lance <b>LibreHardwareMonitor</b> (gratuit, open source) et active <b>Options → Remote Web Server</b> :
      toutes les températures et les ventilateurs apparaîtront ici.${d.gpus.some((g) => g.temp != null) ? " La température de la carte graphique est déjà affichée au-dessus." : ""}</p>
      <button class="btn secondary small" data-lhm>Télécharger LibreHardwareMonitor</button>`;
  }
  // Regroupé par matériel (processeur, carte graphique, disques…).
  const groups = new Map<string, Sensor[]>();
  for (const s of [...temps, ...fans]) groups.set(s.hardware || "Capteurs", [...(groups.get(s.hardware || "Capteurs") ?? []), s]);
  return `<div class="sensor-groups">${[...groups]
    .map(([hw, list]) => `<div class="sensor-group"><div class="sensor-hw ellipsis" title="${esc(hw)}">${esc(hw)}</div>${list
      .slice(0, 8)
      .map((s) => `<div class="sensor"><span class="ellipsis">${esc(s.label)}</span>${
        s.kind === "temp"
          ? `<span class="temp-pill ${heat(s.value)}">${deg(s.value)}</span>${s.max != null ? `<span class="sub">max ${deg(s.max)}</span>` : "<span></span>"}`
          : `<b>${s.value.toFixed(0)} tr/min</b><span></span>`
      }</div>`)
      .join("")}</div>`)
    .join("")}</div>`;
}

function procTable(list: Proc[], by: "cpu" | "mem"): string {
  return `<div class="proc-list">${list
    .map((p) => `<div class="proc"><span class="ellipsis">${esc(p.name)}${p.count > 1 ? ` <span class="sub">×${p.count}</span>` : ""}</span>
      <b>${by === "cpu" ? `${p.cpu.toFixed(1)} %` : fmtBytes(p.mem)}</b></div>`)
    .join("")}</div>`;
}

/** Plus chaude température du processeur trouvée (pour les widgets). */
const cpuTemp = (d: Details) => {
  const t = d.sensors.filter((s) => s.kind === "temp" && /cpu|core|package|tctl|ryzen|intel/i.test(`${s.hardware} ${s.label}`) && !/gpu|nvidia|radeon/i.test(s.hardware));
  return t.length ? Math.max(...t.map((s) => s.value)) : null;
};

function diskRows(disks: Disk[]): string {
  return disks
    .map((d) => {
      const pct = ((d.total - d.available) / d.total) * 100;
      return `<div class="disk"><div class="row"><strong>${esc(d.mount)}</strong>
        <span>${fmtBytes(d.available)} libres / ${fmtBytes(d.total)}</span></div>${meter(pct)}</div>`;
    })
    .join("");
}

/** Mini-jauges CPU / RAM, rafraîchies toutes les 2 s. */
function gauges(el: HTMLElement, ctx: ModuleContext, withDisks: boolean) {
  el.innerHTML = `<div class="stat-line"><span>Processeur</span><b data-cpu>–</b></div><div data-cpu-m></div>
    <div class="stat-line"><span>Mémoire</span><b data-mem>–</b></div><div data-mem-m></div>
    <div data-gpu-w></div>
    ${withDisks ? `<div class="mt" data-disks></div>` : ""}`;
  const q = (s: string) => el.querySelector<HTMLElement>(s)!;
  if (withDisks) {
    ctx.invoke<Disk[]>("list_disks").then((d) => (q("[data-disks]").innerHTML = diskRows(d.slice(0, 3))));
  }
  let tick = 0;
  return every(2000, async () => {
    const s = await ctx.invoke<Stats>("system_stats");
    const mem = (s.mem_used / s.mem_total) * 100;
    q("[data-cpu]").textContent = `${s.cpu_usage.toFixed(0)} %`;
    q("[data-cpu-m]").innerHTML = meter(s.cpu_usage);
    q("[data-mem]").textContent = `${mem.toFixed(0)} % · ${fmtBytes(s.mem_used)}`;
    q("[data-mem-m]").innerHTML = meter(mem);
    // Carte graphique et températures : relevé plus complet, un sur deux.
    if (!(tick++ % 2)) {
      const d = await ctx.invoke<Details>("system_details").catch(() => null);
      const g = d?.gpus[0];
      const t = d ? cpuTemp(d) : null;
      q("[data-gpu-w]").innerHTML =
        (g ? `<div class="stat-line"><span>Carte graphique</span><b>${pct(g.usage)}${g.temp != null ? ` · ${deg(g.temp)}` : ""}</b></div>${g.usage != null ? meter(g.usage) : ""}` : "") +
        (t != null ? `<div class="stat-line"><span>Température CPU</span><b class="temp-txt ${heat(t)}">${deg(t)}</b></div>` : "");
    }
  });
}

const module: EssentialsModule = {
  id: "system",
  name: "Moniteur",
  description: "Processeur, carte graphique, températures, mémoire, réseau, disques et programmes gourmands en temps réel.",
  icon: "📊",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  permissions: ["system.info"],
  default: true,

  full: async (el, ctx) => {
    const info = await ctx.invoke<Info>("system_info");
    el.innerHTML =
      pageHeader("Moniteur", `${esc(info.os)} ${esc(info.os_version)} · ${esc(info.host)} · allumé depuis ${fmtUptime(info.uptime)}`) +
      `<div class="grid mon-top">
        <div class="card"><div class="row"><div class="label grow">Processeur</div><span data-cpu-t></span></div><div class="value" data-cpu>–</div><div data-cpu-m></div>
          <div class="sub ellipsis" title="${esc(info.cpu)}">${esc(info.cpu)}</div><div class="sub"><span data-freq></span>${info.cores} cœurs logiques</div></div>
        <div class="card"><div class="label">Mémoire</div><div class="value" data-mem>–</div><div data-mem-m></div><div class="sub" data-mem-s></div><div class="sub" data-swap></div></div>
        <div class="card"><div class="label">Réseau</div><div class="net"><span>↓</span><b data-rx>–</b></div><div class="net"><span>↑</span><b data-tx>–</b></div><div class="sub">Tous les adaptateurs</div></div>
      </div>
      <div class="grid mon-gpus" data-gpus></div>
      <div class="mon-cols">
        <section class="panel"><h2>Températures et ventilateurs</h2><div data-sensors><p class="sub">Lecture des capteurs…</p></div></section>
        <section class="panel"><h2>Cœurs du processeur</h2><div class="cores" data-cores></div></section>
      </div>
      <div class="mon-cols">
        <section class="panel"><h2>Qui utilise le processeur</h2><div data-pcpu></div></section>
        <section class="panel"><h2>Qui utilise la mémoire</h2><div data-pmem></div></section>
      </div>
      <section class="panel"><h2>Disques</h2><div data-disks></div></section>`;
    const q = (s: string) => el.querySelector<HTMLElement>(s)!;
    ctx.invoke<Disk[]>("list_disks").then((d) => (q("[data-disks]").innerHTML = diskRows(d)));
    let sensorsKey = "";
    return every(2000, async () => {
      const [s, d] = await Promise.all([ctx.invoke<Stats>("system_stats"), ctx.invoke<Details>("system_details").catch(() => null)]);
      const mem = (s.mem_used / s.mem_total) * 100;
      q("[data-cpu]").textContent = `${s.cpu_usage.toFixed(0)} %`;
      q("[data-cpu-m]").innerHTML = meter(s.cpu_usage);
      q("[data-mem]").textContent = `${mem.toFixed(0)} %`;
      q("[data-mem-m]").innerHTML = meter(mem);
      q("[data-mem-s]").textContent = `${fmtBytes(s.mem_used)} / ${fmtBytes(s.mem_total)}`;
      if (!d) return;
      const t = cpuTemp(d);
      q("[data-cpu-t]").innerHTML = t != null ? `<span class="temp-pill ${heat(t)}">${deg(t)}</span>` : "";
      q("[data-freq]").textContent = d.freq_mhz ? `${(d.freq_mhz / 1000).toFixed(2)} GHz · ` : "";
      q("[data-swap]").textContent = d.swap_total ? `Fichier d'échange : ${fmtBytes(d.swap_used)} / ${fmtBytes(d.swap_total)}` : "";
      q("[data-rx]").textContent = rate(d.net_rx);
      q("[data-tx]").textContent = rate(d.net_tx);
      q("[data-gpus]").innerHTML = d.gpus.length ? d.gpus.map(gpuCard).join("") : `<div class="card"><div class="label">Carte graphique</div><p class="sub">Aucune carte graphique détectée.</p></div>`;
      q("[data-cores]").innerHTML = d.cores
        .map((c, i) => `<div class="core" title="Cœur ${i + 1} : ${c.toFixed(0)} %"><div class="core-bar"><div style="height:${Math.min(100, c).toFixed(0)}%"></div></div><span>${i + 1}</span></div>`)
        .join("");
      // Les capteurs : redessinés seulement si la liste change (pour garder le bouton cliquable).
      const html = sensorsHtml(d);
      if (html !== sensorsKey) {
        sensorsKey = html;
        q("[data-sensors]").innerHTML = html;
        q("[data-sensors]").querySelector<HTMLElement>("[data-lhm]")?.addEventListener("click", () =>
          import("@tauri-apps/api/core").then(({ invoke }) => invoke("open_url", { url: "https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases" })),
        );
      }
      q("[data-pcpu]").innerHTML = procTable(d.procs_cpu, "cpu");
      q("[data-pmem]").innerHTML = procTable(d.procs_mem, "mem");
    });
  },

  widgets: {
    small: (el, ctx) => gauges(el, ctx, false),
    medium: (el, ctx) => gauges(el, ctx, false),
    large: (el, ctx) => gauges(el, ctx, true),
  },
};

export default module;
