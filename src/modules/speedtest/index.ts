import { Channel } from "@tauri-apps/api/core";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";
import "./style.css";

interface Progress {
  phase: "ping" | "download" | "upload" | "done"; mbps: number; progress: number;
  ping: number | null; jitter: number | null; download: number | null; upload: number | null;
}
interface Result { ping: number; jitter: number; download: number; upload: number; server: string; isp: string }
interface Saved extends Result { at: number }

// ---------- État partagé (un seul test à la fois, visible partout) ----------
const st = {
  running: false,
  phase: "idle" as Progress["phase"] | "idle",
  mbps: 0,
  progress: 0,
  ping: null as number | null,
  jitter: null as number | null,
  download: null as number | null,
  upload: null as number | null,
  samples: { download: [] as number[], upload: [] as number[] },
  result: null as Result | null,
  error: "",
};
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());

function history(ctx: ModuleContext): Saved[] {
  return ctx.storage.get<Saved[]>("history", []);
}

async function start(ctx: ModuleContext) {
  if (st.running) return;
  Object.assign(st, { running: true, phase: "ping", mbps: 0, progress: 0, ping: null, jitter: null, download: null, upload: null, result: null, error: "" });
  st.samples = { download: [], upload: [] };
  notify();
  const ch = new Channel<Progress>();
  ch.onmessage = (p) => {
    st.phase = p.phase;
    st.mbps = p.mbps;
    st.progress = p.progress;
    st.ping = p.ping;
    st.jitter = p.jitter;
    st.download = p.download;
    st.upload = p.upload;
    if (p.phase === "download" || p.phase === "upload") st.samples[p.phase].push(p.mbps);
    notify();
  };
  try {
    const r = await ctx.invoke<Result>("speedtest_run", { onProgress: ch });
    st.result = r;
    Object.assign(st, { phase: "done", ping: r.ping, jitter: r.jitter, download: r.download, upload: r.upload, mbps: r.download });
    ctx.storage.set("history", [{ ...r, at: Date.now() }, ...history(ctx)].slice(0, 50));
  } catch (e) {
    st.error = String(e);
    st.phase = "idle";
  }
  st.running = false;
  notify();
}

// ---------- Mise en forme ----------
const fmtMbps = (n: number | null | undefined) => (n == null ? "–" : n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)).replace(".", ",");
const fmtMs = (n: number | null | undefined) => (n == null ? "–" : n < 10 ? n.toFixed(1).replace(".", ",") : n.toFixed(0));
const PHASES: Record<string, string> = { idle: "Prêt", ping: "Mesure de la latence…", download: "Téléchargement…", upload: "Envoi…", done: "Terminé" };

/** Graduations du cadran (échelle non linéaire, comme speedtest.net). */
const TICKS = [0, 5, 10, 50, 100, 250, 500, 1000];
function frac(v: number): number {
  if (v <= 0) return 0;
  for (let i = 1; i < TICKS.length; i++) {
    if (v <= TICKS[i]) return (i - 1 + (v - TICKS[i - 1]) / (TICKS[i] - TICKS[i - 1])) / (TICKS.length - 1);
  }
  return 1;
}
const SWEEP = 240;
const CX = 150, CY = 150, R = 118;
const pt = (deg: number, r = R) => [CX + r * Math.sin((deg * Math.PI) / 180), CY - r * Math.cos((deg * Math.PI) / 180)];
const ARC_LEN = (R * SWEEP * Math.PI) / 180;

function gaugeSvg(): string {
  const [x0, y0] = pt(-SWEEP / 2);
  const [x1, y1] = pt(SWEEP / 2);
  const arc = `M${x0.toFixed(1)},${y0.toFixed(1)} A${R},${R} 0 1 1 ${x1.toFixed(1)},${y1.toFixed(1)}`;
  const labels = TICKS.map((t, i) => {
    const [x, y] = pt(-SWEEP / 2 + (SWEEP * i) / (TICKS.length - 1), R - 30);
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" class="st-tick" text-anchor="middle" dominant-baseline="central">${t}</text>`;
  }).join("");
  return `<svg class="st-gauge" viewBox="0 0 300 260">
    <defs><linearGradient id="st-grad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="var(--st-a)"/><stop offset="1" stop-color="var(--st-b)"/></linearGradient></defs>
    <path d="${arc}" class="st-track"/>
    <path d="${arc}" class="st-fill" stroke="url(#st-grad)" stroke-dasharray="${ARC_LEN.toFixed(1)}" stroke-dashoffset="${ARC_LEN.toFixed(1)}" data-fill/>
    ${labels}
    <g class="st-needle" data-needle style="transform: rotate(${-SWEEP / 2}deg)">
      <path d="M${CX - 5},${CY - 58} L${CX},${CY - R + 26} L${CX + 5},${CY - 58} Z"/>
    </g>
  </svg>`;
}

