import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { icon } from "../../core/icons";
import { showMenu } from "../../shared/filegrid";
import { api, isConnected, onSpotifyChanged, playOn, renderConnect } from "../../shared/spotify";
import { engineCmd, engineConnect, engineStop, onEngine, positionNow, type EngineState } from "../../shared/spotify-engine";
import "./style.css";

/**
 * Spotify intégré, façon Spotifast : bibliothèque, recherche, pages de
 * playlist / album / artiste, file d'attente, paroles et barre de lecture.
 * La musique est jouée par l'app elle-même (moteur librespot, voir
 * src-tauri/src/spotify_engine.rs) ; sans lui, on pilote l'appareil Spotify
 * actif (téléphone, app Spotify…) par l'API Web.
 */

interface Img { url: string; width?: number | null }
interface Artist { id: string; name: string; uri: string; images?: Img[]; genres?: string[]; followers?: { total: number } }
interface Album { id: string; name: string; uri: string; images: Img[]; artists: Artist[]; release_date?: string; total_tracks?: number; album_type?: string }
interface Track { id: string; uri: string; name: string; duration_ms: number; artists: Artist[]; album?: Album; explicit?: boolean; added_at?: string }
interface Playlist { id: string; name: string; uri: string; images: Img[] | null; owner: { display_name: string }; description?: string; tracks?: { total: number }; items?: { total: number } }

type View =
  | { kind: "home" }
  | { kind: "search"; q: string }
  | { kind: "liked" }
  | { kind: "playlist"; id: string }
  | { kind: "album"; id: string }
  | { kind: "artist"; id: string };

