import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";

/**
 * Mixeur audio façon EarTrumpet : volume général + volume de chaque app qui
 * fait du son, avec le niveau sonore en direct (Windows).
 */

interface AppVolume { key: string; name: string; volume: number; muted: boolean; peak: number }
interface Mixer { device: string; volume: number; muted: boolean; peak: number; apps: AppVolume[]; per_app: boolean }

const SPEAKER = `<svg class="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>`;
const MUTED = `<svg class="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6"/></svg>`;

const pct = (v: number) => Math.round(v * 100);

function row(key: string, name: string, sub: string, volume: number, muted: boolean, master: boolean): string {
  const avatar = master ? `<span class="mx-avatar master">${SPEAKER}</span>` : `<span class="mx-avatar">${esc(name.slice(0, 1).toUpperCase())}</span>`;
  return `<div class="mx-row ${master ? "master" : ""} ${muted ? "muted" : ""}" data-key="${esc(key)}">
    ${avatar}
    <div class="mx-main">
      <div class="mx-top"><span class="mx-name ellipsis">${esc(name)}</span>${sub ? `<span class="mx-sub ellipsis">${esc(sub)}</span>` : ""}<span class="mx-pct">${pct(volume)}</span></div>
      <label class="sr-only" for="mx-${esc(key)}">Volume de ${esc(name)}</label>
      <input class="mx-slider" id="mx-${esc(key)}" type="range" min="0" max="100" value="${pct(volume)}" style="--v:${pct(volume)}%" />
      <div class="mx-peak"><div></div></div>
    </div>
    <button class="mx-mute" title="${muted ? "Remettre le son" : "Couper le son"}" aria-label="${muted ? "Remettre le son" : "Couper le son"} de ${esc(name)}" aria-pressed="${muted}">${muted ? MUTED : SPEAKER}</button>
  </div>`;
}

function mixer(el: HTMLElement, ctx: ModuleContext, maxApps: number) {
  let data: Mixer | null = null;
  let dragging: string | null = null;
  let shape = "";
  let stopped = false;

  const draw = () => {
    if (!data) return;
    const apps = data.apps.slice(0, maxApps);
    // On ne reconstruit la liste que si les apps ont changé (sinon les curseurs sauteraient).
    const newShape = [data.device, ...apps.map((a) => a.key)].join("|");
    if (newShape !== shape) {
      shape = newShape;
      el.innerHTML = `<div class="mx">
        ${row("master", "Volume général", data.device, data.volume, data.muted, true)}
        ${maxApps > 0 ? (apps.length ? `<div class="mx-apps">${apps.map((a) => row(a.key, a.name, "", a.volume, a.muted, false)).join("")}</div>` : `<p class="sub mx-empty">${data.per_app ? "Aucune app ne joue de son pour l'instant." : "Ton système ne permet pas de régler le son app par app."}</p>`) : ""}
        ${data.apps.length > apps.length ? `<button class="chip mx-more">+ ${data.apps.length - apps.length} autre(s)</button>` : ""}
      </div>`;
      bind();
    }
    const items: [string, number, boolean, number][] = [["master", data.volume, data.muted, data.peak], ...apps.map((a) => [a.key, a.volume, a.muted, a.peak] as [string, number, boolean, number])];
    for (const [key, volume, muted, peak] of items) {
      const r = el.querySelector<HTMLElement>(`.mx-row[data-key="${CSS.escape(key)}"]`);
      if (!r) continue;
      r.querySelector<HTMLElement>(".mx-peak > div")!.style.width = `${Math.min(100, peak * 100 * (muted ? 0 : 1))}%`;
      if (dragging === key) continue;
      const s = r.querySelector<HTMLInputElement>(".mx-slider")!;
      s.value = String(pct(volume));
      s.style.setProperty("--v", `${pct(volume)}%`);
      r.querySelector(".mx-pct")!.textContent = String(pct(volume));
      r.classList.toggle("muted", muted);
      const b = r.querySelector<HTMLButtonElement>(".mx-mute")!;
      b.innerHTML = muted ? MUTED : SPEAKER;
      b.setAttribute("aria-pressed", String(muted));
    }
  };

  const set = (key: string, args: { volume?: number; muted?: boolean }) =>
    ctx.invoke("audio_set", { key, ...args }).catch((e) => ctx.toast(String(e), true));

  function bind() {
    el.querySelectorAll<HTMLElement>(".mx-row").forEach((r) => {
      const key = r.dataset.key!;
      const s = r.querySelector<HTMLInputElement>(".mx-slider")!;
      s.oninput = () => {
        dragging = key;
        s.style.setProperty("--v", `${s.value}%`);
        r.querySelector(".mx-pct")!.textContent = s.value;
        set(key, { volume: Number(s.value) / 100 });
      };
      s.onchange = () => setTimeout(() => (dragging = null), 400);
      r.querySelector<HTMLElement>(".mx-mute")!.onclick = () => {
        const muted = !r.classList.contains("muted");
        r.classList.toggle("muted", muted);
        set(key, { muted });
      };
    });
    el.querySelector<HTMLElement>(".mx-more")?.addEventListener("click", () => ctx.openModule("audio-mixer"));
  }

  const tick = async () => {
    if (stopped) return;
    try {
      data = await ctx.invoke<Mixer>("audio_mixer");
      draw();
    } catch (e) {
      if (!data) el.innerHTML = `<p class="sub">Mixeur indisponible : ${esc(String(e))}</p>`;
    }
    // Rapide quand du son joue (niveau en direct), plus lent sinon.
    const busy = data && (data.peak > 0.001 || data.apps.some((a) => a.peak > 0.001));
    if (!stopped) timer = setTimeout(tick, busy ? 150 : 900);
  };
  let timer = setTimeout(tick, 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

const module: EssentialsModule = {
  id: "audio-mixer",
  name: "Mixeur audio",
  description: "Le volume général et celui de chaque app (jeu, Discord, Spotify, navigateur…), avec le niveau sonore en direct. Comme EarTrumpet.",
  icon: "🔊",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "médias",
  default: true,
  permissions: ["audio"],
  full: (el, ctx) => {
    el.innerHTML = `<div class="page-header"><div><h1>Mixeur audio</h1><p>Règle le son de chaque app sans ouvrir les paramètres de Windows.</p></div></div><section class="panel mx-full"></section>`;
    return mixer(el.querySelector<HTMLElement>(".mx-full")!, ctx, 99);
  },
  widgets: {
    small: (el, ctx) => mixer(el, ctx, 0),
    medium: (el, ctx) => mixer(el, ctx, 4),
    large: (el, ctx) => mixer(el, ctx, 12),
  },
};

export default module;
