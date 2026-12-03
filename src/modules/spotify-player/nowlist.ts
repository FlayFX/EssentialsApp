import type { ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { icon } from "../../core/icons";
import { api, isConnected, onSpotifyChanged, playOn, renderConnect } from "../../shared/spotify";

/**
 * « Playlist en cours » : les titres de la playlist (ou de l'album) que
 * Spotify est en train de lire, le titre actuel en surbrillance, un clic
 * pour sauter à un titre. Sans playlist (radio, titre seul, playlist
 * automatique que Spotify ne partage pas), on montre la file d'attente.
 */

interface Img { url: string }
interface Track { uri: string; name: string; duration_ms: number; added_at?: string; artists?: { name: string }[]; album?: { name: string; images?: Img[] } }
interface Ctx { type: string; uri: string }
interface Player { context: Ctx | null; item: Track | null; is_playing: boolean }
interface Head { kind: "playlist" | "album" | "queue"; uri: string; name: string; sub: string; image: string; note?: string }

const MAX = 1000;
const time = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
const totalTime = (ms: number) => {
  const m = Math.round(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`;
};
const idOf = (uri: string) => uri.split(":").pop() ?? "";
const small = (imgs?: Img[]) => imgs?.[imgs.length - 1]?.url ?? imgs?.[0]?.url ?? "";

/** Titres d'une playlist, page par page (nouvelle route « items », sinon l'ancienne « tracks »). */
async function playlistTracks(id: string): Promise<Track[]> {
  const out: Track[] = [];
  const page = async (route: string, offset: number) =>
    api<{ items: { track?: Track | null; item?: Track | null; added_at?: string }[]; next: string | null }>(`/playlists/${id}/${route}?limit=50&offset=${offset}`);
  let route = "items";
  let first = await page(route, 0).catch(() => null);
  if (!first) {
    route = "tracks";
    first = await page(route, 0);
  }
  let res = first;
  for (let offset = 0; res && out.length < MAX; ) {
    for (const it of res.items) {
      const t = it.item ?? it.track;
      if (t?.uri) out.push({ ...t, added_at: it.added_at });
    }
    if (!res.next) break;
    offset += 50;
    res = await page(route, offset);
  }
  return out;
}

async function albumTracks(id: string): Promise<{ head: Head; tracks: Track[] }> {
  const a = await api<{ name: string; uri: string; images: Img[]; artists: { name: string }[]; tracks: { items: Track[]; next: string | null } }>(`/albums/${id}`);
  if (!a) throw new Error("Album introuvable.");
  return {
    head: { kind: "album", uri: a.uri, name: a.name, sub: a.artists.map((x) => x.name).join(", "), image: a.images?.[0]?.url ?? "" },
    tracks: a.tracks.items.map((t) => ({ ...t, album: { name: a.name, images: a.images } })),
  };
}

async function queue(note?: string): Promise<{ head: Head; tracks: Track[] }> {
  const q = await api<{ currently_playing: Track | null; queue: Track[] }>("/me/player/queue");
  const tracks = [q?.currently_playing, ...(q?.queue ?? [])].filter((t): t is Track => !!t?.uri);
  return { head: { kind: "queue", uri: "", name: "File d'attente", sub: "Ce que Spotify va jouer ensuite", image: "", note }, tracks };
}

type Sort = "playlist" | "added" | "title" | "artist";
const SORTS: [Sort, string][] = [["playlist", "Ordre de la playlist"], ["added", "Ajoutés récemment"], ["title", "Titre (A → Z)"], ["artist", "Artiste (A → Z)"]];
/** « aujourd'hui », « il y a 3 j », « 12 nov. », « mars 2023 ». */
function addedLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days < 1) return "aujourd'hui";
  if (days < 7) return `il y a ${days} j`;
  if (days < 300) return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  return d.toLocaleDateString("fr-FR", { month: "short", year: "numeric" });
}
const artistOf = (t: Track) => (t.artists ?? []).map((a) => a.name).join(", ");

export function nowList(el: HTMLElement, ctx: ModuleContext, compact = false): () => void {
  let sort = ctx.storage.get<Sort>("listSort", "playlist");
  let head: Head | null = null;
  let tracks: Track[] = [];
  let current = "";
  let contextUri: string | null = null;
  let q = "";
  let state: "loading" | "ready" | "idle" | "error" = "loading";
  let error = "";
  let scrolled = false;
  let busy = false;

  const draw = () => {
    if (!isConnected() && compact) {
      el.innerHTML = `<div class="nl-empty"><p class="sub">Connecte Spotify pour voir ta playlist en cours ici.</p><button class="btn small" data-connect>Connecter Spotify</button></div>`;
      el.querySelector<HTMLElement>("[data-connect]")!.onclick = () => ctx.openModule("spotify-player");
      return;
    }
    if (!isConnected()) {
      el.innerHTML = `<div class="nl-connect"></div>`;
      renderConnect(el.querySelector<HTMLElement>(".nl-connect")!, ctx, false);
      el.querySelector(".spotify-connect h2")?.replaceChildren("Connecte Spotify pour voir ta playlist en cours");
      return;
    }
    if (state === "loading" && !head) {
      el.innerHTML = `<div class="nl-head"><div class="nl-art sk"></div><div class="grow"><div class="sk sk-line" style="width:40%"></div><div class="sk sk-line" style="width:25%"></div></div></div>
        <div class="nl-list">${Array.from({ length: 6 }, () => `<div class="nl-row"><div class="sk sk-line" style="width:70%"></div></div>`).join("")}</div>`;
      return;
    }
    if (state === "idle" || state === "error") {
      el.innerHTML = `<div class="nl-empty">${icon("spotify", 30)}
        ${compact ? "" : `<h3>${state === "idle" ? "Rien en lecture" : "Liste indisponible"}</h3>`}
        <p class="sub">${state === "idle" ? "Lance une playlist dans Spotify : ses titres s'afficheront ici." : esc(error)}</p>
        <button class="btn small" data-retry>Réessayer</button></div>`;
      el.querySelector<HTMLElement>("[data-retry]")!.onclick = () => ((contextUri = null), load());
      return;
    }
    const h = head!;
    const needle = q.toLowerCase();
    const sorted = tracks.map((t, i) => ({ t, i }));
    const canSort = h.kind === "playlist" || (h.kind === "album" && sort !== "added");
    const how = canSort ? sort : "playlist";
    if (how === "added") sorted.sort((a, b) => (b.t.added_at ?? "").localeCompare(a.t.added_at ?? "") || a.i - b.i);
    if (how === "title") sorted.sort((a, b) => a.t.name.localeCompare(b.t.name, "fr"));
    if (how === "artist") sorted.sort((a, b) => artistOf(a.t).localeCompare(artistOf(b.t), "fr") || a.t.name.localeCompare(b.t.name, "fr"));
    const rows = sorted
      .filter(({ t }) => !needle || [t.name, t.album?.name, ...(t.artists ?? []).map((a) => a.name)].some((x) => x?.toLowerCase().includes(needle)));
    const total = tracks.reduce((s, t) => s + (t.duration_ms || 0), 0);
    const idx = tracks.findIndex((t) => t.uri === current);
    el.innerHTML = `<div class="nl-head">
        ${h.image ? `<img class="nl-art" src="${esc(h.image)}" alt="" />` : `<div class="nl-art nl-noart">${icon(h.kind === "queue" ? "list" : "spotify", 26)}</div>`}
        <div class="grow nl-meta">
          <span class="nl-kind">${h.kind === "playlist" ? "Playlist en cours" : h.kind === "album" ? "Album en cours" : "À suivre"}</span>
          <h2 class="ellipsis">${esc(h.name)}</h2>
          <span class="sub ellipsis">${esc([h.sub, `${tracks.length}${tracks.length >= MAX ? "+" : ""} titre${tracks.length > 1 ? "s" : ""}`, total ? totalTime(total) : "", idx >= 0 && h.kind !== "queue" ? `titre ${idx + 1}` : ""].filter(Boolean).join(" · "))}</span>
        </div>
        ${h.kind !== "queue" && tracks.length > 1 ? `<label class="nl-sort" title="Trier la liste"><span class="sr-only">Trier la liste</span>
          <select data-sort>${SORTS.filter(([v]) => h.kind === "playlist" || v !== "added").map(([v, l]) => `<option value="${v}" ${how === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}
        ${idx >= 0 ? `<button class="chip small" data-goto title="Revenir au titre en cours">${icon("play", 12)} En cours</button>` : ""}
      </div>
      ${h.note ? `<p class="nl-note sub">${esc(h.note)}</p>` : ""}
      ${tracks.length > 12 && !compact ? `<label class="nl-search">${icon("search", 14)}<span class="sr-only">Chercher dans la liste</span><input type="search" placeholder="Chercher dans la liste…" value="${esc(q)}" /></label>` : ""}
      <div class="nl-list" role="list">${rows.length
        ? rows.map(({ t, i }) => `<button class="nl-row ${t.uri === current ? "on" : ""}" role="listitem" data-i="${i}" title="Lire « ${esc(t.name)} »" ${t.uri === current ? 'aria-current="true"' : ""}>
            <span class="nl-num">${t.uri === current ? `<span class="nl-eq" aria-label="En cours"><i></i><i></i><i></i></span>` : i + 1}</span>
            ${small(t.album?.images) ? `<img src="${esc(small(t.album?.images))}" alt="" loading="lazy" />` : `<span class="nl-thumb"></span>`}
            <span class="nl-txt"><b class="ellipsis">${esc(t.name)}</b><span class="sub ellipsis">${esc((t.artists ?? []).map((a) => a.name).join(", "))}</span></span>
            <span class="nl-dur sub" ${how === "added" && t.added_at ? `title="Ajouté le ${esc(new Date(t.added_at).toLocaleDateString("fr-FR", { dateStyle: "long" }))}"` : ""}>${how === "added" && t.added_at ? esc(addedLabel(t.added_at)) : t.duration_ms ? time(t.duration_ms) : ""}</span>
          </button>`).join("")
        : `<p class="sub nl-none">Aucun titre ne correspond.</p>`}</div>`;
    const input = el.querySelector<HTMLInputElement>(".nl-search input");
    if (input) {
      input.oninput = () => {
        q = input.value;
        const pos = input.selectionStart;
        draw();
        const again = el.querySelector<HTMLInputElement>(".nl-search input");
        again?.focus();
        if (pos != null) again?.setSelectionRange(pos, pos);
      };
    }
    el.querySelectorAll<HTMLElement>(".nl-row[data-i]").forEach((b) => (b.onclick = () => jump(tracks[Number(b.dataset.i)])));
    el.querySelector<HTMLSelectElement>("[data-sort]")?.addEventListener("change", (e) => {
      sort = (e.target as HTMLSelectElement).value as Sort;
      ctx.storage.set("listSort", sort);
      el.querySelector<HTMLElement>(".nl-list")?.scrollTo({ top: 0 });
      draw();
      el.querySelector<HTMLElement>(".nl-list")?.scrollTo({ top: 0 });
    });
    el.querySelector<HTMLElement>("[data-goto]")?.addEventListener("click", () => scrollToCurrent(true));
    if (!scrolled && idx >= 0) {
      scrolled = true;
      requestAnimationFrame(() => scrollToCurrent(false));
    }
  };

  const scrollToCurrent = (smooth: boolean) =>
    el.querySelector<HTMLElement>(".nl-row.on")?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });

  const jump = async (t: Track) => {
    if (!t) return;
    const body = head?.kind !== "queue" && head?.uri ? { context_uri: head.uri, offset: { uri: t.uri } } : { uris: [t.uri] };
    current = t.uri;
    draw();
    await playOn(ctx, body);
    setTimeout(load, 900);
  };

  async function load() {
    if (!isConnected() || busy) return draw();
    busy = true;
    try {
      const p = await api<Player>("/me/player?additional_types=track");
      if (!p?.item) {
        state = "idle";
        head = null;
        contextUri = null;
        return;
      }
      current = p.item.uri;
      const ctxUri = p.context?.uri ?? "";
      if (ctxUri === contextUri && head) {
        // Même playlist : on ne recharge pas tout, on suit juste le titre.
        if (head.kind === "queue") ({ head, tracks } = await queue(head.note));
        state = "ready";
        return;
      }
      contextUri = ctxUri;
      scrolled = false;
      q = "";
      if (p.context?.type === "playlist") {
        const id = idOf(ctxUri);
        const meta = await api<{ name: string; uri: string; images: Img[] | null; owner: { display_name: string } }>(`/playlists/${id}?fields=name,uri,images,owner(display_name)`).catch(() => null);
        const list = await playlistTracks(id).catch(() => null);
        if (list?.length) {
          head = { kind: "playlist", uri: ctxUri, name: meta?.name ?? "Playlist", sub: meta?.owner?.display_name ? `par ${meta.owner.display_name}` : "", image: meta?.images?.[0]?.url ?? "" };
          tracks = list;
        } else {
          ({ head, tracks } = await queue(`Spotify ne partage pas le contenu de « ${meta?.name ?? "cette playlist"} » avec les apps (c'est le cas des Daily Mix et des playlists faites pour toi). Voici ce qui va suivre.`));
        }
      } else if (p.context?.type === "album") {
        ({ head, tracks } = await albumTracks(idOf(ctxUri)));
      } else {
        ({ head, tracks } = await queue());
      }
      state = "ready";
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      state = head ? "ready" : "error";
    } finally {
      busy = false;
      if (el.isConnected) draw();
    }
  }

  draw();
  load();
  /** Appelé par le lecteur quand le titre change. */
  const onTrack = () => load();
  window.addEventListener("spotify-track", onTrack);
  window.addEventListener("spotify-played", onTrack);
  const un = onSpotifyChanged(() => ((head = null), (contextUri = null), (state = "loading"), load()));
  const timer = window.setInterval(() => el.isConnected && document.visibilityState === "visible" && load(), 20000);
  return () => {
    window.removeEventListener("spotify-track", onTrack);
    window.removeEventListener("spotify-played", onTrack);
    un();
    clearInterval(timer);
  };
}
