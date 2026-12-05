import type { EssentialsModule, ModuleContext } from "../../core/types";
import { load, save } from "../../core/storage";
import { esc, every, pageHeader } from "../../core/ui";
import { api, isConnected } from "../../shared/spotify";
import { icon } from "../../core/icons";
import { type MenuEntry, showMenu } from "../../shared/filegrid";
import { nowList } from "./nowlist";
import { engineCmd, onEngine, type EngineState } from "../../shared/spotify-engine";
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

// ---------- Couleur du lecteur ----------

const SWATCHES: [string, string][] = [
  ["#e11d48", "Framboise"], ["#1db954", "Vert Spotify"], ["#7c3aed", "Violet"], ["#2563eb", "Bleu"], ["#0891b2", "Lagon"],
  ["#ea580c", "Orange"], ["#db2777", "Rose"], ["#ca8a04", "Or"], ["#18181b", "Noir"], ["#f5f5f4", "Blanc cassé"],
];
/** « theme » (couleur du thème), « cover » (couleur de la pochette) ou une couleur #rrggbb. */
type PlayerColor = string;

const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = ([r, g, b]: number[]) => {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const toHex = (rgb: number[]) => `#${rgb.map((c) => Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, "0")).join("")}`;

/** Couleur dominante (moyenne pondérée par la saturation) d'une pochette, un peu assombrie. */
const coverCache = new Map<string, string>();
function coverColor(src: string): Promise<string | null> {
  if (coverCache.has(src)) return Promise.resolve(coverCache.get(src)!);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 16;
        const g = c.getContext("2d", { willReadFrequently: true })!;
        g.drawImage(img, 0, 0, 16, 16);
        const d = g.getImageData(0, 0, 16, 16).data;
        let r = 0, gg = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]);
          const mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const k = 0.15 + (mx - mn) / 255; // les couleurs vives comptent plus que le gris
          r += d[i] * k; gg += d[i + 1] * k; b += d[i + 2] * k; w += k;
        }
        let rgb = [r / w, gg / w, b / w];
        // Assez sombre pour que le texte blanc reste lisible.
        while (lum(rgb) > 0.16) rgb = rgb.map((x) => x * 0.88);
        const hex = toHex(rgb);
        coverCache.set(src, hex);
        resolve(hex);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Applique la couleur au module (et à ses textes, lisibles sur ce fond). */
function paint(target: HTMLElement | null, hex: string | null) {
  if (!target) return;
  const props = ["--player", "--player-text", "--player-muted", "--player-chip"];
  if (!hex) {
    props.forEach((p) => target.style.removeProperty(p));
    target.classList.remove("sp-tinted");
    return;
  }
  const light = lum(hexRgb(hex)) > 0.45;
  target.style.setProperty("--player", hex);
  target.style.setProperty("--player-text", light ? "#141414" : "#ffffff");
  target.style.setProperty("--player-muted", light ? "rgba(20,20,20,.66)" : "rgba(255,255,255,.72)");
  target.style.setProperty("--player-chip", light ? "rgba(0,0,0,.08)" : "rgba(255,255,255,.14)");
  target.classList.add("sp-tinted");
}

