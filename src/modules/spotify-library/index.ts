import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";
import { api, isConnected, onSpotifyChanged, playOn, renderConnect } from "../../shared/spotify";
import { icon } from "../../core/icons";

interface Image { url: string }
interface Playlist { id: string; name: string; uri: string; images: Image[] | null; tracks: { total: number }; owner: { display_name: string } }
interface Track { uri: string; name: string; artists: { name: string }[]; album: { images: Image[] }; duration_ms: number }

const play = (ctx: ModuleContext, body: unknown) => playOn(ctx, body);

/** Playlist réduite à ce qu'on garde (épinglées, récentes). */
interface Mini { id: string; name: string; uri: string; image: string; sub: string }
const mini = (p: Playlist): Mini => ({ id: p.id, name: p.name, uri: p.uri, image: p.images?.[0]?.url ?? "", sub: `${p.tracks?.total ?? 0} titres` });

const PIN = `<svg class="ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v6"/></svg>`;

/** Les 3 dernières playlists écoutées (sinon les 3 premières du compte). */
async function recentPlaylists(): Promise<{ list: Mini[]; fallback: boolean }> {
  const played = await api<{ items: { context: { type: string; uri: string } | null }[] }>("/me/player/recently-played?limit=50").catch(() => null);
  const ids: string[] = [];
  for (const it of played?.items ?? []) {
    if (it.context?.type === "playlist") {
      const id = it.context.uri.split(":").pop()!;
      if (!ids.includes(id)) ids.push(id);
    }
    if (ids.length >= 3) break;
  }
  if (ids.length) {
    const list = await Promise.all(ids.map((id) => api<Playlist>(`/playlists/${id}?fields=id,name,uri,images,tracks.total`).catch(() => null)));
    const ok = list.filter((p): p is Playlist => !!p).map(mini);
    if (ok.length) return { list: ok, fallback: false };
  }
  const mine = await api<{ items: Playlist[] }>("/me/playlists?limit=3").catch(() => null);
  return { list: (mine?.items ?? []).map(mini), fallback: true };
}

