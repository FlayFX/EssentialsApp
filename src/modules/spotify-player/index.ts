import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every, pageHeader } from "../../core/ui";
import { api, disconnect, isConnected, launchSpotify, onSpotifyChanged, renderConnect } from "../../shared/spotify";
import { icon } from "../../core/icons";

interface Image { url: string }
interface Playback {
  is_playing: boolean;
  progress_ms: number;
  shuffle_state: boolean;
  repeat_state: "off" | "context" | "track";
  device: { id: string; name: string; type: string; volume_percent: number | null };
  item: { name: string; duration_ms: number; artists?: { name: string }[]; album?: { name: string; images: Image[] }; show?: { name: string; images: Image[] } } | null;
}
interface Device { id: string; name: string; type: string; is_active: boolean }

const time = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

function cover(p: Playback | null): string {
  const img = p?.item?.album?.images?.[0]?.url ?? p?.item?.show?.images?.[0]?.url;
  return img ? `<img class="sp-cover" src="${esc(img)}" alt="" />` : `<div class="sp-cover sp-empty">${icon("spotify", 34)}</div>`;
}

const controls = (p: Playback | null, extra: boolean) => `<div class="sp-controls">
  ${extra ? `<button class="icon-btn ${p?.shuffle_state ? "on" : ""}" data-c="shuffle" title="Aléatoire">🔀</button>` : ""}
  <button class="sp-btn" data-c="prev" title="Précédent" aria-label="Précédent">${icon("prev", 16)}</button>
  <button class="sp-play" data-c="toggle" title="Lecture / pause" aria-label="${p?.is_playing ? "Pause" : "Lecture"}">${icon(p?.is_playing ? "pause" : "play", 18)}</button>
  <button class="sp-btn" data-c="next" title="Suivant" aria-label="Suivant">${icon("next", 16)}</button>
  ${extra ? `<button class="icon-btn ${p?.repeat_state !== "off" ? "on" : ""}" data-c="repeat" title="Répéter">🔁</button>` : ""}
</div>`;