/** Courbe du débit pendant la phase (SVG). */
function graph(dl: number[], ul: number[]): string {
  const W = 400, H = 70;
  const max = Math.max(1, ...dl, ...ul) * 1.1;
  const n = Math.max(40, dl.length, ul.length);
  const path = (v: number[]) => {
    if (v.length < 2) return "";
    const p = v.map((y, i) => `${i ? "L" : "M"}${((i / (n - 1)) * W).toFixed(1)},${(H - (y / max) * (H - 4)).toFixed(1)}`).join("");
    return { line: p, area: `${p}L${(((v.length - 1) / (n - 1)) * W).toFixed(1)},${H}L0,${H}Z` };
  };
  const draw = (v: number[], cls: string) => {
    const p = path(v);
    return p ? `<path d="${p.area}" class="st-g-area ${cls}"/><path d="${p.line}" class="st-g-line ${cls}"/>` : "";
  };
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="st-graph">${draw(dl, "dl")}${draw(ul, "ul")}</svg>`;
}

/** Ce que permet la connexion, en mots simples. */
function verdict(r: Result): string {
  const uses: [boolean, string, string][] = [
    [r.download >= 25, "🎬", "Vidéo 4K"],
    [r.download >= 5, "📺", "Vidéo HD"],
    [r.ping < 40 && r.jitter < 15, "🎮", "Jeux en ligne"],
    [r.upload >= 3 && r.download >= 3, "📞", "Appels vidéo"],
    [r.download >= 50, "⬇️", "Gros téléchargements"],
    [r.upload >= 10, "📡", "Streaming en direct"],
  ];
  const score = r.download >= 100 && r.ping < 30 ? "Excellente connexion" : r.download >= 25 && r.ping < 60 ? "Très bonne connexion" : r.download >= 8 ? "Connexion correcte" : "Connexion lente";
  return `<div class="st-verdict"><b>${score}</b><div class="st-uses">${uses
    .map(([ok, icon, label]) => `<span class="st-use ${ok ? "ok" : "no"}" title="${ok ? "Ça passe" : "Peut être difficile"}">${icon} ${label}</span>`)
    .join("")}</div></div>`;
}

function tile(key: string, label: string, icon: string, value: string, unit: string, active: boolean): string {
  return `<div class="st-tile ${active ? "active" : ""}" data-tile="${key}"><div class="st-tile-top"><span class="st-tile-icon">${icon}</span>${label}</div>
    <div class="st-tile-value"><b>${value}</b><span>${unit}</span></div></div>`;
}

function historyHtml(list: Saved[]): string {
  if (!list.length) return `<p class="sub">Tes tests apparaîtront ici.</p>`;
  const max = Math.max(...list.map((h) => h.download));
  return `<div class="st-hist">
    <div class="st-hist-row st-hist-head"><span>Date</span><span>↓ Téléchargement</span><span>↑ Envoi</span><span>Latence</span><span>Serveur</span></div>
    ${list
      .map((h) => `<div class="st-hist-row">
        <span>${new Date(h.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
        <span class="st-hist-dl"><b>${fmtMbps(h.download)}</b> <small>Mbit/s</small><i style="width:${((h.download / max) * 100).toFixed(0)}%"></i></span>
        <span><b>${fmtMbps(h.upload)}</b> <small>Mbit/s</small></span>
        <span><b>${fmtMs(h.ping)}</b> <small>ms</small></span>
        <span class="sub ellipsis" title="${esc(h.isp)}">${esc(h.server || "–")}</span>
      </div>`)
      .join("")}</div>`;
}

// ---------- Vue complète ----------
function full(el: HTMLElement, ctx: ModuleContext) {
  el.innerHTML =
    pageHeader("Test de débit", "Mesure la vitesse de ta connexion internet en une quinzaine de secondes.") +
    `<div class="st">
      <section class="st-stage">
        <div class="st-dial">
          ${gaugeSvg()}
          <div class="st-center">
            <button class="st-go" data-go>GO</button>
            <div class="st-readout" data-readout><b data-value>0</b><span>Mbit/s</span><em data-phase></em></div>
          </div>
        </div>
        <div class="st-side">
          <div class="st-tiles" data-tiles></div>
          <div class="st-graph-box"><div class="st-graph-legend"><span><i class="dl"></i>Téléchargement</span><span><i class="ul"></i>Envoi</span></div><div data-graph></div></div>
          <div data-verdict></div>
          <div class="st-meta" data-meta></div>
        </div>
      </section>
      <section class="panel st-hist-panel"><div class="row"><h2>Historique</h2><button class="chip danger" data-clear>Effacer</button></div><div data-hist></div></section>
      <p class="sub">Mesure faite avec les serveurs publics de Cloudflare (speed.cloudflare.com), au plus près de chez toi. Pour un résultat fiable, mets en pause les téléchargements en cours.</p>
    </div>`;
  const q = <T extends HTMLElement = HTMLElement>(s: string) => el.querySelector<T>(s)!;
  q("[data-go]").onclick = () => start(ctx);
  q("[data-clear]").onclick = () => (ctx.storage.set("history", []), redraw());

  const redraw = () => {
    const busy = st.running;
    const live = st.phase === "download" || st.phase === "upload";
    const shown = live ? st.mbps : st.phase === "done" ? st.download ?? 0 : 0;
    const f = frac(shown);
    q("[data-fill]").setAttribute("stroke-dashoffset", (ARC_LEN * (1 - f)).toFixed(1));
    q("[data-needle]").style.transform = `rotate(${-SWEEP / 2 + SWEEP * f}deg)`;
    el.querySelector(".st-gauge")!.classList.toggle("up", st.phase === "upload");
    q("[data-go]").hidden = busy || st.phase === "done";
    q("[data-readout]").hidden = !busy && st.phase !== "done";
    q("[data-value]").textContent = st.phase === "ping" ? fmtMs(st.ping) : fmtMbps(shown);
    q("[data-readout]").querySelector("span")!.textContent = st.phase === "ping" ? "ms" : "Mbit/s";
    q("[data-phase]").textContent = st.phase === "done" ? "Téléchargement" : PHASES[st.phase];
    q("[data-tiles]").innerHTML =
      tile("ping", "Latence", "⏱️", fmtMs(st.ping), "ms", st.phase === "ping") +
      tile("jitter", "Gigue", "〰️", fmtMs(st.jitter), "ms", false) +
      tile("dl", "Téléchargement", "⬇️", fmtMbps(st.phase === "download" ? st.mbps : st.download), "Mbit/s", st.phase === "download") +
      tile("ul", "Envoi", "⬆️", fmtMbps(st.phase === "upload" ? st.mbps : st.upload), "Mbit/s", st.phase === "upload");
    q("[data-graph]").innerHTML = graph(st.samples.download, st.samples.upload);
    q("[data-verdict]").innerHTML = st.result ? verdict(st.result) : st.error ? `<p class="error">${esc(st.error)}</p>` : "";
    q("[data-meta]").innerHTML = st.result
      ? `<span>📍 Serveur : <b>${esc(st.result.server || "Cloudflare")}</b></span>${st.result.isp ? `<span>🏠 Fournisseur : <b>${esc(st.result.isp)}</b></span>` : ""}
         <button class="btn small" data-again>Relancer le test</button>`
      : busy
        ? `<button class="btn small secondary" data-cancel>Arrêter</button>`
        : "";
    el.querySelector<HTMLElement>("[data-again]")?.addEventListener("click", () => start(ctx));
    el.querySelector<HTMLElement>("[data-cancel]")?.addEventListener("click", () => ctx.invoke("speedtest_cancel").catch(() => {}));
    q("[data-hist]").innerHTML = historyHtml(history(ctx));
  };
  subs.add(redraw);
  redraw();
  return () => subs.delete(redraw);
}

// ---------- Widgets ----------
function widget(el: HTMLElement, ctx: ModuleContext, medium: boolean) {
  const draw = () => {
    const last = history(ctx)[0];
    const live = st.running;
    const dl = live ? (st.phase === "download" ? st.mbps : st.download) : last?.download;
    const ul = live ? (st.phase === "upload" ? st.mbps : st.upload) : last?.upload;
    const ping = live ? st.ping : last?.ping;
    el.innerHTML = `<div class="st-w ${medium ? "medium" : ""}">
      <div class="st-w-main"><span class="st-w-label">⬇️ Téléchargement</span><div class="st-w-big"><b>${fmtMbps(dl)}</b><span>Mbit/s</span></div>
        ${live ? `<div class="st-w-bar"><div style="width:${(frac(st.mbps) * 100).toFixed(0)}%"></div></div>` : ""}</div>
      <div class="st-w-row"><span>⬆️ <b>${fmtMbps(ul)}</b> Mbit/s</span><span>⏱️ <b>${fmtMs(ping)}</b> ms</span></div>
      ${medium && live ? `<div class="st-w-graph">${graph(st.samples.download, st.samples.upload)}</div>` : ""}
      <div class="st-w-foot">${live ? `<span class="sub">${PHASES[st.phase]}</span>` : `<span class="sub">${last ? new Date(last.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Jamais testé"}</span><button class="btn small" data-go>Lancer</button>`}</div>
    </div>`;
    el.querySelector<HTMLElement>("[data-go]")?.addEventListener("click", () => start(ctx));
  };
  subs.add(draw);
  draw();
  return () => subs.delete(draw);
}

const module: EssentialsModule = {
  id: "speedtest",
  name: "Test de débit",
  description: "Mesure ta vitesse internet : latence, téléchargement et envoi, avec l'historique de tes tests.",
  icon: "🚀",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  permissions: ["network"],
  default: true,
  full,
  widgets: {
    small: (el, ctx) => widget(el, ctx, false),
    medium: (el, ctx) => widget(el, ctx, true),
  },
};

export default module;
