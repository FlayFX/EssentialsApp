/**
 * Visionnage : données du catalogue.
 *
 * - Sans clé : classements publics d'Apple (flux RSS iTunes, JSON).
 * - Avec une clé TMDB (gratuite) : tendances de la semaine et films à
 *   l'affiche, avec de grandes images.
 * - Avec une clé YouTube Data API (gratuite) : vidéos tendance du pays.
 *
 * Tout passe par la commande native `visionnage_fetch` (liste d'hôtes
 * autorisés côté Rust) et est gardé en cache dans le navigateur.
 */

import type { ModuleContext } from "../../core/types";

export interface Title {
  id: string;
  title: string;
  poster: string;
  /** Affiche en grand (héros, fiche). */
  posterLarge: string;
  /** Image paysage (TMDB uniquement). */
  backdrop?: string;
  synopsis: string;
  /** Date ISO (AAAA-MM-JJ…). */
  release?: string;
  year?: number;
  genre?: string;
  director?: string;
  /** Page du titre (Apple TV / TMDB). */
  link?: string;
  /** Bande-annonce directe (vidéo iTunes). */
  preview?: string;
  rating?: number;
  source: "itunes" | "tmdb";
  tmdbId?: number;
}

export interface Video {
  id: string;
  title: string;
  channel: string;
  thumb: string;
  views?: number;
  published?: string;
  duration?: string;
}

export interface Keys {
  tmdb: string;
  youtube: string;
  country: string;
}

export const getKeys = (ctx: ModuleContext): Keys => ({
  tmdb: ctx.storage.get<string>("tmdbKey", "").trim(),
  youtube: ctx.storage.get<string>("youtubeKey", "").trim(),
  country: ctx.storage.get<string>("country", "").trim().toUpperCase(),
});

// ---------- Pays ----------

const LANG_COUNTRY: Record<string, string> = { fr: "FR", en: "US", de: "DE", es: "ES", it: "IT", pt: "PT", nl: "NL", ja: "JP", ko: "KR", pl: "PL" };

/** Pays déduit de la langue du système (fr-FR → FR), FR par défaut. */
export function detectCountry(): string {
  const l = (navigator.language || "fr-FR").replace("_", "-");
  const m = l.match(/-([A-Za-z]{2})\b/);
  if (m) return m[1].toUpperCase();
  return LANG_COUNTRY[l.slice(0, 2).toLowerCase()] ?? "FR";
}

export const country = (ctx: ModuleContext) => {
  const c = getKeys(ctx).country;
  return /^[A-Z]{2}$/.test(c) ? c : detectCountry();
};

const PREP: Record<string, string> = {
  US: "aux États-Unis", NL: "aux Pays-Bas", CA: "au Canada", JP: "au Japon", GB: "au Royaume-Uni", BR: "au Brésil", MA: "au Maroc",
  PT: "au Portugal", LU: "au Luxembourg", MX: "au Mexique", SN: "au Sénégal", DK: "au Danemark", CM: "au Cameroun", BE: "en Belgique",
};

/** « en France », « au Canada », « aux États-Unis »… */
export function inCountry(cc: string): string {
  if (PREP[cc]) return PREP[cc];
  try {
    const name = new Intl.DisplayNames(["fr"], { type: "region" }).of(cc);
    if (name) return `en ${name}`;
  } catch {
    /* Intl indisponible */
  }
  return `en ${cc}`;
}

// ---------- Cache (localStorage) ----------

const CK = "essentials.cache.visionnage.";
export const HOURS = 3600_000;

interface Cached<T> { at: number; data: T }

function readCache<T>(name: string): Cached<T> | null {
  try {
    const raw = localStorage.getItem(CK + name);
    return raw ? (JSON.parse(raw) as Cached<T>) : null;
  } catch {
    return null;
  }
}

function writeCache(name: string, data: unknown) {
  try {
    localStorage.setItem(CK + name, JSON.stringify({ at: Date.now(), data }));
  } catch {
    /* stockage plein ou bloqué : tant pis pour le cache */
  }
}

