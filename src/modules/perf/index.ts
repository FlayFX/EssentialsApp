import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every, fmtBytes } from "../../core/ui";
import "./style.css";

/**
 * Performances du PC : un coup d'œil pour savoir si le PC est à l'aise,
 * ce qui le charge (processeur, mémoire, carte graphique, réseau) et quels
 * programmes en sont responsables. Mis en pause pendant les jeux.
 */

interface Stats { cpu_usage: number; mem_total: number; mem_used: number }
interface Gpu { name: string; usage: number | null; mem_used: number | null; mem_total: number | null }
interface Proc { name: string; cpu: number; mem: number; count: number }
interface Details { freq_mhz: number; procs_cpu: Proc[]; procs_mem: Proc[]; net_rx: number; net_tx: number; gpus: Gpu[] }

type Size = "small" | "medium" | "large" | "full";
const N = 40;
const C = { cpu: "#ff8a3d", mem: "#8b5cf6", gpu: "#22c55e", net: "#0ea5e9" };
const clamp = (n: number) => Math.max(0, Math.min(100, n));
const rate = (b: number) => `${fmtBytes(b)}/s`;

function spark(vals: number[], color: string, max = 100): string {
  if (vals.length < 2) return `<svg class="pf-spark" style="width:100%;height:34px" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"></svg>`;
  const top = Math.max(max, 1);
  const shifted = vals.map((v, i) => `${((i / (vals.length - 1)) * 100).toFixed(2)},${(30 - (Math.min(v, top) / top) * 28 - 1).toFixed(2)}`);
  return `<svg class="pf-spark" style="width:100%;height:34px" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
    <path d="M${shifted[0].split(",")[0]},30 L${shifted.join(" L")} L100,30 Z" fill="${color}" opacity=".18"/>
    <polyline points="${shifted.join(" ")}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}

/** État général à partir de la ressource la plus chargée. */
function verdict(cpu: number, mem: number, gpu: number | null): { label: string; cls: string; hint: string } {
  const worst = Math.max(cpu, mem, gpu ?? 0);
  const what = worst === cpu ? "le processeur" : worst === mem ? "la mémoire" : "la carte graphique";
  if (worst >= 90) return { label: "Saturé", cls: "bad", hint: `${what[0].toUpperCase()}${what.slice(1)} est au maximum : le PC peut ralentir.` };
  if (worst >= 70) return { label: "Chargé", cls: "warn", hint: `${what[0].toUpperCase()}${what.slice(1)} travaille beaucoup.` };
  return { label: "Fluide", cls: "ok", hint: "Ton PC a de la marge." };
}

function perf(el: HTMLElement, ctx: ModuleContext, size: Size) {
  const h = { cpu: [] as number[], mem: [] as number[], gpu: [] as number[], net: [] as number[] };
  const push = (a: number[], v: number) => (a.push(v), a.length > N && a.shift());
  let last: { s: Stats; d: Details | null } | null = null;

  const row = (key: keyof typeof C, label: string, value: string, sub: string, pct: number | null, hist: number[], max = 100) =>
    `<div class="pf-row" style="--c:${C[key]}">
      <div class="pf-row-top"><span class="pf-lbl">${label}</span><b class="pf-val">${value}</b></div>
      ${size === "small" ? `<div class="pf-bar"><i style="width:${clamp(pct ?? 0)}%"></i></div>` : `${spark(hist, C[key], max)}<span class="pf-sub sub ellipsis">${sub}</span>`}
    </div>`;

  const draw = () => {
    if (!last) {
      el.innerHTML = `<div class="pf pf-${size}"><div class="pf-head"><span class="pf-pill sk">…</span></div><p class="sub">Mesure en cours…</p></div>`;
      return;
    }
    const { s, d } = last;
    const mem = (s.mem_used / s.mem_total) * 100;
    const g = d?.gpus[0] ?? null;
    const v = verdict(s.cpu_usage, mem, g?.usage ?? null);
    const netMax = Math.max(1, ...h.net) * 1.2;
    const top = d ? [...d.procs_cpu].sort((a, b) => b.cpu - a.cpu)[0] : null;
    const hogs = d ? mergeHogs(d) : [];
    el.innerHTML = `<div class="pf pf-${size}">
      <div class="pf-head">
        <span class="pf-pill ${v.cls}"><i></i>${v.label}</span>
        ${size === "small" ? "" : `<span class="sub ellipsis pf-hint">${esc(v.hint)}${top && top.cpu >= 10 ? ` Le plus actif : ${esc(top.name.replace(/\.exe$/i, ""))} (${top.cpu.toFixed(0)} %).` : ""}</span>`}
      </div>
      <div class="pf-grid">
        ${row("cpu", "Processeur", `${s.cpu_usage.toFixed(0)} %`, d?.freq_mhz ? `${(d.freq_mhz / 1000).toFixed(2)} GHz` : "", s.cpu_usage, h.cpu)}
        ${row("mem", "Mémoire", `${mem.toFixed(0)} %`, `${fmtBytes(s.mem_used)} sur ${fmtBytes(s.mem_total)}`, mem, h.mem)}
        ${g ? row("gpu", "Carte graphique", g.usage == null ? "–" : `${g.usage.toFixed(0)} %`, g.mem_used != null && g.mem_total ? `${fmtBytes(g.mem_used)} de mémoire vidéo` : esc(g.name), g.usage, h.gpu) : ""}
        ${size !== "small" && d ? row("net", "Réseau", rate(d.net_rx), `Envoi ${rate(d.net_tx)}`, null, h.net, netMax) : ""}
      </div>
      ${size === "large" || size === "full" ? `<div class="pf-hogs"><div class="pf-hogs-head"><b>Les plus gourmands</b><button class="chip small" data-tm>Gestionnaire de tâches</button></div>
        ${hogs.length ? hogs.slice(0, size === "full" ? 8 : 4).map((p) => `<div class="pf-hog"><span class="pf-hog-ico" aria-hidden="true">${esc(p.name.slice(0, 1).toUpperCase())}</span>
          <span class="ellipsis grow">${esc(p.name.replace(/\.exe$/i, ""))}${p.count > 1 ? ` <span class="sub">×${p.count}</span>` : ""}</span>
          <span class="pf-hog-v" title="Processeur">${p.cpu.toFixed(0)} %</span><span class="pf-hog-v sub" title="Mémoire">${fmtBytes(p.mem)}</span></div>`).join("") : `<p class="sub">Rien de gourmand pour l'instant.</p>`}
      </div>` : ""}
    </div>`;
    el.querySelector<HTMLElement>("[data-tm]")?.addEventListener("click", () => ctx.openModule("taskmgr"));
  };

  const tick = async () => {
    const [s, d] = await Promise.all([ctx.invoke<Stats>("system_stats"), size === "small" ? Promise.resolve(null) : ctx.invoke<Details>("system_details").catch(() => null)]);
    let det = d;
    if (size === "small" && !last?.d) det = await ctx.invoke<Details>("system_details").catch(() => null);
    push(h.cpu, s.cpu_usage);
    push(h.mem, (s.mem_used / s.mem_total) * 100);
    const g = (det ?? last?.d)?.gpus[0];
    if (g?.usage != null) push(h.gpu, g.usage);
    if (det) push(h.net, det.net_rx);
    last = { s, d: det ?? last?.d ?? null };
    if (el.isConnected) draw();
  };
  draw();
  tick().catch(() => {});
  return every(2000, tick);
}

/** Programmes les plus gourmands : processeur d'abord, puis mémoire. */
function mergeHogs(d: Details): Proc[] {
  const m = new Map<string, Proc>();
  for (const p of [...d.procs_cpu, ...d.procs_mem]) m.set(p.name, { ...p, cpu: Math.max(p.cpu, m.get(p.name)?.cpu ?? 0), mem: Math.max(p.mem, m.get(p.name)?.mem ?? 0) });
  return [...m.values()].sort((a, b) => b.cpu - a.cpu || b.mem - a.mem);
}

const module: EssentialsModule = {
  id: "perf",
  name: "Performances",
  description: "Ton PC est-il à l'aise ? Processeur, mémoire, carte graphique et réseau en direct, et les programmes qui le chargent.",
  icon: "⚡",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  permissions: ["system.info"],
  default: true,
  full: (el, ctx) => {
    el.innerHTML = `<section class="panel pf-full"></section>`;
    return perf(el.querySelector<HTMLElement>(".pf-full")!, ctx, "full");
  },
  widgets: {
    small: (el, ctx) => perf(el, ctx, "small"),
    medium: (el, ctx) => perf(el, ctx, "medium"),
    large: (el, ctx) => perf(el, ctx, "large"),
  },
};

export default module;
