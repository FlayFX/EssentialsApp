import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every, pageHeader } from "../../core/ui";
import { api, isConnected } from "../../shared/spotify";
import { icon } from "../../core/icons";
import { type MenuEntry, showMenu } from "../../shared/filegrid";
import { nowList } from "./nowlist";
import "./style.css";

const OUT_ICON = `<svg class="ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z"/></svg>`;

/**
 * « Où sort le son de Spotify ? » : une sortie de ce PC (casque, enceintes…
 * seulement pour Spotify) ou un autre appareil Spotify (téléphone, enceinte).
 */
async function outputMenu(ctx: ModuleContext, anchor: HTMLElement) {
  const r = anchor.getBoundingClientRect();
  const [outs, devs] = await Promise.all([
    ctx.invoke<{ id: string; name: string; default: boolean }[]>("audio_outputs").catch(() => []),
    isConnected() ? api<{ devices: { id: string; name: string; type: string; is_active: boolean }[] }>("/me/player/devices").then((d) => d?.devices ?? []).catch(() => []) : Promise.resolve([]),
  ]);
  const chosen = ctx.storage.get<string>("pcOutput", "");
  const setPc = (id: string, name: string) =>
    ctx.invoke<number>("audio_set_app_output", { process: "Spotify.exe", deviceId: id })
      .then(() => (ctx.storage.set("pcOutput", id), ctx.toast(`Spotify sort sur : ${name}`)))
      .catch((e) => ctx.toast(String(e), true));
  const entries: MenuEntry[] = [
    "#Sur ce PC (seulement Spotify)",
    [`${chosen === "" ? "● " : ""}Sortie par défaut de Windows`, () => setPc("", "la sortie par défaut")],
    ...outs.map((o): MenuEntry => [`${chosen === o.id ? "● " : ""}${o.name}`, () => setPc(o.id, o.name)]),
  ];
  if (devs.length) {
    entries.push("-", "#Appareils Spotify");
    for (const d of devs) {
      entries.push([`${d.is_active ? "● " : ""}${d.name}`, () =>
        api("/me/player", { method: "PUT", body: { device_ids: [d.id], play: true } })
          .then(() => ctx.toast(`Lecture sur : ${d.name}`))
          .catch((e) => ctx.toast(e instanceof Error ? e.message : String(e), true))]);
    }
  }
  showMenu(r.left, r.bottom + 6, entries);
}

/** Ce qui joue, lu dans les commandes média de Windows (aucun compte nécessaire). */
interface Now { app: string; title: string; artist: string; album: string; playing: boolean; position_ms: number; duration_ms: number; cover: string; spotify: boolean }

const time = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

const coverHtml = (n: Now | null) =>
  n?.cover ? `<img class="sp-cover" src="${n.cover}" alt="" />` : `<div class="sp-cover sp-empty">${icon("spotify", 34)}</div>`;

const controls = (n: Now | null, busy: boolean) => `<div class="sp-controls">
  <button class="sp-btn" data-c="prev" title="Précédent" aria-label="Précédent">${icon("prev", 16)}</button>
  <button class="sp-play ${busy ? "busy" : ""}" data-c="toggle" title="${n ? "Lecture / pause" : "Lancer Spotify et la musique"}" aria-label="${n?.playing ? "Pause" : "Lecture"}">${icon(n?.playing ? "pause" : "play", 18)}</button>
  <button class="sp-btn" data-c="next" title="Suivant" aria-label="Suivant">${icon("next", 16)}</button>
  <button class="sp-btn sp-out" data-out title="Où sort le son" aria-label="Choisir où sort le son de Spotify">${OUT_ICON}</button>
</div>`;

/**
 * Lecteur : titre, pochette, lecture / pause / suivant, sans connexion.
 * « Lecture » quand Spotify est fermé : il est lancé puis la musique reprend.
 */