/** Petit panneau de couleurs. */
function colorPopover(anchor: HTMLElement, current: PlayerColor, pick: (c: PlayerColor) => void) {
  document.querySelector(".sp-colors")?.remove();
  const pop = document.createElement("div");
  pop.className = "sp-colors";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", "Couleur du lecteur");
  pop.innerHTML = `<b>Couleur du lecteur</b>
    <div class="sp-colors-modes">
      <button data-c="theme" class="${current === "theme" ? "on" : ""}">Thème</button>
      <button data-c="cover" class="${current === "cover" ? "on" : ""}">Pochette</button>
    </div>
    <div class="sp-colors-grid">${SWATCHES.map(([c, n]) => `<button data-c="${c}" class="${current === c ? "on" : ""}" style="--sw:${c}" title="${n}" aria-label="${n}"></button>`).join("")}
      <label class="sp-colors-custom" title="Couleur libre"><input type="color" value="${current.startsWith("#") ? current : "#7c3aed"}" aria-label="Couleur libre" /><span>+</span></label></div>`;
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  const w = 236;
  pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
  pop.style.top = `${r.bottom + 8 + 240 > window.innerHeight ? Math.max(8, r.top - 8 - pop.offsetHeight) : r.bottom + 8}px`;
  const close = () => (pop.remove(), document.removeEventListener("pointerdown", outside, true), document.removeEventListener("keydown", esc_));
  const outside = (e: Event) => !pop.contains(e.target as Node) && e.target !== anchor && close();
  const esc_ = (e: KeyboardEvent) => e.key === "Escape" && close();
  setTimeout(() => document.addEventListener("pointerdown", outside, true));
  document.addEventListener("keydown", esc_);
  pop.querySelectorAll<HTMLElement>("[data-c]").forEach((b) => (b.onclick = () => (pick(b.dataset.c!), close())));
  pop.querySelector<HTMLInputElement>("input[type=color]")!.oninput = (e) => pick((e.target as HTMLInputElement).value);
}

/**
 * Choix du lecteur : l'app Spotify officielle ou Spotifast (client natif
 * léger, open source). Affiché seulement si Spotifast est installé.
 */