export function peekCache<T>(name: string): T | null {
  return readCache<T>(name)?.data ?? null;
}

export function clearCache() {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(CK)).forEach((k) => localStorage.removeItem(k));
  } catch {
    /* rien */
  }
}

/** Donnée en cache si elle est récente, sinon rechargée (et l'ancienne si le réseau échoue). */
export async function cached<T>(name: string, ttl: number, load: () => Promise<T>, force = false): Promise<T> {
  const c = readCache<T>(name);
  if (c && !force && Date.now() - c.at < ttl) return c.data;
  try {
    const data = await load();
    writeCache(name, data);
    return data;
  } catch (e) {
    if (c) return c.data;
    throw e;
  }
}

async function getJson<T = unknown>(ctx: ModuleContext, url: string): Promise<T> {
  const text = await ctx.invoke<string>("visionnage_fetch", { url });
  return JSON.parse(text) as T;
}

// ---------- iTunes ----------

/* eslint-disable @typescript-eslint/no-explicit-any */
const lbl = (x: any): string => (x && typeof x.label === "string" ? x.label : "");

/** Agrandit une illustration Apple (…/170x170bb.png → …/600x900bb.jpg). */
export function upscale(url: string, w: number, h: number): string {
  return url.replace(/\/\d+x\d+[a-z]*(-\d+)?\.(png|jpe?g|webp)$/i, `/${w}x${h}bb.jpg`);
}

