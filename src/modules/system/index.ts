import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every, fmtBytes, fmtUptime, pageHeader } from "../../core/ui";
import "./style.css";

interface Info { os: string; os_version: string; host: string; cpu: string; cores: number; uptime: number }
interface Stats { cpu_usage: number; mem_total: number; mem_used: number }
interface Disk { name: string; mount: string; total: number; available: number }
interface Gpu { name: string; vendor: string; usage: number | null; mem_used: number | null; mem_total: number | null; power: number | null; power_limit: number | null; clock: number | null; clock_mem: number | null }
interface Proc { name: string; cpu: number; mem: number; count: number }
interface Details {
  cores: number[]; freq_mhz: number; swap_used: number; swap_total: number; procs_cpu: Proc[]; procs_mem: Proc[];
  net_rx: number; net_tx: number; gpus: Gpu[]; nvidia_smi: boolean;
}

const HISTORY = 60; // 2 minutes à un relevé toutes les 2 s
const rate = (b: number) => `${fmtBytes(b)}/s`;
const pct = (n: number | null | undefined) => (n == null ? "–" : `${n.toFixed(0)} %`);
const clamp = (n: number) => Math.max(0, Math.min(100, n));

/** Anneau de progression (SVG). */
function ring(value: number | null, color: string, size = 76, stroke = 8): string {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value == null ? 0 : clamp(value);
  return `<svg class="mon-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="--c:${color}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="mon-ring-bg"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="mon-ring-fg"
      stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - v / 100)).toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="50%" y="50%" dominant-baseline="central" text-anchor="middle">${value == null ? "–" : `${v.toFixed(0)}<tspan>%</tspan>`}</text>
  </svg>`;
}