async function playerChoice(box: HTMLElement, ctx: ModuleContext) {
  const p = await ctx.invoke<{ spotify: boolean; spotifast: boolean; chosen: string }>("spotify_players").catch(() => null);
  if (!p?.spotifast || !box.isConnected) {
    box.hidden = true;
    return;
  }
  const draw = (chosen: string) => {
    box.hidden = false;
    box.innerHTML = `<span class="sp-players-lbl">Lecteur</span>
      ${[["auto", "Automatique"], ["spotify", "Spotify"], ["spotifast", "Spotifast"]]
        .filter(([v]) => v !== "spotify" || p.spotify)
        .map(([v, l]) => `<button class="${chosen === v ? "on" : ""}" data-pl="${v}" aria-pressed="${chosen === v}">${l}</button>`).join("")}
      <span class="sub">Spotifast : client Spotify natif et léger (compte Premium requis pour la lecture). Les contrôles, le volume et les setups marchent avec les deux.</span>`;
    box.querySelectorAll<HTMLElement>("[data-pl]").forEach((b) => (b.onclick = async () => {
      const v = b.dataset.pl!;
      await ctx.invoke("spotify_player_set", { player: v }).catch(() => {});
      save("data.spotify.player", v);
      draw(v);
      ctx.toast(v === "spotifast" ? "Lecture avec Spotifast" : v === "spotify" ? "Lecture avec Spotify" : "Lecteur choisi automatiquement");
    }));
  };
  draw(load<string>("data.spotify.player", p.chosen));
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
  <button class="sp-btn sp-color" data-color title="Couleur du lecteur" aria-label="Changer la couleur du lecteur"><span class="sp-color-dot"></span></button>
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
        sendTimer = window.setTimeout(() => (key === "engine" ? engineCmd("volume", Math.round(v * 100)) : ctx.invoke("audio_set", { key, volume: v, muted: false })).catch((e) => ctx.toast(String(e), true)), 60);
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
    if (inApp()) {
      const next = { key: "engine", volume: eng!.volume / 100, muted: false };
      if (JSON.stringify(next) !== JSON.stringify(vol)) ((vol = next), el.isConnected && draw());
      return;
    }
    const mix = await ctx.invoke<{ apps: { key: string; volume: number; muted: boolean }[] }>("audio_mixer").catch(() => null);
    const sp = mix?.apps.find((a) => /spotify|spotifast/.test(a.key.toLowerCase())) ?? null;
    const next = sp ? { key: sp.key, volume: sp.volume, muted: sp.muted } : null;
    if (JSON.stringify(next) !== JSON.stringify(vol)) {
      vol = next;
      if (el.isConnected && !dragging) draw();
    }
  }

  /** Musique jouée par le lecteur intégré de l'app (moteur Spotifast). */
  let eng: EngineState | null = null;
  const inApp = () => !!(eng?.active && eng.track);
  const fromEngine = (s: EngineState): Now => ({
    app: "EssentialsApp", title: s.track!.name, artist: s.track!.artists.join(", "), album: s.track!.album, playing: s.playing,
    position_ms: s.position_ms + (s.playing && s.position_at ? Date.now() - s.position_at : 0), duration_ms: s.track!.duration_ms, cover: s.track!.cover, spotify: true,
  });

  async function act(c: string) {
    if (busy) return;
    if (inApp()) {
      await engineCmd(c).catch((e) => ctx.toast(String(e), true));
      return;
    }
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
    // Pochette ou titre : ouvre Spotify dans l'app.
    root.querySelectorAll<HTMLElement>(".sp-cover, .sp-title").forEach((x) => {
      x.style.cursor = "pointer";
      x.title = "Ouvrir Spotify dans l'app";
      x.onclick = () => ctx.openModule("spotify-app");
    });
    root.querySelectorAll<HTMLElement>("[data-color]").forEach((b) => (b.onclick = () => colorPopover(b, ctx.storage.get<PlayerColor>("color", "theme"), (c) => (ctx.storage.set("color", c), window.dispatchEvent(new Event("sp-color")), applyColor()))));
    applyColor();
    bindVol(root);
  }

  /** Couleur choisie, appliquée au module de l'Accueil ou à la page. */
  let paintedFor = "";
  function applyColor() {
    const mode = ctx.storage.get<PlayerColor>("color", "theme");
    const target = el.closest<HTMLElement>(".grid-stack-item") ?? el.querySelector<HTMLElement>(".sp-full-panel");
    const key = `${mode}|${mode === "cover" ? now?.cover ?? "" : ""}`;
    if (key === paintedFor) return;
    paintedFor = key;
    if (mode === "theme") return paint(target, null);
    if (mode !== "cover") return paint(target, mode);
    if (!now?.cover) return paint(target, null);
    coverColor(now.cover).then((hex) => paintedFor === key && paint(target, hex));
  }
  const onColor = () => ((paintedFor = ""), applyColor());
  window.addEventListener("sp-color", onColor);

  async function refresh() {
    const n = inApp() ? fromEngine(eng!) : await ctx.invoke<Now | null>("media_now").catch(() => null);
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
        `<div class="sp-players" hidden></div><div class="sp-full-grid"><section class="panel sp-full-panel"><div class="sp-root"></div></section>
          <section class="panel nl" aria-label="Playlist en cours"></section></div>`
      : size === "large"
      ? `<div class="sp-lg"><div class="sp-root"></div><div class="nl nl-mini" aria-label="Playlist en cours"></div></div>`
      : `<div class="sp-root"></div>`;
  if (size === "full") playerChoice(el.querySelector<HTMLElement>(".sp-players")!, ctx);
  const stopList = size === "full" || size === "large" ? nowList(el.querySelector<HTMLElement>(".nl")!, ctx, size === "large") : () => {};
  const offEngine = onEngine((s) => {
    const was = inApp();
    eng = s;
    if (was || inApp()) refresh(), refreshVol();
  });
  draw();
  refresh();
  const stopTimer = every(2000, () => (refresh(), refreshVol()));
  refreshVol();
  // La barre de progression avance entre deux relevés.
  const tick = window.setInterval(() => now?.playing && el.isConnected && draw(), 1000);
  return () => (stopTimer(), clearInterval(tick), stopList(), offEngine(), window.removeEventListener("sp-color", onColor));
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