const img = (imgs?: Img[] | null, big = false) => {
  if (!imgs?.length) return "";
  const sorted = [...imgs].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (big ? sorted[sorted.length - 1] : sorted.find((i) => (i.width ?? 300) >= 64) ?? sorted[0]).url;
};
const time = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
const total = (ms: number) => {
  const m = Math.round(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
};
const names = (a: Artist[]) => a.map((x) => x.name).join(", ");
const cover = (src: string, cls = "") => (src ? `<img class="sfy-cover ${cls}" src="${esc(src)}" alt="" loading="lazy" />` : `<span class="sfy-cover sfy-noimg ${cls}">${icon("music", 18)}</span>`);

/** Titres d'une playlist (nouvelle route « items », sinon « tracks »), 500 max. */
async function playlistTracks(id: string): Promise<Track[]> {
  const out: Track[] = [];
  for (const route of ["items", "tracks"]) {
    try {
      for (let offset = 0; offset < 500; offset += 50) {
        const page = await api<{ items: { track?: Track | null; item?: Track | null; added_at?: string }[]; next: string | null }>(`/playlists/${id}/${route}?limit=50&offset=${offset}`);
        for (const it of page?.items ?? []) {
          const t = it.item ?? it.track;
          if (t?.uri?.startsWith("spotify:track:")) out.push({ ...t, added_at: it.added_at });
        }
        if (!page?.next) return out;
      }
      return out;
    } catch (e) {
      if (route === "tracks") throw e;
    }
  }
  return out;
}

function full(el: HTMLElement, ctx: ModuleContext) {
  let view: View = ctx.storage.get<View>("view", { kind: "home" });
  const history: View[] = [];
  let engine: EngineState | null = null;
  let playlists: Playlist[] = [];
  let panel: "" | "queue" | "lyrics" = ctx.storage.get<"" | "queue" | "lyrics">("panel", "");
  let alive = true;
  let liked = new Set<string>();
  /** État de lecture par l'API Web quand le lecteur intégré ne joue pas. */
  let web: { playing: boolean; track: Track | null; position: number; at: number; volume: number; shuffle: boolean; repeat: string; device: string } | null = null;

  el.classList.add("sfy-host");
  el.innerHTML = `<div class="sfy">
    <aside class="sfy-side" aria-label="Bibliothèque">
      <nav class="sfy-nav">
        <button data-go="home">${icon("home", 18)}<span>Accueil</span></button>
        <button data-go="search">${icon("search", 18)}<span>Rechercher</span></button>
      </nav>
      <div class="sfy-lib">
        <div class="sfy-lib-head"><b>Ta bibliothèque</b></div>
        <div class="sfy-lib-list"></div>
      </div>
    </aside>
    <main class="sfy-main" tabindex="-1"></main>
    <aside class="sfy-panel" hidden></aside>
    <footer class="sfy-bar"></footer>
  </div>`;
  const main = el.querySelector<HTMLElement>(".sfy-main")!;
  const side = el.querySelector<HTMLElement>(".sfy-lib-list")!;
  const bar = el.querySelector<HTMLElement>(".sfy-bar")!;
  const pane = el.querySelector<HTMLElement>(".sfy-panel")!;

  // ---------- Lecture ----------

  const usingEngine = () => !!engine?.connected;
  async function play(body: { context?: string; track?: string; uris?: string[]; index?: number }) {
    if (usingEngine()) {
      try {
        await engineCmd("load", body);
      } catch (e) {
        ctx.toast(String(e), true);
      }
      return;
    }
    const web: Record<string, unknown> = {};
    if (body.context) web.context_uri = body.context;
    if (body.uris) web.uris = body.uris;
    if (body.track && body.context) web.offset = { uri: body.track };
    if (body.track && !body.context && !body.uris) web.uris = [body.track];
    await playOn(ctx, web);
    setTimeout(pollWeb, 800);
  }
  async function control(cmd: string, value?: unknown) {
    if (engine?.connected && (engine.active || cmd === "here") && cmd !== "queue") {
      return engineCmd(cmd, value).catch((e) => ctx.toast(String(e), true));
    }
    const map: Record<string, [string, string]> = {
      toggle: [web?.playing ? "PUT" : "PUT", web?.playing ? "/me/player/pause" : "/me/player/play"],
      next: ["POST", "/me/player/next"], prev: ["POST", "/me/player/previous"],
    };
    try {
      if (map[cmd]) await api(map[cmd][1], { method: map[cmd][0] });
      else if (cmd === "seek") await api(`/me/player/seek?position_ms=${Math.round(Number(value))}`, { method: "PUT" });
      else if (cmd === "volume") await api(`/me/player/volume?volume_percent=${Math.round(Number(value))}`, { method: "PUT" });
      else if (cmd === "shuffle") await api(`/me/player/shuffle?state=${value}`, { method: "PUT" });
      else if (cmd === "repeat") await api(`/me/player/repeat?state=${value}`, { method: "PUT" });
      else if (cmd === "queue") await api(`/me/player/queue?uri=${encodeURIComponent(String(value))}`, { method: "POST" });
    } catch (e) {
      ctx.toast(e instanceof Error ? e.message : String(e), true);
    }
    setTimeout(pollWeb, 500);
  }

  async function pollWeb() {
    if (!alive || !isConnected() || engine?.active || document.visibilityState !== "visible") return;
    const p = await api<{ is_playing: boolean; item: Track | null; progress_ms: number; shuffle_state: boolean; repeat_state: string; device: { name: string; volume_percent: number } }>("/me/player").catch(() => null);
    web = p ? { playing: p.is_playing, track: p.item, position: p.progress_ms ?? 0, at: Date.now(), volume: p.device?.volume_percent ?? 50, shuffle: p.shuffle_state, repeat: p.repeat_state ?? "off", device: p.device?.name ?? "" } : null;
    drawBar();
  }

  // ---------- Barre de lecture ----------

  type Now = { playing: boolean; title: string; artists: string; artistId?: string; albumId?: string; cover: string; dur: number; pos: number; volume: number; shuffle: boolean; repeat: string; where: string; uri: string };
  const now = (): Now | null => {
    if (engine?.active && engine.track) {
      return { playing: engine.playing, title: engine.track.name, artists: engine.track.artists.join(", "), cover: engine.track.cover, dur: engine.track.duration_ms, pos: positionNow(engine), volume: engine.volume, shuffle: engine.shuffle, repeat: engine.repeat, where: "Sur ce PC", uri: engine.track.uri };
    }
    if (web?.track) {
      const pos = Math.min(web.track.duration_ms, web.position + (web.playing ? Date.now() - web.at : 0));
      return { playing: web.playing, title: web.track.name, artists: names(web.track.artists), artistId: web.track.artists[0]?.id, albumId: web.track.album?.id, cover: img(web.track.album?.images), dur: web.track.duration_ms, pos, volume: web.volume, shuffle: web.shuffle, repeat: web.repeat, where: web.device ? `Sur ${web.device}` : "", uri: web.track.uri };
    }
    return null;
  };
  let seeking = false;
  function drawBar() {
    if (seeking) return;
    const n = now();
    const pct = n?.dur ? (n.pos / n.dur) * 100 : 0;
    const rep = n?.repeat ?? "off";
    bar.innerHTML = `
      <div class="sfy-now">${cover(n?.cover ?? "")}<div class="sfy-now-txt"><b class="ellipsis">${esc(n?.title ?? "Rien en lecture")}</b>
        <span class="sub ellipsis">${esc(n?.artists ?? (engine?.connected ? "Choisis une playlist pour commencer" : ""))}</span></div>
        ${n ? `<button class="sfy-ib ${liked.has(n.uri) ? "on" : ""}" data-like="${esc(n.uri)}" aria-label="${liked.has(n.uri) ? "Retirer des titres likés" : "Ajouter aux titres likés"}" title="Titres likés">${icon("heart", 16)}</button>` : ""}</div>
      <div class="sfy-ctl">
        <div class="sfy-ctl-row">
          <button class="sfy-ib ${n?.shuffle ? "on" : ""}" data-c="shuffle" aria-label="Lecture aléatoire" title="Lecture aléatoire">${icon("shuffle", 17)}</button>
          <button class="sfy-ib" data-c="prev" aria-label="Précédent">${icon("prev", 18)}</button>
          <button class="sfy-play" data-c="toggle" aria-label="${n?.playing ? "Pause" : "Lecture"}">${icon(n?.playing ? "pause" : "play", 18)}</button>
          <button class="sfy-ib" data-c="next" aria-label="Suivant">${icon("next", 18)}</button>
          <button class="sfy-ib ${rep !== "off" ? "on" : ""}" data-c="repeat" aria-label="Répéter" title="${rep === "track" ? "Répète ce titre" : rep === "context" ? "Répète la liste" : "Répéter"}">${icon(rep === "track" ? "repeat1" : "repeat", 17)}</button>
        </div>
        <div class="sfy-seek"><span>${time(n?.pos ?? 0)}</span><input type="range" min="0" max="1000" value="${Math.round(pct * 10)}" aria-label="Position" data-seek style="--p:${pct}%" ${n ? "" : "disabled"} /><span>${time(n?.dur ?? 0)}</span></div>
      </div>
      <div class="sfy-right">
        <button class="sfy-ib ${panel === "lyrics" ? "on" : ""}" data-panel="lyrics" aria-label="Paroles" title="Paroles">${icon("lyrics", 17)}</button>
        <button class="sfy-ib ${panel === "queue" ? "on" : ""}" data-panel="queue" aria-label="File d'attente" title="File d'attente">${icon("list", 17)}</button>
        <button class="sfy-dev ${engine?.active ? "here" : ""}" data-dev title="Appareil de lecture">${icon("pc", 15)}<span class="ellipsis">${esc(n?.where || (engine?.connected ? "Sur ce PC" : "Appareil"))}</span></button>
        <span class="sfy-vol">${icon("volhigh", 16)}<input type="range" min="0" max="100" value="${n?.volume ?? engine?.volume ?? 50}" aria-label="Volume" data-vol style="--p:${n?.volume ?? engine?.volume ?? 50}%" /></span>
      </div>`;
    bar.querySelectorAll<HTMLElement>("[data-c]").forEach((b) => (b.onclick = () => {
      const c = b.dataset.c!;
      if (c === "shuffle") return control("shuffle", !(n?.shuffle ?? false));
      if (c === "repeat") return control("repeat", rep === "off" ? "context" : rep === "context" ? "track" : "off");
      return control(c);
    }));
    const seek = bar.querySelector<HTMLInputElement>("[data-seek]")!;
    seek.onpointerdown = () => (seeking = true);
    seek.oninput = () => seek.style.setProperty("--p", `${Number(seek.value) / 10}%`);
    seek.onchange = () => {
      seeking = false;
      if (n) control("seek", (Number(seek.value) / 1000) * n.dur);
    };
    const vol = bar.querySelector<HTMLInputElement>("[data-vol]")!;
    let vt = 0;
    vol.oninput = () => {
      vol.style.setProperty("--p", `${vol.value}%`);
      clearTimeout(vt);
      vt = window.setTimeout(() => control("volume", Number(vol.value)), 120);
    };
    bar.querySelectorAll<HTMLElement>("[data-panel]").forEach((b) => (b.onclick = () => {
      panel = panel === b.dataset.panel ? "" : (b.dataset.panel as "queue" | "lyrics");
      ctx.storage.set("panel", panel);
      drawPanel();
      drawBar();
    }));
    bar.querySelector<HTMLElement>("[data-like]")?.addEventListener("click", () => n && toggleLike(n.uri));
    bar.querySelector<HTMLElement>("[data-dev]")!.onclick = (e) => deviceMenu(e.currentTarget as HTMLElement);
  }

  async function deviceMenu(anchor: HTMLElement) {
    const r = anchor.getBoundingClientRect();
    const devs = isConnected() ? ((await api<{ devices: { id: string; name: string; is_active: boolean }[] }>("/me/player/devices").catch(() => null))?.devices ?? []) : [];
    const entries: Parameters<typeof showMenu>[2] = ["#Écouter sur"];
    if (engine?.supported) {
      entries.push([`${engine.active ? "● " : ""}Ce PC (dans l'app)`, async () => {
        if (!engine?.connected) await connectEngine();
        await engineCmd("here").catch((e) => ctx.toast(String(e), true));
      }]);
    }
    for (const d of devs.filter((d) => d.id !== engine?.device_id)) {
      entries.push([`${d.is_active ? "● " : ""}${d.name}`, () => api("/me/player", { method: "PUT", body: { device_ids: [d.id], play: true } }).then(() => setTimeout(pollWeb, 800)).catch((e) => ctx.toast(e.message, true))]);
    }
    if (entries.length === 1) entries.push(["Aucun appareil : ouvre Spotify ou active la lecture ici", () => {}]);
    if (engine?.connected) entries.push("-", ["Désactiver la lecture dans l'app", () => engineStop(false)], ["Se déconnecter de Spotify (lecture)", () => engineStop(true)]);
    showMenu(r.left, r.top - 8 - Math.min(320, entries.length * 36), entries);
  }

  async function toggleLike(uri: string) {
    const id = uri.split(":").pop()!;
    const on = liked.has(uri);
    try {
      await api(`/me/tracks?ids=${id}`, { method: on ? "DELETE" : "PUT" });
      on ? liked.delete(uri) : liked.add(uri);
      ctx.toast(on ? "Retiré des titres likés" : "Ajouté aux titres likés");
      drawBar();
    } catch (e) {
      ctx.toast(`Reconnecte Spotify pour pouvoir liker (${e instanceof Error ? e.message : e})`, true);
    }
  }

  // ---------- Panneau : file d'attente / paroles ----------

  let lyricsFor = "";
  let lyrics: { t: number; line: string }[] | string | null = null;
  async function drawPanel() {
    pane.hidden = !panel;
    el.querySelector(".sfy")!.classList.toggle("with-panel", !!panel);
    if (!panel) return;
    if (panel === "queue") {
      pane.innerHTML = `<div class="sfy-panel-head"><b>File d'attente</b></div><div class="sfy-q">${skeleton(5)}</div>`;
      const q = await api<{ currently_playing: Track | null; queue: Track[] }>("/me/player/queue").catch(() => null);
      const box = pane.querySelector<HTMLElement>(".sfy-q");
      if (!box) return;
      box.innerHTML = q?.currently_playing
        ? `<p class="sfy-q-lbl">En cours</p>${trackMini(q.currently_playing)}<p class="sfy-q-lbl">À suivre</p>${q.queue.slice(0, 30).map(trackMini).join("") || `<p class="sub">Rien après ce titre.</p>`}`
        : `<p class="sub">La file d'attente apparaît quand une musique joue.</p>`;
      return;
    }
    const n = now();
    if (!n) {
      pane.innerHTML = `<div class="sfy-panel-head"><b>Paroles</b></div><p class="sub">Lance un titre pour voir ses paroles.</p>`;
      return;
    }
    if (lyricsFor !== n.uri) {
      lyricsFor = n.uri;
      lyrics = null;
      pane.innerHTML = `<div class="sfy-panel-head"><b>Paroles</b></div><p class="sub">Recherche des paroles…</p>`;
      const artist = n.artists.split(",")[0].trim();
      try {
        const r = await fetch(`https://lrclib.net/api/get?${new URLSearchParams({ track_name: n.title, artist_name: artist, duration: String(Math.round(n.dur / 1000)) })}`);
        const j = r.ok ? await r.json() : null;
        if (j?.syncedLyrics) {
          lyrics = String(j.syncedLyrics).split("\n").map((l) => {
            const m = l.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s?(.*)$/);
            return m ? { t: (Number(m[1]) * 60 + Number(m[2])) * 1000, line: m[3] } : null;
          }).filter((x): x is { t: number; line: string } => !!x);
        } else lyrics = j?.plainLyrics ? String(j.plainLyrics) : "";
      } catch {
        lyrics = "";
      }
      if (lyricsFor !== n.uri) return;
    }
    renderLyrics();
  }
  function renderLyrics() {
    if (panel !== "lyrics") return;
    const n = now();
    if (!n || lyrics == null) return;
    if (typeof lyrics === "string") {
      pane.innerHTML = `<div class="sfy-panel-head"><b>Paroles</b><span class="sub">LRCLIB</span></div>${lyrics ? `<div class="sfy-lyr plain">${esc(lyrics).replace(/\n/g, "<br>")}</div>` : `<p class="sub">Pas de paroles trouvées pour ce titre.</p>`}`;
      return;
    }
    const idx = lyrics.reduce((acc, l, i) => (l.t <= n.pos ? i : acc), -1);
    const box = pane.querySelector<HTMLElement>(".sfy-lyr");
    if (box && box.dataset.uri === n.uri) {
      box.querySelectorAll(".on").forEach((x) => x.classList.remove("on"));
      const cur = box.querySelector<HTMLElement>(`[data-l="${idx}"]`);
      if (cur && !cur.classList.contains("on")) {
        cur.classList.add("on");
        cur.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      return;
    }
    pane.innerHTML = `<div class="sfy-panel-head"><b>Paroles</b><span class="sub">LRCLIB · clique une ligne pour y aller</span></div>
      <div class="sfy-lyr" data-uri="${esc(n.uri)}">${lyrics.map((l, i) => `<p data-l="${i}" data-t="${l.t}" class="${i === idx ? "on" : ""}">${esc(l.line) || "♪"}</p>`).join("")}</div>`;
    pane.querySelectorAll<HTMLElement>("[data-t]").forEach((p) => (p.onclick = () => control("seek", Number(p.dataset.t))));
  }

  const trackMini = (t: Track) => `<div class="sfy-mini">${cover(img(t.album?.images))}<span class="ellipsis"><b>${esc(t.name)}</b><span class="sub">${esc(names(t.artists))}</span></span></div>`;
  const skeleton = (n: number) => Array.from({ length: n }, () => `<div class="sfy-sk"></div>`).join("");

  // ---------- Bibliothèque (colonne de gauche) ----------

  async function loadLibrary() {
    side.innerHTML = skeleton(6);
    const res = await api<{ items: Playlist[] }>("/me/playlists?limit=50").catch(() => null);
    playlists = res?.items?.filter(Boolean) ?? [];
    drawSide();
  }
  function drawSide() {
    const sel = (k: string) => (view.kind === "playlist" && view.id === k) || (k === "liked" && view.kind === "liked");
    side.innerHTML = `<button class="sfy-lib-item ${sel("liked") ? "on" : ""}" data-v='${JSON.stringify({ kind: "liked" })}'><span class="sfy-cover sfy-liked">${icon("heart", 16)}</span><span class="ellipsis"><b>Titres likés</b><span class="sub">Playlist</span></span></button>
      ${playlists.map((p) => `<button class="sfy-lib-item ${sel(p.id) ? "on" : ""}" data-v='${esc(JSON.stringify({ kind: "playlist", id: p.id }))}'>${cover(img(p.images))}<span class="ellipsis"><b>${esc(p.name)}</b><span class="sub">Playlist · ${esc(p.owner?.display_name ?? "")}</span></span></button>`).join("")}`;
    side.querySelectorAll<HTMLElement>("[data-v]").forEach((b) => (b.onclick = () => go(JSON.parse(b.dataset.v!))));
  }

  // ---------- Pages ----------

  function go(v: View, push = true) {
    if (push && JSON.stringify(v) !== JSON.stringify(view)) history.push(view);
    view = v;
    ctx.storage.set("view", v);
    el.querySelectorAll<HTMLElement>("[data-go]").forEach((b) => b.classList.toggle("on", b.dataset.go === v.kind));
    drawSide();
    render();
  }
  const back = () => history.length && go(history.pop()!, false);

  let renderSeq = 0;
  async function render() {
    const my = ++renderSeq;
    const ok = () => my === renderSeq && alive;
    main.scrollTop = 0;
    const top = `<div class="sfy-top">${history.length ? `<button class="sfy-ib" data-back aria-label="Retour">${icon("chevl", 18)}</button>` : ""}<span class="grow"></span>${engineBadge()}</div>`;
    main.innerHTML = top + `<div class="sfy-loading">${skeleton(8)}</div>`;
    bindTop();
    try {
      let html = "";
      if (view.kind === "home") html = await homeHtml();
      else if (view.kind === "search") html = searchHtml(view.q);
      else if (view.kind === "liked") {
        const items: Track[] = [];
        for (let o = 0; o < 300; o += 50) {
          const p = await api<{ items: { track: Track; added_at: string }[]; next: string | null }>(`/me/tracks?limit=50&offset=${o}`);
          items.push(...(p?.items ?? []).map((x) => ({ ...x.track, added_at: x.added_at })));
          if (!p?.next) break;
        }
        items.forEach((t) => liked.add(t.uri));
        html = header({ kind: "Playlist", title: "Titres likés", sub: `${items.length} titres · ${total(items.reduce((s, t) => s + t.duration_ms, 0))}`, cover: "", liked: true }) + tracksHtml(items, { uris: true });
        cache = { tracks: items, context: "" };
      } else if (view.kind === "playlist") {
        const id = view.id;
        const [p, tracks] = await Promise.all([api<Playlist>(`/playlists/${id}?fields=id,name,uri,images,owner(display_name),description`), playlistTracks(id).catch(() => [] as Track[])]);
        html = header({ kind: "Playlist", title: p?.name ?? "Playlist", sub: `${esc(p?.owner?.display_name ?? "")} · ${tracks.length} titres · ${total(tracks.reduce((s, t) => s + t.duration_ms, 0))}`, cover: img(p?.images, true), desc: p?.description }) +
          (tracks.length ? tracksHtml(tracks, {}) : `<p class="sfy-empty">Spotify ne partage pas le contenu de cette playlist avec les apps (playlists faites pour toi). Tu peux quand même la lancer.</p>`);
        cache = { tracks, context: p?.uri ?? `spotify:playlist:${id}` };
      } else if (view.kind === "album") {
        const a = await api<Album & { tracks: { items: Track[] } }>(`/albums/${view.id}`);
        const tracks = (a?.tracks.items ?? []).map((t) => ({ ...t, album: a! }));
        html = header({ kind: a?.album_type === "single" ? "Single" : "Album", title: a?.name ?? "", sub: `${names(a?.artists ?? [])} · ${(a?.release_date ?? "").slice(0, 4)} · ${tracks.length} titres`, cover: img(a?.images, true) }) + tracksHtml(tracks, { noAlbum: true });
        cache = { tracks, context: a?.uri ?? "" };
      } else if (view.kind === "artist") {
        const [a, top, albums] = await Promise.all([
          api<Artist>(`/artists/${view.id}`),
          api<{ tracks: Track[] }>(`/artists/${view.id}/top-tracks?market=from_token`).catch(() => null),
          api<{ items: Album[] }>(`/artists/${view.id}/albums?include_groups=album,single&limit=24`).catch(() => null),
        ]);
        const tracks = top?.tracks ?? [];
        html = header({ kind: "Artiste", title: a?.name ?? "", sub: a?.followers ? `${a.followers.total.toLocaleString("fr-FR")} abonnés` : "", cover: img(a?.images, true), round: true, context: a?.uri }) +
          (tracks.length ? `<h2 class="sfy-h2">Populaires</h2>${tracksHtml(tracks.slice(0, 10), { uris: true })}` : "") +
          (albums?.items.length ? `<h2 class="sfy-h2">Discographie</h2><div class="sfy-cards">${albums.items.map(albumCard).join("")}</div>` : "");
        cache = { tracks, context: a?.uri ?? "" };
      }
      if (!ok()) return;
      main.innerHTML = top + html;
      bindTop();
      bindPage();
    } catch (e) {
      if (!ok()) return;
      main.innerHTML = top + `<div class="sfy-error">${icon("spotify", 30)}<h3>Impossible de charger cette page</h3><p class="sub">${esc(e instanceof Error ? e.message : String(e))}</p><button class="btn small" data-retry>Réessayer</button></div>`;
      bindTop();
      main.querySelector<HTMLElement>("[data-retry]")!.onclick = () => render();
    }
  }
  let cache: { tracks: Track[]; context: string } = { tracks: [], context: "" };

  const engineBadge = () => {
    if (!engine?.supported) return "";
    if (engine.connecting) return `<span class="sfy-badge">Connexion à Spotify…</span>`;
    if (engine.connected) return `<span class="sfy-badge ok" title="Ce PC apparaît dans Spotify Connect sous le nom « ${esc(engine.device_name)} »">${icon("pc", 13)} Lecture dans l'app</span>`;
    return `<button class="sfy-badge cta" data-engine>${icon("play", 12)} Écouter dans l'app</button>`;
  };
  function bindTop() {
    main.querySelector<HTMLElement>("[data-back]")?.addEventListener("click", back);
    main.querySelector<HTMLElement>("[data-engine]")?.addEventListener("click", () => connectEngine());
  }

  function header(h: { kind: string; title: string; sub: string; cover: string; desc?: string; round?: boolean; liked?: boolean; context?: string }) {
    return `<header class="sfy-hero">
      ${h.liked ? `<span class="sfy-hero-cover sfy-liked big">${icon("heart", 54)}</span>` : h.cover ? `<img class="sfy-hero-cover ${h.round ? "round" : ""}" src="${esc(h.cover)}" alt="" />` : `<span class="sfy-hero-cover sfy-noimg">${icon("music", 40)}</span>`}
      <div class="sfy-hero-txt"><span class="sfy-kicker">${esc(h.kind)}</span><h1>${esc(h.title)}</h1>${h.desc ? `<p class="sub sfy-desc">${h.desc.replace(/<[^>]+>/g, "")}</p>` : ""}<span class="sub">${h.sub}</span>
        <div class="sfy-hero-actions"><button class="sfy-bigplay" data-playall aria-label="Tout lire">${icon("play", 22)}</button>
        <button class="sfy-ib" data-shuffleall aria-label="Lecture aléatoire" title="Lecture aléatoire">${icon("shuffle", 20)}</button></div></div>
    </header>`;
  }
  function tracksHtml(tracks: Track[], o: { noAlbum?: boolean; uris?: boolean }) {
    return `<div class="sfy-tracks ${o.noAlbum ? "no-album" : ""}" role="list" data-uris="${o.uris ? 1 : 0}">
      <div class="sfy-th"><span>#</span><span>Titre</span>${o.noAlbum ? "" : "<span>Album</span>"}<span>${icon("clock", 14)}</span></div>
      ${tracks.map((t, i) => `<div class="sfy-tr" role="listitem" data-i="${i}" tabindex="0">
        <span class="sfy-n"><span>${i + 1}</span>${icon("play", 13)}</span>
        <span class="sfy-t">${o.noAlbum ? "" : cover(img(t.album?.images))}<span class="ellipsis"><b>${esc(t.name)}</b><span class="sub">${t.explicit ? `<i class="sfy-e">E</i>` : ""}${t.artists.map((a) => `<a data-artist="${a.id}">${esc(a.name)}</a>`).join(", ")}</span></span></span>
        ${o.noAlbum ? "" : `<span class="sfy-al ellipsis sub">${t.album ? `<a data-album="${t.album.id}">${esc(t.album.name)}</a>` : ""}</span>`}
        <span class="sfy-d sub">${time(t.duration_ms)}</span>
      </div>`).join("")}</div>`;
  }
  const albumCard = (a: Album) => `<button class="sfy-card" data-album="${a.id}">${cover(img(a.images, true), "sq")}<b class="ellipsis">${esc(a.name)}</b><span class="sub ellipsis">${esc((a.release_date ?? "").slice(0, 4))} · ${a.album_type === "single" ? "Single" : "Album"}</span></button>`;
  const playlistCard = (p: Playlist) => `<button class="sfy-card" data-playlist="${p.id}">${cover(img(p.images, true), "sq")}<b class="ellipsis">${esc(p.name)}</b><span class="sub ellipsis">${esc(p.owner?.display_name ?? "")}</span></button>`;
  const artistCard = (a: Artist) => `<button class="sfy-card round" data-artist="${a.id}">${cover(img(a.images, true), "sq round")}<b class="ellipsis">${esc(a.name)}</b><span class="sub">Artiste</span></button>`;

  async function homeHtml() {
    const hour = new Date().getHours();
    const hello = hour < 6 ? "Bonne nuit" : hour < 18 ? "Bonjour" : "Bonsoir";
    const [recent, top, topTracks] = await Promise.all([
      api<{ items: { track: Track; context: { type: string; uri: string } | null }[] }>("/me/player/recently-played?limit=50").catch(() => null),
      api<{ items: Artist[] }>("/me/top/artists?limit=12&time_range=short_term").catch(() => null),
      api<{ items: Track[] }>("/me/top/tracks?limit=10&time_range=short_term").catch(() => null),
    ]);
    // Contextes récents (playlists, albums) : on retrouve leurs noms.
    const seen = new Set<string>();
    const ctxs: string[] = [];
    for (const it of recent?.items ?? []) {
      const u = it.context?.uri;
      if (u && !seen.has(u) && /playlist|album/.test(it.context!.type)) (seen.add(u), ctxs.push(u));
      if (ctxs.length >= 8) break;
    }
    const quick = ctxs.map((u) => {
      const id = u.split(":").pop()!;
      if (u.includes(":playlist:")) {
        const p = playlists.find((x) => x.id === id);
        return p ? { name: p.name, img: img(p.images), v: { kind: "playlist", id } as View, uri: u } : null;
      }
      const t = recent!.items.find((x) => x.context?.uri === u)?.track;
      return t?.album ? { name: t.album.name, img: img(t.album.images), v: { kind: "album", id: t.album.id } as View, uri: u } : null;
    }).filter(Boolean) as { name: string; img: string; v: View; uri: string }[];
    const quickList = quick.length ? quick : playlists.slice(0, 8).map((p) => ({ name: p.name, img: img(p.images), v: { kind: "playlist", id: p.id } as View, uri: p.uri }));
    cache = { tracks: topTracks?.items ?? [], context: "" };
    return `<h1 class="sfy-hello">${hello}</h1>
      <div class="sfy-quick">${quickList.map((q) => `<div class="sfy-q-tile" data-v='${esc(JSON.stringify(q.v))}'>${cover(q.img)}<b class="ellipsis">${esc(q.name)}</b><button class="sfy-q-play" data-ctx="${esc(q.uri)}" aria-label="Lire ${esc(q.name)}">${icon("play", 16)}</button></div>`).join("")}</div>
      ${topTracks?.items.length ? `<h2 class="sfy-h2">Tes titres du moment</h2>${tracksHtml(topTracks.items, { uris: true })}` : ""}
      ${top?.items.length ? `<h2 class="sfy-h2">Tes artistes du moment</h2><div class="sfy-cards">${top.items.map(artistCard).join("")}</div>` : ""}
      ${playlists.length ? `<h2 class="sfy-h2">Tes playlists</h2><div class="sfy-cards">${playlists.slice(0, 18).map(playlistCard).join("")}</div>` : ""}`;
  }

  function searchHtml(q: string) {
    setTimeout(() => {
      const input = main.querySelector<HTMLInputElement>(".sfy-search input");
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      let t = 0;
      input.oninput = () => {
        clearTimeout(t);
        t = window.setTimeout(() => {
          view = { kind: "search", q: input.value };
          ctx.storage.set("view", view);
          runSearch(input.value);
        }, 280);
      };
      if (q) runSearch(q);
    });
    return `<label class="sfy-search">${icon("search", 18)}<span class="sr-only">Rechercher</span><input type="search" placeholder="Que veux-tu écouter ?" value="${esc(q)}" /></label><div class="sfy-results"><p class="sub">Titres, artistes, albums, playlists.</p></div>`;
  }
  let searchSeq = 0;
  async function runSearch(q: string) {
    const my = ++searchSeq;
    const box = main.querySelector<HTMLElement>(".sfy-results");
    if (!box) return;
    if (!q.trim()) return void (box.innerHTML = `<p class="sub">Titres, artistes, albums, playlists.</p>`);
    box.innerHTML = skeleton(6);
    const r = await api<{ tracks: { items: Track[] }; artists: { items: Artist[] }; albums: { items: Album[] }; playlists: { items: (Playlist | null)[] } }>(`/search?type=track,artist,album,playlist&limit=10&q=${encodeURIComponent(q)}`).catch((e) => (ctx.toast(e.message, true), null));
    if (my !== searchSeq || !box.isConnected) return;
    const tracks = r?.tracks.items ?? [];
    cache = { tracks, context: "" };
    box.innerHTML = r ? `${tracks.length ? `<h2 class="sfy-h2">Titres</h2>${tracksHtml(tracks, { uris: true })}` : ""}
      ${r.artists.items.length ? `<h2 class="sfy-h2">Artistes</h2><div class="sfy-cards">${r.artists.items.map(artistCard).join("")}</div>` : ""}
      ${r.albums.items.length ? `<h2 class="sfy-h2">Albums</h2><div class="sfy-cards">${r.albums.items.map(albumCard).join("")}</div>` : ""}
      ${r.playlists.items.filter(Boolean).length ? `<h2 class="sfy-h2">Playlists</h2><div class="sfy-cards">${(r.playlists.items.filter(Boolean) as Playlist[]).map(playlistCard).join("")}</div>` : ""}` || `<p class="sub">Aucun résultat.</p>` : `<p class="sub">Recherche impossible.</p>`;
    bindPage();
  }

  function bindPage() {
    main.querySelectorAll<HTMLElement>("[data-v]").forEach((b) => (b.onclick = (e) => {
      if ((e.target as HTMLElement).closest("[data-ctx]")) return;
      go(JSON.parse(b.dataset.v!));
    }));
    main.querySelectorAll<HTMLElement>("[data-ctx]").forEach((b) => (b.onclick = (e) => (e.stopPropagation(), play({ context: b.dataset.ctx! }))));
    main.querySelectorAll<HTMLElement>("[data-album]").forEach((b) => (b.onclick = (e) => (e.stopPropagation(), go({ kind: "album", id: b.dataset.album! }))));
    main.querySelectorAll<HTMLElement>("[data-artist]").forEach((b) => (b.onclick = (e) => (e.stopPropagation(), go({ kind: "artist", id: b.dataset.artist! }))));
    main.querySelectorAll<HTMLElement>("[data-playlist]").forEach((b) => (b.onclick = () => go({ kind: "playlist", id: b.dataset.playlist! })));
    const playAll = (shuffle: boolean) => {
      if (shuffle) control("shuffle", true);
      if (cache.context) play({ context: cache.context });
      else if (cache.tracks.length) play({ uris: cache.tracks.slice(0, 100).map((t) => t.uri) });
    };
    main.querySelector<HTMLElement>("[data-playall]")?.addEventListener("click", () => playAll(false));
    main.querySelector<HTMLElement>("[data-shuffleall]")?.addEventListener("click", () => playAll(true));
    main.querySelectorAll<HTMLElement>(".sfy-tracks").forEach((list) => {
      const useUris = list.dataset.uris === "1";
      list.querySelectorAll<HTMLElement>(".sfy-tr").forEach((row) => {
        const t = cache.tracks[Number(row.dataset.i)];
        if (!t) return;
        const start = () => (useUris || !cache.context ? play({ uris: cache.tracks.slice(0, 100).map((x) => x.uri), track: t.uri }) : play({ context: cache.context, track: t.uri }));
        row.ondblclick = start;
        row.querySelector<HTMLElement>(".sfy-n")!.onclick = start;
        row.onkeydown = (e) => e.key === "Enter" && start();
        row.oncontextmenu = (e) => {
          e.preventDefault();
          showMenu(e.clientX, e.clientY, [
            ["Lire", start],
            ["Ajouter à la file d'attente", () => control("queue", t.uri).then(() => ctx.toast("Ajouté à la file d'attente"))],
            [liked.has(t.uri) ? "Retirer des titres likés" : "Ajouter aux titres likés", () => toggleLike(t.uri)],
            "-",
            ...(t.album ? [["Aller à l'album", () => go({ kind: "album", id: t.album!.id })] as [string, () => void]] : []),
            ...(t.artists[0] ? [["Aller à l'artiste", () => go({ kind: "artist", id: t.artists[0].id })] as [string, () => void]] : []),
            ["Copier le lien", () => navigator.clipboard.writeText(`https://open.spotify.com/track/${t.id}`).then(() => ctx.toast("Lien copié"))],
          ]);
        };
      });
    });
  }

  // ---------- Connexion ----------

  async function connectEngine(fresh = false) {
    try {
      if (!engine?.saved_login || fresh) ctx.toast("Connecte-toi à Spotify dans ton navigateur, puis reviens ici.");
      await engineConnect(fresh);
      ctx.toast("Lecture dans l'app activée : ce PC apparaît aussi dans Spotify Connect.");
    } catch (e) {
      ctx.toast(String(e), true);
    }
  }

  function onboarding() {
    main.innerHTML = `<div class="sfy-onb">
      <span class="sfy-onb-logo">${icon("spotify", 40)}</span>
      <h1>Spotify, directement dans l'app</h1>
      <p class="sub">Ta bibliothèque, la recherche, les paroles et la musique jouée par EssentialsApp, sans l'app Spotify. La lecture demande un compte Premium.</p>
      <ol class="sfy-steps">
        <li class="${isConnected() ? "done" : ""}"><b>1. Relie ta bibliothèque</b><span class="sub">Pour voir tes playlists et chercher (Client ID Spotify, 2 minutes).</span><div class="sfy-connect"></div></li>
        <li class="${engine?.connected ? "done" : ""}"><b>2. Active la lecture dans l'app</b><span class="sub">Une connexion dans le navigateur, une seule fois.</span>
          ${engine?.supported === false ? `<span class="sub">Disponible dans l'app Windows.</span>` : `<button class="btn small" data-engine-onb ${engine?.connecting ? "disabled" : ""}>${engine?.connected ? "Lecture activée" : engine?.connecting ? "Connexion…" : "Activer la lecture"}</button>`}</li>
      </ol>
      <p class="sub sfy-credit">Moteur de lecture : librespot, celui de Spotifast (open source, licence MIT).</p>
    </div>`;
    if (!isConnected()) renderConnect(main.querySelector<HTMLElement>(".sfy-connect")!, ctx, false);
    main.querySelector<HTMLElement>("[data-engine-onb]")?.addEventListener("click", () => connectEngine());
  }

  // ---------- Démarrage ----------

  el.querySelectorAll<HTMLElement>("[data-go]").forEach((b) => (b.onclick = () => go(b.dataset.go === "search" ? { kind: "search", q: "" } : { kind: "home" })));

  const boot = async () => {
    if (!isConnected()) {
      el.querySelector(".sfy")!.classList.add("onb");
      onboarding();
      drawBar();
      return;
    }
    el.querySelector(".sfy")!.classList.remove("onb");
    await loadLibrary();
    go(view, false);
    drawPanel();
    pollWeb();
  };
  const offEngine = onEngine((s) => {
    const was = engine;
    engine = s;
    if (!was && s.saved_login && !s.connected && !s.connecting && s.supported) engineConnect().catch(() => {});
    if (!isConnected()) onboarding();
    else {
      const badge = main.querySelector(".sfy-top");
      if (badge) {
        badge.querySelector(".sfy-badge")?.remove();
        badge.insertAdjacentHTML("beforeend", engineBadge());
        bindTop();
      }
    }
    if (was?.track?.uri !== s.track?.uri && panel) drawPanel();
    drawBar();
  });
  const offWeb = onSpotifyChanged(boot);
  boot();

  // La barre avance toute seule ; l'API Web est relue de temps en temps.
  let ticks = 0;
  const timer = window.setInterval(() => {
    if (!alive || document.visibilityState !== "visible") return;
    if (now()?.playing) {
      if (!seeking) {
        const n = now()!;
        const seek = bar.querySelector<HTMLInputElement>("[data-seek]");
        const t = bar.querySelector(".sfy-seek span");
        if (seek && n.dur) ((seek.value = String(Math.round((n.pos / n.dur) * 1000))), seek.style.setProperty("--p", `${(n.pos / n.dur) * 100}%`));
        if (t) t.textContent = time(n.pos);
      }
      if (panel === "lyrics") renderLyrics();
    }
    if (++ticks % 5 === 0) pollWeb();
  }, 1000);
  const keys = (e: KeyboardEvent) => {
    if (!el.isConnected || (e.target as HTMLElement).closest("input, textarea")) return;
    if (e.code === "Space") (e.preventDefault(), control("toggle"));
    if (e.altKey && e.key === "ArrowLeft") back();
  };
  document.addEventListener("keydown", keys);

  return () => {
    alive = false;
    clearInterval(timer);
    offEngine();
    offWeb();
    document.removeEventListener("keydown", keys);
    el.classList.remove("sfy-host");
  };
}

const module: EssentialsModule = {
  id: "spotify-app",
  name: "Spotify",
  description: "Spotify dans l'app, façon Spotifast : bibliothèque, recherche, playlists, paroles, file d'attente, et la musique jouée par EssentialsApp (Premium).",
  icon: "🎧",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["spotify"],
  category: "médias",
  permissions: ["oauth", "apps.launch", "media"],
  full,
};

export default module;