/** Module de l'Accueil : ouvrir Spotify, rechercher, épinglées, récentes. */
function homeWidget(el: HTMLElement, ctx: ModuleContext, big: boolean) {
  if (!isConnected()) return renderConnect(el, ctx, true);
  const pinned = () => ctx.storage.get<Mini[]>("pinned", []);
  const isPinned = (id: string) => pinned().some((p) => p.id === id);
  const togglePin = (m: Mini) => {
    ctx.storage.set("pinned", isPinned(m.id) ? pinned().filter((p) => p.id !== m.id) : [...pinned(), m]);
    window.dispatchEvent(new Event("spotify-pins"));
  };
  // Dernières playlists gardées en mémoire : affichées tout de suite, même
  // avant que Spotify (ou internet) réponde, puis rafraîchies.
  let recent: Mini[] = ctx.storage.get<Mini[]>("recentCache", []);
  let fallback = ctx.storage.get<boolean>("recentFallback", false);
  let results: Mini[] | null = null;
  let tracks: Track[] = [];

  const tile = (m: Mini) => `<div class="spl-tile" data-uri="${esc(m.uri)}" data-id="${esc(m.id)}">
      <button class="spl-play" title="Lire « ${esc(m.name)} »">${m.image ? `<img src="${esc(m.image)}" alt="" />` : `<span class="spl-noimg">${icon("spotify", 22)}</span>`}
        <span class="spl-name ellipsis">${esc(m.name)}</span><span class="spl-sub ellipsis">${esc(m.sub)}</span></button>
      <button class="spl-pin ${isPinned(m.id) ? "on" : ""}" title="${isPinned(m.id) ? "Désépingler" : "Épingler"}" aria-label="${isPinned(m.id) ? "Désépingler" : "Épingler"} ${esc(m.name)}" aria-pressed="${isPinned(m.id)}">${PIN}</button>
    </div>`;
  const all = () => [...pinned(), ...recent, ...(results ?? [])];

  const draw = () => {
    const pins = pinned();
    const body = results
      ? `<div class="spl-title">Résultats</div>${results.length || tracks.length ? `<div class="spl-grid">${results.map(tile).join("")}</div>${tracks.length ? `<div class="spl-tracks">${tracks.map((t) => `<button class="spl-track" data-track="${esc(t.uri)}"><span class="ellipsis"><b>${esc(t.name)}</b> · ${esc(t.artists.map((a) => a.name).join(", "))}</span>${icon("play", 12)}</button>`).join("")}</div>` : ""}` : `<p class="sub">Aucun résultat.</p>`}`
      : `${pins.length ? `<div class="spl-title">Épinglées</div><div class="spl-grid">${pins.map(tile).join("")}</div>` : ""}
         <div class="spl-title">${fallback ? "Mes playlists" : "Écoutées récemment"}</div>
         <div class="spl-grid">${recent.length ? recent.map(tile).join("") : `<p class="sub">Aucune playlist pour l'instant.</p>`}</div>
         ${!pins.length ? `<p class="sub spl-hint">Clique sur l'épingle d'une playlist pour la garder ici.</p>` : ""}`;
    el.querySelector<HTMLElement>(".spl-body")!.innerHTML = body;
    el.querySelectorAll<HTMLElement>(".spl-tile").forEach((t) => {
      const m = all().find((x) => x.id === t.dataset.id)!;
      t.querySelector<HTMLElement>(".spl-play")!.onclick = () => play(ctx, { context_uri: m.uri });
      t.querySelector<HTMLElement>(".spl-pin")!.onclick = () => togglePin(m);
    });
    el.querySelectorAll<HTMLElement>("[data-track]").forEach((b) => (b.onclick = () => play(ctx, { uris: [b.dataset.track] })));
  };

  el.innerHTML = `<div class="spl ${big ? "big" : ""}">
    <div class="spl-find">
      <label class="spl-search"><span class="sr-only">Rechercher sur Spotify</span><input type="search" placeholder="Playlist, titre…" tabindex="-1" /></label>
      <button class="spl-find-btn" aria-label="Rechercher sur Spotify" title="Rechercher">${icon("search", 14)}</button>
    </div>
    <div class="spl-body"><p class="sub">Chargement…</p></div>
  </div>`;
  const input = el.querySelector<HTMLInputElement>(".spl-search input")!;
  const find = el.querySelector<HTMLElement>(".spl-find")!;
  const openFind = (on: boolean) => {
    find.classList.toggle("open", on);
    input.tabIndex = on ? 0 : -1;
    if (on) input.focus();
  };
  el.querySelector<HTMLElement>(".spl-find-btn")!.onclick = () => openFind(!find.classList.contains("open") || !!input.value);
  input.onkeydown = (e) => e.key === "Escape" && ((input.value = ""), (results = null), (tracks = []), draw(), openFind(false));
  input.onblur = () => !input.value && openFind(false);
  let timer = 0;
  input.oninput = () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (!q) return ((results = null), (tracks = []), draw());
    timer = window.setTimeout(async () => {
      const r = await api<{ playlists: { items: (Playlist | null)[] }; tracks: { items: Track[] } }>(`/search?type=playlist,track&limit=6&q=${encodeURIComponent(q)}`).catch((e) => (ctx.toast(e.message, true), null));
      if (input.value.trim() !== q) return;
      results = (r?.playlists.items ?? []).filter((p): p is Playlist => !!p).map(mini);
      tracks = (r?.tracks.items ?? []).slice(0, big ? 6 : 3);
      draw();
    }, 300);
  };
  const load = async () => {
    const r = await recentPlaylists();
    if (!r.list.length && recent.length) return; // hors ligne : on garde la mémoire
    ({ list: recent, fallback } = r);
    ctx.storage.set("recentCache", recent);
    ctx.storage.set("recentFallback", fallback);
    draw();
  };
  if (recent.length || pinned().length) draw();
  load();
  window.addEventListener("spotify-pins", draw);
  window.addEventListener("spotify-played", load);
  const un = onSpotifyChanged(() => homeWidget(el, ctx, big));
  return () => {
    window.removeEventListener("spotify-pins", draw);
    window.removeEventListener("spotify-played", load);
    un();
  };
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
      pageHeader("Playlists", "Tes playlists et la recherche") +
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
  name: "Playlists",
  description: "Tes 3 dernières playlists, tes playlists épinglées et la recherche Spotify, à lancer en un clic (ouvre Spotify si besoin).",
  icon: "📚",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["spotify"],
  category: "médias",
  permissions: ["oauth", "apps.launch"],
  full,
  widgets: {
    medium: (el, ctx) => homeWidget(el, ctx, false),
    large: (el, ctx) => homeWidget(el, ctx, true),
  },
};

export default module;