function player(el: HTMLElement, ctx: ModuleContext, size: "small" | "medium" | "large" | "full") {
  let now: Now | null = null;
  let busy = false;
  let at = 0;
  /** Volume de Spotify dans le mixeur de Windows (null : Spotify ne fait pas encore de son). */
  let vol: { key: string; volume: number; muted: boolean } | null = null;
  let dragging = false;
  let sendTimer = 0;

  const volIcon = (v: number, muted: boolean) =>
    icon(muted || v === 0 ? "volmute" : v < 0.5 ? "vollow" : "volhigh", 16, muted || v === 0 ? "🔇" : "🔊");

  /** Curseur de volume propre à Spotify (n'agit que sur Spotify, pas sur le PC). */
  const volRow = () => {
    if (size === "small") return "";
    if (!vol) return `<div class="sp-vol off" title="Le volume apparaît quand Spotify joue"><span class="sp-vol-ico" aria-hidden="true">${volIcon(0.6, false)}</span><span class="sub">Volume de Spotify : lance la musique</span></div>`;
    const pct = Math.round(vol.volume * 100);
    return `<div class="sp-vol">
      <button class="sp-vol-ico" data-mute aria-label="${vol.muted ? "Remettre le son de Spotify" : "Couper le son de Spotify"}" title="${vol.muted ? "Remettre le son" : "Couper le son de Spotify"}">${volIcon(vol.volume, vol.muted)}</button>
      <input type="range" min="0" max="100" step="1" value="${vol.muted ? 0 : pct}" aria-label="Volume de Spotify" data-vol style="--p:${vol.muted ? 0 : pct}%" />
      <span class="sp-vol-pct" data-volpct>${vol.muted ? "muet" : `${pct} %`}</span>
    </div>`;
  };

  const bindVol = (root: HTMLElement) => {
    const range = root.querySelector<HTMLInputElement>("[data-vol]");
    if (range && vol) {
      const start = () => (dragging = true);
      const stop = () => ((dragging = false), setTimeout(refreshVol, 400));
      range.onpointerdown = start;
      range.onpointerup = stop;
      range.onblur = stop;
      range.oninput = () => {
        if (!vol) return;
        const v = Number(range.value) / 100;
        vol = { ...vol, volume: v, muted: false };
        range.style.setProperty("--p", `${range.value}%`);
        const out = root.querySelector<HTMLElement>("[data-volpct]");
        if (out) out.textContent = `${range.value} %`;
        const ico = root.querySelector<HTMLElement>("[data-mute]");
        if (ico) ico.innerHTML = volIcon(v, false);
        clearTimeout(sendTimer);
        const key = vol.key;
        sendTimer = window.setTimeout(() => ctx.invoke("audio_set", { key, volume: v, muted: false }).catch((e) => ctx.toast(String(e), true)), 60);
      };
    }
    root.querySelector<HTMLElement>("[data-mute]")?.addEventListener("click", () => {
      if (!vol) return;
      vol = { ...vol, muted: !vol.muted };
      ctx.invoke("audio_set", { key: vol.key, muted: vol.muted }).catch((e) => ctx.toast(String(e), true));
      draw();
    });
  };

  async function refreshVol() {
    if (size === "small" || dragging) return;
    const mix = await ctx.invoke<{ apps: { key: string; volume: number; muted: boolean }[] }>("audio_mixer").catch(() => null);
    const sp = mix?.apps.find((a) => a.key.toLowerCase().includes("spotify")) ?? null;
    const next = sp ? { key: sp.key, volume: sp.volume, muted: sp.muted } : null;
    if (JSON.stringify(next) !== JSON.stringify(vol)) {
      vol = next;
      if (el.isConnected && !dragging) draw();
    }
  }

  async function act(c: string) {
    if (busy) return;
    if (c === "toggle" && !now) {
      busy = true;
      draw();
      ctx.toast("Lancement de Spotify…");
    }
    try {
      await ctx.invoke("media_control", { action: c, spotify: !now || now.spotify });
    } catch (e) {
      ctx.toast(String(e), true);
    }
    busy = false;
    setTimeout(refresh, 300);
    setTimeout(refresh, 1200);
  }

  function draw() {
    if (dragging) return;
    const n = now;
    const root = el.querySelector<HTMLElement>(".sp-root");
    if (!root) return;
    const title = n ? esc(n.title || "Sans titre") : "Spotify";
    const artist = n ? esc([n.artist, n.app !== "Spotify" ? n.app : ""].filter(Boolean).join(" · ")) : busy ? "Démarrage de Spotify…" : "Appuie sur lecture pour lancer ta musique";
    const pos = n ? Math.min(n.duration_ms, n.position_ms + (n.playing ? Date.now() - at : 0)) : 0;
    const pct = n?.duration_ms ? (pos / n.duration_ms) * 100 : 0;
    const progress = n?.duration_ms ? `<div class="sp-progress"><span>${time(pos)}</span><div class="sp-bar"><div style="width:${pct}%"></div></div><span>${time(n.duration_ms)}</span></div>` : "";
    root.innerHTML =
      size === "small"
        ? `<div class="sp-small">${coverHtml(n)}<div class="grow"><div class="sp-title ellipsis">${title}</div><div class="sub ellipsis">${artist}</div></div>${controls(n, busy)}</div>`
        : size === "large"
        ? `<div class="sp-lg-top">${n?.cover ? `<div class="sp-bg" style="background-image:url('${n.cover}')"></div>` : ""}${coverHtml(n)}
            <div class="sp-lg-info"><div class="sp-title ellipsis">${title}</div><div class="sub ellipsis">${artist}</div>${progress}</div></div>
            <div class="sp-lg-ctl">${controls(n, busy)}${volRow()}</div>`
        : `<div class="sp sp-${size}">${n?.cover ? `<div class="sp-bg" style="background-image:url('${n.cover}')"></div>` : ""}
            <div class="sp-art">${coverHtml(n)}</div>
            <div class="sp-info"><div class="sp-title ellipsis">${title}</div><div class="sub ellipsis">${artist}</div>${progress}${controls(n, busy)}${volRow()}</div></div>`;
    root.querySelectorAll<HTMLElement>("[data-c]").forEach((b) => (b.onclick = () => act(b.dataset.c!)));
    root.querySelectorAll<HTMLElement>("[data-out]").forEach((b) => (b.onclick = () => outputMenu(ctx, b)));
    bindVol(root);
  }

  async function refresh() {
    const n = await ctx.invoke<Now | null>("media_now").catch(() => null);
    const changed = JSON.stringify(n) !== JSON.stringify(now);
    const newTrack = (n?.title ?? "") !== (now?.title ?? "") || (n?.artist ?? "") !== (now?.artist ?? "");
    now = n;
    if (newTrack && (size === "full" || size === "large")) window.dispatchEvent(new Event("spotify-track"));
    at = Date.now();
    if (el.isConnected && changed) draw();
  }

  el.innerHTML =
    size === "full"
      ? pageHeader("En écoute", "Ce qui joue sur ton PC, sans connexion : Spotify, YouTube, Deezer…") +
        `<div class="sp-full-grid"><section class="panel sp-full-panel"><div class="sp-root"></div></section>
          <section class="panel nl" aria-label="Playlist en cours"></section></div>`
      : size === "large"
      ? `<div class="sp-lg"><div class="sp-root"></div><div class="nl nl-mini" aria-label="Playlist en cours"></div></div>`
      : `<div class="sp-root"></div>`;
  const stopList = size === "full" || size === "large" ? nowList(el.querySelector<HTMLElement>(".nl")!, ctx, size === "large") : () => {};
  draw();
  refresh();
  const stopTimer = every(2000, () => (refresh(), refreshVol()));
  refreshVol();
  // La barre de progression avance entre deux relevés.
  const tick = window.setInterval(() => now?.playing && el.isConnected && draw(), 1000);
  return () => (stopTimer(), clearInterval(tick), stopList());
}

const module: EssentialsModule = {
  id: "spotify-player",
  name: "En écoute",
  description: "Titre en cours, pochette, lecture / pause et morceau suivant, sans connexion. Lance Spotify si besoin.",
  icon: "🎧",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["spotify"],
  category: "médias",
  permissions: ["oauth", "apps.launch", "audio", "media"],
  full: (el, ctx) => player(el, ctx, "full"),
  widgets: {
    small: (el, ctx) => player(el, ctx, "small"),
    medium: (el, ctx) => player(el, ctx, "medium"),
    large: (el, ctx) => player(el, ctx, "large"),
  },
};

export default module;
