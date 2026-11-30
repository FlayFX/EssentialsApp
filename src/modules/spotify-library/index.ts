import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";
import { api, isConnected, onSpotifyChanged, renderConnect } from "../../shared/spotify";

interface Image { url: string }
interface Playlist { id: string; name: string; uri: string; images: Image[] | null; tracks: { total: number }; owner: { display_name: string } }
interface Track { uri: string; name: string; artists: { name: string }[]; album: { images: Image[] }; duration_ms: number }

async function play(ctx: ModuleContext, body: unknown) {
  try {
    await api("/me/player/play", { method: "PUT", body });
    ctx.toast("Lecture lancée");
  } catch (e) {
    ctx.toast(e instanceof Error ? e.message : String(e), true);
  }
}

const thumb = (imgs: Image[] | null | undefined) =>
  imgs?.length ? `<img src="${esc(imgs[imgs.length > 1 ? 1 : 0].url)}" alt="" />` : `<span>🎵</span>`;

function playlistsHtml(list: Playlist[]): string {
  return `<div class="sp-grid">${list
    .map((p) => `<button class="sp-tile" data-uri="${esc(p.uri)}" title="Lire « ${esc(p.name)} »">${thumb(p.images)}
      <span class="ellipsis">${esc(p.name)}</span><span class="sub">${p.tracks.total} titres</span></button>`)
    .join("")}</div>`;
}

function full(el: HTMLElement, ctx: ModuleContext) {
  const draw = async () => {
    if (!isConnected()) return renderConnect(el, ctx, false);
    el.innerHTML =
      pageHeader("Bibliothèque Spotify", "Tes playlists et la recherche") +
      `<form class="row" id="search"><input class="input grow" name="q" placeholder="Rechercher un titre, un artiste…" /><button class="btn">Rechercher</button></form>
      <div id="results" class="mt"></div>
      <h2 class="mt">Mes playlists</h2><div id="pl"><div class="loading">Chargement…</div></div>`;
    const pl = await api<{ items: Playlist[] }>("/me/playlists?limit=50").catch((e) => (ctx.toast(e.message, true), null));
    const box = el.querySelector<HTMLElement>("#pl")!;
    box.innerHTML = pl?.items.length ? playlistsHtml(pl.items) : `<p class="muted">Aucune playlist.</p>`;
    box.querySelectorAll<HTMLElement>("[data-uri]").forEach((b) => (b.onclick = () => play(ctx, { context_uri: b.dataset.uri })));

    el.querySelector<HTMLFormElement>("#search")!.onsubmit = async (e) => {
      e.preventDefault();
      const q = ((e.currentTarget as HTMLFormElement).elements.namedItem("q") as HTMLInputElement).value.trim();
      if (!q) return;
      const r = await api<{ tracks: { items: Track[] } }>(`/search?type=track&limit=15&q=${encodeURIComponent(q)}`).catch((err) => (ctx.toast(err.message, true), null));
      const res = el.querySelector<HTMLElement>("#results")!;
      res.innerHTML = r?.tracks.items.length
        ? `<div class="sp-tracks">${r.tracks.items.map((t) => `<button class="sp-track" data-track="${esc(t.uri)}">${thumb(t.album.images)}
            <span class="grow ellipsis"><b>${esc(t.name)}</b><br><span class="sub">${esc(t.artists.map((a) => a.name).join(", "))}</span></span>
            <span class="sub">▶</span></button>`).join("")}</div>`
        : `<p class="muted">Aucun résultat.</p>`;
      res.querySelectorAll<HTMLElement>("[data-track]").forEach((b) => (b.onclick = () => play(ctx, { uris: [b.dataset.track] })));
    };
  };
  draw();
  return onSpotifyChanged(draw);
}

const module: EssentialsModule = {
  id: "spotify-library",
  name: "Bibliothèque Spotify",
  description: "Tes playlists Spotify et la recherche de titres, à lancer en un clic.",
  icon: "📚",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["spotify"],
  category: "médias",
  permissions: ["oauth", "apps.launch"],
  full,
  widgets: {
    medium: async (el, ctx) => {
      if (!isConnected()) return renderConnect(el, ctx, true);
      const pl = await api<{ items: Playlist[] }>("/me/playlists?limit=12").catch(() => null);
      el.innerHTML = pl?.items.length ? playlistsHtml(pl.items) : `<p class="muted">Aucune playlist.</p>`;
      el.querySelectorAll<HTMLElement>("[data-uri]").forEach((b) => (b.onclick = () => play(ctx, { context_uri: b.dataset.uri })));
    },
  },
};

export default module;