export function parseItunes(json: any): Title[] {
  let entries = json?.feed?.entry;
  if (!entries) return [];
  if (!Array.isArray(entries)) entries = [entries];
  return (entries as any[])
    .map((en): Title => {
      const imgs: any[] = Array.isArray(en?.["im:image"]) ? en["im:image"] : [];
      const raw = lbl(imgs[imgs.length - 1]);
      const links: any[] = Array.isArray(en?.link) ? en.link : en?.link ? [en.link] : [];
      const alt = links.find((l) => l?.attributes?.rel === "alternate")?.attributes?.href as string | undefined;
      const prev = links.find((l) => l?.attributes?.["im:assetType"] === "preview" || /^video\//.test(l?.attributes?.type ?? ""))
        ?.attributes?.href as string | undefined;
      const release = lbl(en?.["im:releaseDate"]);
      const year = release ? Number(release.slice(0, 4)) || undefined : undefined;
      const cat = en?.category?.attributes ?? {};
      const name = lbl(en?.["im:name"]);
      return {
        id: `it-${en?.id?.attributes?.["im:id"] ?? name}`,
        title: name,
        poster: upscale(raw, 600, 900),
        posterLarge: upscale(raw, 1000, 1500),
        synopsis: lbl(en?.summary),
        release: release || undefined,
        year,
        genre: cat.label || cat.term || undefined,
        director: lbl(en?.["im:artist"]) || undefined,
        link: alt || lbl(en?.id) || undefined,
        preview: prev,
        source: "itunes",
      };
    })
    .filter((t) => t.title && t.poster);
}

export interface GenreRow { id: string; title: string }

/** Genres des classements iTunes (identifiants Apple). */
export const GENRES: GenreRow[] = [
  { id: "4401", title: "Action et aventure" },
  { id: "4404", title: "Comédies" },
  { id: "4413", title: "Science-fiction et fantastique" },
  { id: "4416", title: "Thrillers à couper le souffle" },
  { id: "4406", title: "Drames captivants" },
  { id: "4410", title: "À voir en famille" },
  { id: "4408", title: "Films d'horreur" },
];

const itunesUrl = (cc: string, limit: number, genre?: string) =>
  `https://itunes.apple.com/${cc.toLowerCase()}/rss/topmovies/limit=${limit}${genre ? `/genre=${genre}` : ""}/json`;

export async function itunesTop(ctx: ModuleContext, force = false): Promise<Title[]> {
  const cc = country(ctx);
  return cached(`top.${cc}`, 12 * HOURS, async () => parseItunes(await getJson(ctx, itunesUrl(cc, 50))), force);
}

export async function itunesGenre(ctx: ModuleContext, genre: string, force = false): Promise<Title[]> {
  const cc = country(ctx);
  return cached(`genre.${cc}.${genre}`, 12 * HOURS, async () => parseItunes(await getJson(ctx, itunesUrl(cc, 25, genre))), force);
}

/** Sorties les plus récentes parmi plusieurs listes (sans doublons). */
export function latest(lists: Title[][], max = 30): Title[] {
  const seen = new Set<string>();
  const all: Title[] = [];
  lists.flat().forEach((t) => {
    if (!seen.has(t.id) && t.release) {
      seen.add(t.id);
      all.push(t);
    }
  });
  return all.sort((a, b) => (b.release ?? "").localeCompare(a.release ?? "")).slice(0, max);
}

// ---------- TMDB (facultatif) ----------

const TMDB_GENRES: Record<number, string> = {
  28: "Action", 12: "Aventure", 16: "Animation", 35: "Comédie", 80: "Crime", 99: "Documentaire", 18: "Drame", 10751: "Familial",
  14: "Fantastique", 36: "Histoire", 27: "Horreur", 10402: "Musique", 9648: "Mystère", 10749: "Romance", 878: "Science-fiction",
  10770: "Téléfilm", 53: "Thriller", 10752: "Guerre", 37: "Western",
};

const tmdbUrl = (path: string, key: string, cc: string, extra = "") =>
  `https://api.themoviedb.org/3/${path}?api_key=${encodeURIComponent(key)}&language=fr-FR&region=${cc}${extra}`;

function parseTmdb(json: any): Title[] {
  const res: any[] = Array.isArray(json?.results) ? json.results : [];
  return res
    .filter((m) => m?.poster_path && (m.title || m.name))
    .map((m): Title => ({
      id: `tm-${m.id}`,
      tmdbId: Number(m.id),
      title: String(m.title ?? m.name),
      poster: `https://image.tmdb.org/t/p/w500${m.poster_path}`,
      posterLarge: `https://image.tmdb.org/t/p/w780${m.poster_path}`,
      backdrop: m.backdrop_path ? `https://image.tmdb.org/t/p/w1280${m.backdrop_path}` : undefined,
      synopsis: String(m.overview ?? ""),
      release: m.release_date || undefined,
      year: m.release_date ? Number(String(m.release_date).slice(0, 4)) || undefined : undefined,
      genre: (Array.isArray(m.genre_ids) ? m.genre_ids : []).map((g: number) => TMDB_GENRES[g]).filter(Boolean).slice(0, 2).join(", ") || undefined,
      rating: typeof m.vote_average === "number" ? m.vote_average : undefined,
      link: `https://www.themoviedb.org/movie/${m.id}`,
      source: "tmdb",
    }));
}

export async function tmdbTrending(ctx: ModuleContext, force = false): Promise<Title[]> {
  const { tmdb } = getKeys(ctx);
  const cc = country(ctx);
  return cached(`tmdb.trending.${cc}`, 12 * HOURS, async () => parseTmdb(await getJson(ctx, tmdbUrl("trending/movie/week", tmdb, cc))), force);
}

export async function tmdbNowPlaying(ctx: ModuleContext, force = false): Promise<Title[]> {
  const { tmdb } = getKeys(ctx);
  const cc = country(ctx);
  return cached(`tmdb.now.${cc}`, 12 * HOURS, async () => parseTmdb(await getJson(ctx, tmdbUrl("movie/now_playing", tmdb, cc))), force);
}

/** Clé YouTube de la bande-annonce TMDB d'un film (français si possible). */
export async function tmdbTrailer(ctx: ModuleContext, id: number): Promise<string | null> {
  const { tmdb } = getKeys(ctx);
  if (!tmdb) return null;
  const pick = (json: any) => {
    const v: any[] = Array.isArray(json?.results) ? json.results : [];
    return (v.find((x) => x.site === "YouTube" && x.type === "Trailer") ?? v.find((x) => x.site === "YouTube"))?.key ?? null;
  };
  try {
    const fr = pick(await getJson(ctx, tmdbUrl(`movie/${id}/videos`, tmdb, country(ctx))));
    if (fr) return fr;
    return pick(await getJson(ctx, `https://api.themoviedb.org/3/movie/${id}/videos?api_key=${encodeURIComponent(tmdb)}`));
  } catch {
    return null;
  }
}

/** Vérifie une clé TMDB. */
export async function testTmdb(ctx: ModuleContext, key: string): Promise<void> {
  await getJson(ctx, tmdbUrl("configuration", key, "FR"));
}

// ---------- YouTube Data API (facultatif) ----------

function isoDuration(iso: string): string {
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return "";
  const h = Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0);
  const min = Number(m[3] ?? 0);
  const s = Number(m[4] ?? 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(min)}:${pad(s)}` : `${min}:${pad(s)}`;
}

export function parseYoutube(json: any): Video[] {
  const items: any[] = Array.isArray(json?.items) ? json.items : [];
  return items
    .filter((v) => v?.id && v?.snippet)
    .map((v): Video => {
      const th = v.snippet.thumbnails ?? {};
      return {
        id: String(v.id),
        title: String(v.snippet.title ?? ""),
        channel: String(v.snippet.channelTitle ?? ""),
        thumb: (th.maxres ?? th.standard ?? th.high ?? th.medium ?? th.default ?? {}).url ?? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
        views: v.statistics?.viewCount ? Number(v.statistics.viewCount) : undefined,
        published: v.snippet.publishedAt,
        duration: v.contentDetails?.duration ? isoDuration(v.contentDetails.duration) : undefined,
      };
    });
}

const ytUrl = (key: string, cc: string) =>
  `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&chart=mostPopular&regionCode=${cc}&maxResults=30&hl=fr&key=${encodeURIComponent(key)}`;

export async function youtubeTrending(ctx: ModuleContext, force = false): Promise<Video[]> {
  const { youtube } = getKeys(ctx);
  const cc = country(ctx);
  return cached(`yt.${cc}`, 3 * HOURS, async () => parseYoutube(await getJson(ctx, ytUrl(youtube, cc))), force);
}

export async function testYoutube(ctx: ModuleContext, key: string): Promise<void> {
  await getJson(ctx, ytUrl(key, "FR").replace("maxResults=30", "maxResults=1"));
}

// ---------- Mise en forme ----------

export function fmtViews(n?: number): string {
  if (n === undefined) return "";
  if (n >= 1e9) return `${(n / 1e9).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Md de vues`;
  if (n >= 1e6) return `${(n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M de vues`;
  if (n >= 1e3) return `${Math.round(n / 1e3).toLocaleString("fr-FR")} k vues`;
  return `${n} vues`;
}

export function ago(iso?: string): string {
  if (!iso) return "";
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!isFinite(d) || d < 0) return "";
  if (d < 3600) return `il y a ${Math.max(1, Math.round(d / 60))} min`;
  if (d < 86400) return `il y a ${Math.round(d / 3600)} h`;
  if (d < 86400 * 30) return `il y a ${Math.round(d / 86400)} j`;
  return `il y a ${Math.round(d / 86400 / 30)} mois`;
}

/** Sorti il y a moins de 60 jours. */
export function isNew(t: Title): boolean {
  if (!t.release) return false;
  const d = (Date.now() - new Date(t.release).getTime()) / 86400_000;
  return d >= -1 && d < 60;
}

export function isUpcoming(t: Title): boolean {
  return !!t.release && new Date(t.release).getTime() > Date.now() + 86400_000;
}

export function fmtDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

/** Texte de recherche (minuscules, sans accents). */
export const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