/** Courbe d'historique remplie (SVG, s'étire sur toute la largeur). */
function spark(series: number[][], colors: string[], max?: number): string {
  const W = 300;
  const H = 60;
  const top = max ?? Math.max(1, ...series.flat());
  const paths = series
    .map((vals, i) => {
      if (vals.length < 2) return "";
      const pts = vals.map((v, j) => [(j / (HISTORY - 1)) * W + (HISTORY - vals.length) * (W / (HISTORY - 1)), H - (Math.min(v, top) / top) * (H - 4) - 2]);
      const line = pts.map(([x, y], j) => `${j ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
      const area = `${line}L${pts[pts.length - 1][0].toFixed(1)},${H}L${pts[0][0].toFixed(1)},${H}Z`;
      return `<path d="${area}" fill="${colors[i]}" opacity="0.16"/><path d="${line}" fill="none" stroke="${colors[i]}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
    })
    .join("");
  return `<svg class="mon-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${paths}</svg>`;
}

/** Met à jour un anneau déjà affiché (animation douce) ou le crée. */
function setRing(holder: HTMLElement, value: number | null, color: string, size = 76, stroke = 8) {
  const fg = holder.querySelector<SVGCircleElement>(".mon-ring-fg");
  const text = holder.querySelector("text");
  if (!fg || !text) {
    holder.innerHTML = ring(value, color, size, stroke);
    return;
  }
  const c = Number(fg.getAttribute("stroke-dasharray"));
  const v = value == null ? 0 : clamp(value);
  fg.setAttribute("stroke-dashoffset", (c * (1 - v / 100)).toFixed(1));
  text.innerHTML = value == null ? "–" : `${v.toFixed(0)}<tspan>%</tspan>`;
}

const C = { cpu: "var(--mon-cpu)", mem: "var(--mon-mem)", gpu: "var(--mon-gpu)", rx: "var(--mon-rx)", tx: "var(--mon-tx)" };

function diskRows(disks: Disk[]): string {
  return disks
    .map((d) => {
      const used = ((d.total - d.available) / d.total) * 100;
      const level = used > 90 ? "high" : used > 75 ? "mid" : "";
      return `<div class="mon-disk">
        <div class="mon-disk-icon">💽</div>
        <div class="grow">
          <div class="row"><b>${esc(d.mount)}${d.name && !/^[A-Z]:?\\?$/.test(d.name) ? ` <span class="sub">${esc(d.name)}</span>` : ""}</b><span class="sub">${fmtBytes(d.available)} libres sur ${fmtBytes(d.total)}</span></div>
          <div class="mon-bar ${level}"><div style="width:${used.toFixed(1)}%"></div></div>
        </div>
      </div>`;
    })
    .join("");
}

function procRows(list: Proc[], by: "cpu" | "mem"): string {
  const top = Math.max(...list.map((p) => (by === "cpu" ? p.cpu : p.mem)), by === "cpu" ? 5 : 1);
  return list
    .map((p) => {
      const v = by === "cpu" ? p.cpu : p.mem;
      return `<div class="mon-proc">
        <span class="mon-proc-av">${esc((p.name[0] ?? "?").toUpperCase())}</span>
        <div class="grow"><div class="row"><span class="ellipsis mon-proc-name">${esc(p.name)}${p.count > 1 ? ` <span class="sub">×${p.count}</span>` : ""}</span>
          <b>${by === "cpu" ? `${p.cpu.toFixed(1)} %` : fmtBytes(p.mem)}</b></div>
          <div class="mon-bar thin" style="--bar:${by === "cpu" ? C.cpu : C.mem}"><div style="width:${((v / top) * 100).toFixed(0)}%"></div></div></div>
      </div>`;
    })
    .join("");
}

function gpuCard(g: Gpu, hist: number[]): string {
  const mem = g.mem_used != null && g.mem_total ? (g.mem_used / g.mem_total) * 100 : null;
  const facts = [
    mem != null ? ["Mémoire vidéo", `${fmtBytes(g.mem_used!)} / ${fmtBytes(g.mem_total!)}`] : null,
    g.clock != null ? ["Fréquence", `${g.clock.toFixed(0)} MHz`] : null,
    g.power != null ? ["Consommation", `${g.power.toFixed(0)} W${g.power_limit ? ` / ${g.power_limit.toFixed(0)} W` : ""}`] : null,
  ].filter(Boolean) as [string, string][];
  return `<div class="mon-card">
    <div class="mon-card-top">${ring(g.usage, C.gpu)}
      <div class="grow"><div class="label">Carte graphique</div><div class="mon-big">${pct(g.usage)}</div>
      <div class="sub ellipsis" title="${esc(g.name)}">${esc(g.name)}</div></div></div>
    ${mem != null ? `<div class="stat-line"><span>Mémoire vidéo</span><b>${mem.toFixed(0)} %</b></div><div class="mon-bar" style="--bar:${C.gpu}"><div style="width:${mem.toFixed(0)}%"></div></div>` : ""}
    ${spark([hist], [C.gpu], 100)}
    ${facts.length > 1 ? `<div class="mon-facts">${facts.slice(1).map(([k, v]) => `<div><span class="sub">${k}</span><b>${v}</b></div>`).join("")}</div>` : ""}
  </div>`;
}

/** Widgets : anneaux processeur / mémoire (+ carte graphique, + disques). */
function gauges(el: HTMLElement, ctx: ModuleContext, size: "small" | "medium" | "large") {
  el.innerHTML = `<div class="mon-w mon-w-${size}"><div class="mon-w-rings" data-rings></div>${size === "large" ? `<div class="mon-w-disks" data-disks></div>` : ""}</div>`;
  const q = (s: string) => el.querySelector<HTMLElement>(s)!;
  if (size === "large") ctx.invoke<Disk[]>("list_disks").then((d) => (q("[data-disks]").innerHTML = diskRows(d.slice(0, 3)))).catch(() => {});
  let gpu: Gpu | null = null;
  let tick = 0;
  return every(2000, async () => {
    const s = await ctx.invoke<Stats>("system_stats");
    if (size !== "small" && !(tick++ % 2)) {
      gpu = (await ctx.invoke<Details>("system_details").catch(() => null))?.gpus[0] ?? null;
    }
    const mem = (s.mem_used / s.mem_total) * 100;
    const items: [string, number | null, string, string][] = [
      ["Processeur", s.cpu_usage, C.cpu, ""],
      ["Mémoire", mem, C.mem, fmtBytes(s.mem_used)],
    ];
    if (size !== "small" && gpu) items.push(["Graphique", gpu.usage, C.gpu, gpu.mem_used != null ? `${fmtBytes(gpu.mem_used)} VRAM` : ""]);
    q("[data-rings]").innerHTML = items
      .map(([label, v, color, sub]) => `<div class="mon-w-item">${ring(v, color, size === "small" ? 64 : 70, 7)}<b>${label}</b>${sub ? `<span class="sub">${sub}</span>` : ""}</div>`)
      .join("");
  });
}

const module: EssentialsModule = {
  id: "system",
  name: "Moniteur",
  description: "Processeur, carte graphique, mémoire, réseau, disques et programmes gourmands en temps réel.",
  icon: "📊",
  version: "3.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  permissions: ["system.info"],
  default: true,

  full: async (el, ctx) => {
    const info = await ctx.invoke<Info>("system_info");
    el.innerHTML =
      pageHeader("Moniteur", `${esc(info.os)} ${esc(info.os_version)} · ${esc(info.host)} · allumé depuis ${fmtUptime(info.uptime)}`) +
      `<div class="mon2">
        <div class="mon-hero">
          <div class="mon-card"><div class="mon-card-top"><div data-cpu-ring>${ring(null, C.cpu)}</div>
            <div class="grow"><div class="label">Processeur</div><div class="mon-big" data-cpu>–</div>
            <div class="sub ellipsis" title="${esc(info.cpu)}">${esc(info.cpu)}</div></div></div>
            <div data-cpu-spark>${spark([], [])}</div>
            <div class="mon-facts"><div><span class="sub">Fréquence</span><b data-freq>–</b></div><div><span class="sub">Cœurs logiques</span><b>${info.cores}</b></div></div></div>
          <div class="mon-card"><div class="mon-card-top"><div data-mem-ring>${ring(null, C.mem)}</div>
            <div class="grow"><div class="label">Mémoire</div><div class="mon-big" data-mem>–</div><div class="sub" data-mem-s>&nbsp;</div></div></div>
            <div data-mem-spark>${spark([], [])}</div>
            <div class="mon-facts"><div><span class="sub">Disponible</span><b data-mem-free>–</b></div><div><span class="sub">Fichier d'échange</span><b data-swap>–</b></div></div></div>
          <div class="mon-card"><div class="mon-card-top"><div class="mon-net-icon">⇅</div>
            <div class="grow"><div class="label">Réseau</div>
              <div class="mon-net"><span style="color:${C.rx}">↓</span><b data-rx>–</b></div>
              <div class="mon-net"><span style="color:${C.tx}">↑</span><b data-tx>–</b></div></div></div>
            <div data-net-spark>${spark([], [])}</div>
            <div class="mon-legend"><span><i style="background:${C.rx}"></i>Reçu</span><span><i style="background:${C.tx}"></i>Envoyé</span><span class="sub">Tous les adaptateurs · 2 min</span></div></div>
          <div class="mon-gpus" data-gpus></div>
        </div>
        <div class="mon-cols">
          <section class="mon-panel"><div class="mon-panel-head"><h2>Cœurs du processeur</h2><span class="sub">utilisation de chaque cœur</span></div><div class="mon-cores" data-cores></div></section>
          <section class="mon-panel"><div class="mon-panel-head"><h2>Disques</h2></div><div data-disks><p class="sub">Lecture…</p></div></section>
        </div>
        <div class="mon-cols">
          <section class="mon-panel"><div class="mon-panel-head"><h2>Qui utilise le processeur</h2><button class="chip" data-taskmgr>Gestionnaire de tâches →</button></div><div data-pcpu></div></section>
          <section class="mon-panel"><div class="mon-panel-head"><h2>Qui utilise la mémoire</h2><span class="mon-self" data-self title="EssentialsApp et ses pages web (WebView2)" hidden></span><button class="chip" data-taskmgr>Gestionnaire de tâches →</button></div><div data-pmem></div></section>
        </div>
      </div>`;
    const q = (s: string) => el.querySelector<HTMLElement>(s)!;
    el.querySelectorAll<HTMLElement>("[data-taskmgr]").forEach((b) => (b.onclick = () => ctx.openModule("taskmgr")));
    ctx.invoke<Disk[]>("list_disks").then((d) => (q("[data-disks]").innerHTML = diskRows(d))).catch(() => {});
    const h = { cpu: [] as number[], mem: [] as number[], rx: [] as number[], tx: [] as number[], gpu: [] as number[][] };
    const push = (a: number[], v: number) => (a.push(v), a.length > HISTORY && a.shift());
    // Mémoire de l'app elle-même (et de ses pages web), toutes les 5 s.
    const stopSelf = every(5000, async () => {
      const m = await ctx.invoke<{ bytes: number; web_views: number }>("app_memory");
      const chip = q("[data-self]");
      chip.hidden = false;
      chip.textContent = `EssentialsApp : ${Math.round(m.bytes / 1024 ** 2)} Mo`;
    });
    const stopStats = every(2000, async () => {
      const [s, d] = await Promise.all([ctx.invoke<Stats>("system_stats"), ctx.invoke<Details>("system_details").catch(() => null)]);
      const mem = (s.mem_used / s.mem_total) * 100;
      push(h.cpu, s.cpu_usage);
      push(h.mem, mem);
      setRing(q("[data-cpu-ring]"), s.cpu_usage, C.cpu);
      q("[data-cpu]").textContent = `${s.cpu_usage.toFixed(0)} %`;
      q("[data-cpu-spark]").innerHTML = spark([h.cpu], [C.cpu], 100);
      setRing(q("[data-mem-ring]"), mem, C.mem);
      q("[data-mem]").textContent = fmtBytes(s.mem_used);
      q("[data-mem-s]").textContent = `sur ${fmtBytes(s.mem_total)}`;
      q("[data-mem-free]").textContent = fmtBytes(s.mem_total - s.mem_used);
      q("[data-mem-spark]").innerHTML = spark([h.mem], [C.mem], 100);
      if (!d) return;
      push(h.rx, d.net_rx);
      push(h.tx, d.net_tx);
      q("[data-freq]").textContent = d.freq_mhz ? `${(d.freq_mhz / 1000).toFixed(2)} GHz` : "–";
      q("[data-swap]").textContent = d.swap_total ? `${fmtBytes(d.swap_used)} / ${fmtBytes(d.swap_total)}` : "–";
      q("[data-rx]").textContent = rate(d.net_rx);
      q("[data-tx]").textContent = rate(d.net_tx);
      q("[data-net-spark]").innerHTML = spark([h.rx, h.tx], [C.rx, C.tx]);
      d.gpus.forEach((g, i) => push((h.gpu[i] ??= []), g.usage ?? 0));
      q("[data-gpus]").innerHTML = d.gpus.length
        ? d.gpus.map((g, i) => gpuCard(g, h.gpu[i] ?? [])).join("")
        : `<div class="mon-card"><div class="label">Carte graphique</div><p class="sub">Aucune carte graphique détectée.</p></div>`;
      q("[data-cores]").innerHTML = d.cores
        .map((c, i) => `<div class="mon-core" title="Cœur ${i + 1} : ${c.toFixed(0)} %"><div class="mon-core-bar"><div style="height:${clamp(c).toFixed(0)}%"></div></div><span>${i + 1}</span></div>`)
        .join("");
      q("[data-pcpu]").innerHTML = procRows(d.procs_cpu, "cpu");
      q("[data-pmem]").innerHTML = procRows(d.procs_mem, "mem");
    });
    return () => (stopSelf(), stopStats());
  },

  widgets: {
    small: (el, ctx) => gauges(el, ctx, "small"),
    medium: (el, ctx) => gauges(el, ctx, "medium"),
    large: (el, ctx) => gauges(el, ctx, "large"),
  },
};

export default module;
