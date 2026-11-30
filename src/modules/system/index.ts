import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every, fmtBytes, fmtUptime, meter, pageHeader } from "../../core/ui";

interface Info { os: string; os_version: string; host: string; cpu: string; cores: number; uptime: number }
interface Stats { cpu_usage: number; mem_total: number; mem_used: number }
interface Disk { name: string; mount: string; total: number; available: number }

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
    ${withDisks ? `<div class="mt" data-disks></div>` : ""}`;
  const q = (s: string) => el.querySelector<HTMLElement>(s)!;
  if (withDisks) {
    ctx.invoke<Disk[]>("list_disks").then((d) => (q("[data-disks]").innerHTML = diskRows(d.slice(0, 3))));
  }
  return every(2000, async () => {
    const s = await ctx.invoke<Stats>("system_stats");
    const mem = (s.mem_used / s.mem_total) * 100;
    q("[data-cpu]").textContent = `${s.cpu_usage.toFixed(0)} %`;
    q("[data-cpu-m]").innerHTML = meter(s.cpu_usage);
    q("[data-mem]").textContent = `${mem.toFixed(0)} % · ${fmtBytes(s.mem_used)}`;
    q("[data-mem-m]").innerHTML = meter(mem);
  });
}

const module: EssentialsModule = {
  id: "system",
  name: "Moniteur",
  description: "Processeur, mémoire, disques et infos de ton PC en temps réel.",
  icon: "📊",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  permissions: ["system.info"],
  default: true,

  full: async (el, ctx) => {
    const info = await ctx.invoke<Info>("system_info");
    el.innerHTML =
      pageHeader("Moniteur", "Vue d'ensemble de ton ordinateur") +
      `<div class="grid">
        <div class="card"><div class="label">Système</div><div class="value">${esc(info.os)} ${esc(info.os_version)}</div><div class="sub">${esc(info.host)}</div></div>
        <div class="card"><div class="label">Processeur</div><div class="value" data-cpu>–</div><div data-cpu-m></div><div class="sub">${esc(info.cpu)} · ${info.cores} cœurs</div></div>
        <div class="card"><div class="label">Mémoire</div><div class="value" data-mem>–</div><div data-mem-m></div><div class="sub" data-mem-s></div></div>
        <div class="card"><div class="label">Allumé depuis</div><div class="value">${fmtUptime(info.uptime)}</div></div>
      </div>
      <section class="panel"><h2>Disques</h2><div data-disks></div></section>`;
    const q = (s: string) => el.querySelector<HTMLElement>(s)!;
    ctx.invoke<Disk[]>("list_disks").then((d) => (q("[data-disks]").innerHTML = diskRows(d)));
    return every(2000, async () => {
      const s = await ctx.invoke<Stats>("system_stats");
      const mem = (s.mem_used / s.mem_total) * 100;
      q("[data-cpu]").textContent = `${s.cpu_usage.toFixed(0)} %`;
      q("[data-cpu-m]").innerHTML = meter(s.cpu_usage);
      q("[data-mem]").textContent = `${mem.toFixed(0)} %`;
      q("[data-mem-m]").innerHTML = meter(mem);
      q("[data-mem-s]").textContent = `${fmtBytes(s.mem_used)} / ${fmtBytes(s.mem_total)}`;
    });
  },

  widgets: {
    small: (el, ctx) => gauges(el, ctx, false),
    medium: (el, ctx) => gauges(el, ctx, false),
    large: (el, ctx) => gauges(el, ctx, true),
  },
};

export default module;