/** Vue du lecteur : `size` règle la quantité de détails. */
function player(el: HTMLElement, ctx: ModuleContext, size: "small" | "medium" | "large" | "full") {
  let state: Playback | null = null;

  async function act(c: string, value?: number) {
    try {
      const p = state;
      switch (c) {
        case "toggle": await api(`/me/player/${p?.is_playing ? "pause" : "play"}`, { method: "PUT" }); break;
        case "next": await api("/me/player/next", { method: "POST" }); break;
        case "prev": await api("/me/player/previous", { method: "POST" }); break;
        case "shuffle": await api(`/me/player/shuffle?state=${!p?.shuffle_state}`, { method: "PUT" }); break;
        case "repeat": await api(`/me/player/repeat?state=${p?.repeat_state === "off" ? "context" : p?.repeat_state === "context" ? "track" : "off"}`, { method: "PUT" }); break;
        case "volume": await api(`/me/player/volume?volume_percent=${value}`, { method: "PUT" }); break;
      }
      setTimeout(refresh, 350);
    } catch (e) {
      ctx.toast(e instanceof Error ? e.message : String(e), true);
    }
  }

  function draw() {
    const p = state;
    const title = p?.item ? esc(p.item.name) : "Rien en cours de lecture";
    const artist = p?.item ? esc(p.item.artists?.map((a) => a.name).join(", ") ?? p.item.show?.name ?? "") : "Lance Spotify sur un appareil";
    const pct = p?.item ? (p.progress_ms / p.item.duration_ms) * 100 : 0;
    const progress = p?.item ? `<div class="sp-progress"><span>${time(p.progress_ms)}</span><div class="sp-bar"><div style="width:${pct}%"></div></div><span>${time(p.item.duration_ms)}</span></div>` : "";
    const body =
      size === "small"
        ? `<div class="sp-small">${cover(p)}<div class="grow"><div class="sp-title ellipsis">${title}</div><div class="sub ellipsis">${artist}</div></div>${controls(p, false)}</div>`
        : `<div class="sp sp-${size}">${cover(p)}<div class="sp-info">
            <div class="sp-title">${title}</div><div class="sub">${artist}</div>${progress}${controls(p, size !== "medium")}
            ${size !== "medium" && p?.device ? `<label class="sp-volume sub">🔊 <input type="range" min="0" max="100" value="${p.device.volume_percent ?? 50}" id="vol" /></label>
              <div class="sub">Sur : ${esc(p.device.name)}</div>` : ""}
          </div></div>`;
    el.querySelector<HTMLElement>(".sp-root")!.innerHTML =
      body + (!p?.item ? `<button class="btn secondary small sp-launch">Ouvrir Spotify</button>` : "");
    el.querySelector<HTMLElement>(".sp-launch")?.addEventListener("click", () => launchSpotify(ctx));
    el.querySelectorAll<HTMLElement>("[data-c]").forEach((b) => (b.onclick = () => act(b.dataset.c!)));
    el.querySelector<HTMLInputElement>("#vol")?.addEventListener("change", (e) => act("volume", Number((e.target as HTMLInputElement).value)));
  }

  async function refresh() {
    try {
      state = await api<Playback>("/me/player");
      if (el.isConnected) draw();
    } catch {
      /* hors ligne ou jeton expiré : on réessaie au prochain tour */
    }
  }

  async function devices() {
    const box = el.querySelector<HTMLElement>("#devices");
    if (!box) return;
    const d = (await api<{ devices: Device[] }>("/me/player/devices").catch(() => null))?.devices ?? [];
    box.innerHTML = d.length
      ? d.map((x) => `<button class="session ${x.is_active ? "active" : ""}" data-dev="${esc(x.id)}"><span>${x.type === "Smartphone" ? "📱" : x.type === "Speaker" ? "🔈" : "💻"} ${esc(x.name)}</span>
          <span class="sub">${x.is_active ? "En cours" : "Transférer la lecture ici"}</span></button>`).join("")
      : `<p class="sub">Aucun appareil : ouvre Spotify sur ton PC ou ton téléphone.</p>`;
    box.querySelectorAll<HTMLElement>("[data-dev]").forEach((b) => {
      b.onclick = async () => {
        await api("/me/player", { method: "PUT", body: { device_ids: [b.dataset.dev], play: true } }).catch((e) => ctx.toast(e.message, true));
        setTimeout(() => (refresh(), devices()), 600);
      };
    });
  }

  const mount = () => {
    if (!isConnected()) {
      if (size === "medium" || size === "large") {
        // Même allure que le lecteur, avec un bouton pour connecter Spotify.
        el.innerHTML = `<div class="sp sp-${size} sp-off"><div class="sp-cover sp-empty">${icon("spotify", 34)}</div><div class="sp-info">
          <div class="sp-title">Spotify</div><div class="sub">Connecte ton compte pour voir et piloter ta musique ici.</div>
          <div class="sp-bar"><div style="width:0"></div></div>
          <button class="btn sp-connect">Connecter Spotify</button></div></div>`;
        el.querySelector<HTMLElement>(".sp-connect")!.onclick = () => ctx.openModule("spotify-player");
        return () => {};
      }
      renderConnect(el, ctx, size !== "full");
      return () => {};
    }
    el.innerHTML =
      size === "full"
        ? pageHeader("En écoute", "Contrôle ce que tu écoutes, sur n'importe quel appareil", `<button class="btn secondary" id="logout">Se déconnecter</button>`) +
          `<div class="planner"><section class="panel"><div class="sp-root"></div></section>
           <section class="panel"><h2>Appareils</h2><div id="devices"></div></section></div>`
        : `<div class="sp-root"></div>`;
    el.querySelector<HTMLElement>("#logout")?.addEventListener("click", disconnect);
    draw();
    devices();
    const again = () => setTimeout(refresh, 800);
    window.addEventListener("spotify-played", again);
    const stopTimer = every(3000, refresh);
    return () => (stopTimer(), window.removeEventListener("spotify-played", again));
  };

  let stop = mount();
  const un = onSpotifyChanged(() => {
    stop();
    stop = mount();
  });
  return () => (stop(), un());
}

const module: EssentialsModule = {
  id: "spotify-player",
  name: "En écoute",
  description: "Titre en cours, lecture / pause, morceau suivant, volume et appareils. Pilote ton app Spotify.",
  icon: "🎧",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["spotify"],
  category: "médias",
  permissions: ["oauth", "apps.launch"],
  full: (el, ctx) => player(el, ctx, "full"),
  widgets: {
    small: (el, ctx) => player(el, ctx, "small"),
    medium: (el, ctx) => player(el, ctx, "medium"),
    large: (el, ctx) => player(el, ctx, "large"),
  },
};

export default module;
