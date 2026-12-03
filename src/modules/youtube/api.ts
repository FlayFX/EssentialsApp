/**
 * YouTube : données et raccourcis.
 *
 * - Tes recommandations, abonnements, historique… ne sont lisibles que par
 *   le site YouTube lui-même : on les ouvre dans la page intégrée, où tu
 *   restes connecté.
 * - Tendances du pays : YouTube Data API v3, avec une clé gratuite que tu
 *   ajoutes (aucune donnée sans clé, rien d'inventé).
 * - « Reprendre » : les vidéos ouvertes dans l'app, gardées sur ce PC.
 *
 * Les requêtes passent par la commande native `visionnage_fetch` (liste
 * d'hôtes autorisés côté Rust, dont www.googleapis.com).
 */

import type { ModuleContext } from "../../core/types";

export interface Video {
  id: string;
  title: string;
  channel: string;
  thumb: string;
  views?: number;
  published?: string;
  duration?: string;
}

/** Vidéo ouverte dans l'app (historique local). */
export interface Recent {
  id: string;
  title: string;
  channel?: string;
  thumb?: string;
  at: number;
}

export interface Shortcut {
  id: string;
  title: string;
  sub: string;
  url: string;
  /** Tracé d'icône au trait (24 × 24). */
  icon: string;
}

export const HOME = "https://www.youtube.com/";

export const SHORTCUTS: Shortcut[] = [
  { id: "home", title: "Tes recommandations", sub: "Ton accueil YouTube, connecté à ton compte", url: HOME, icon: "M3 11l9-8 9 8M5 10v10h14V10" },
  { id: "subs", title: "Abonnements", sub: "Les nouvelles vidéos de tes chaînes", url: "https://www.youtube.com/feed/subscriptions", icon: "M4 5h16v11H4zM8 20h8M10 8.5l4.5 2.5-4.5 2.5z" },
  { id: "history", title: "Historique", sub: "Reprends une vidéo commencée", url: "https://www.youtube.com/feed/history", icon: "M12 7v5l3 2M3.5 12a8.5 8.5 0 1 0 2.5-6M3 4v4h4" },
  { id: "later", title: "À regarder plus tard", sub: "Ta liste perso", url: "https://www.youtube.com/playlist?list=WL", icon: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5h4" },
  { id: "liked", title: "Vidéos aimées", sub: "Tout ce que tu as aimé", url: "https://www.youtube.com/playlist?list=LL", icon: "M7 10v10H4V10zM7 10l4-7c1.5 0 2.5 1 2.5 2.5V9H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7" },
  { id: "playlists", title: "Tes playlists", sub: "Celles que tu as créées ou gardées", url: "https://www.youtube.com/feed/playlists", icon: "M4 6h12M4 11h12M4 16h7M16 14v7l5-3.5z" },
  { id: "shorts", title: "Shorts", sub: "Vidéos courtes à la verticale", url: "https://www.youtube.com/shorts", icon: "M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM10.5 9.5v5l4-2.5z" },
  { id: "live", title: "En direct", sub: "Les lives du moment", url: "https://www.youtube.com/channel/UC4R8DWoMoI7CAwX8_LjQHig", icon: "M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" },
  { id: "music", title: "Musique", sub: "Clips, lives et nouveautés", url: "https://www.youtube.com/channel/UC-9-kyTW8ZkZNDHQJ6FgpwQ", icon: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0a3 3 0 1 1 6 0M20 16a3 3 0 1 1-6 0a3 3 0 1 1 6 0" },
];

export interface Category { id: string; label: string }

/** Catégories de la liste « tendances » (identifiants YouTube). */
export const CATEGORIES: Category[] = [
  { id: "", label: "Tout" },
  { id: "10", label: "Musique" },
  { id: "20", label: "Jeux vidéo" },
  { id: "24", label: "Divertissement" },
  { id: "17", label: "Sport" },
  { id: "28", label: "Science et tech" },
];

export const searchUrl = (q: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q.trim())}`;
export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
export const thumbOf = (id: string) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;

/** Identifiant de la vidéo d'une adresse YouTube (watch, youtu.be, shorts), sinon null. */
export function videoIdOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www|m|music)\./, "");
    if (host === "youtu.be") return u.pathname.slice(1).split("/")[0] || null;
    if (host !== "youtube.com") return null;
    if (u.pathname === "/watch") return u.searchParams.get("v");
    const m = u.pathname.match(/^\/(shorts|live|embed)\/([\w-]{6,})/);
    return m ? m[2] : null;
  } catch {
    return null;
  }
}

export const isYoutube = (url: string) => {
  try {
    return /(^|\.)(youtube\.com|youtu\.be)$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

/** Ce que tu tapes dans la barre d'adresse : une adresse, sinon une recherche YouTube. */
export function addressToUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s)) return `https://${s}`;
  return searchUrl(s);
}

// ---------- Réglages ----------

export const apiKey = (ctx: ModuleContext) => ctx.storage.get<string>("apiKey", "").trim();
export const opensInBrowser = (ctx: ModuleContext) => ctx.storage.get<boolean>("browser", false);

const LANG_COUNTRY: Record<string, string> = { fr: "FR", en: "US", de: "DE", es: "ES", it: "IT", pt: "PT", nl: "NL", ja: "JP", ko: "KR", pl: "PL" };

/** Pays choisi dans les réglages, sinon celui de la langue du système (fr-FR → FR). */
export function country(ctx: ModuleContext): string {
  const c = ctx.storage.get<string>("country", "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(c)) return c;
  const l = (navigator.language || "fr-FR").replace("_", "-");
  const m = l.match(/-([A-Za-z]{2})\b/);
  return m ? m[1].toUpperCase() : LANG_COUNTRY[l.slice(0, 2).toLowerCase()] ?? "FR";
}

const PREP: Record<string, string> = {
  US: "aux États-Unis", NL: "aux Pays-Bas", CA: "au Canada", JP: "au Japon", GB: "au Royaume-Uni", BR: "au Brésil", MA: "au Maroc",
  PT: "au Portugal", LU: "au Luxembourg", MX: "au Mexique", SN: "au Sénégal", DK: "au Danemark", CM: "au Cameroun", BE: "en Belgique",
};

export const countryName = (cc: string) => {
  try {
    return new Intl.DisplayNames(["fr"], { type: "region" }).of(cc) ?? cc;
  } catch {
    return cc;
  }
};

/** « en France », « au Canada », « aux États-Unis »… */
export const inCountry = (cc: string) => PREP[cc] ?? `en ${countryName(cc)}`;

// ---------- Historique local ----------

const MAX_RECENT = 24;

export const recents = (ctx: ModuleContext) => ctx.storage.get<Recent[]>("recent", []);

export function remember(ctx: ModuleContext, r: Omit<Recent, "at">) {
  const prev = recents(ctx).find((x) => x.id === r.id);
  const next: Recent = { ...prev, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v)), at: Date.now() } as Recent;
  ctx.storage.set("recent", [next, ...recents(ctx).filter((x) => x.id !== r.id)].slice(0, MAX_RECENT));
}

export function forget(ctx: ModuleContext, id?: string) {
  ctx.storage.set("recent", id ? recents(ctx).filter((x) => x.id !== id) : []);
}

export const searches = (ctx: ModuleContext) => ctx.storage.get<string[]>("searches", []);
export function rememberSearch(ctx: ModuleContext, q: string) {
  const s = q.trim();
  if (!s) return;
  ctx.storage.set("searches", [s, ...searches(ctx).filter((x) => x.toLowerCase() !== s.toLowerCase())].slice(0, 8));
}

// ---------- Tendances (YouTube Data API) ----------

const CK = "essentials.cache.youtube.";
const TTL = 3 * 3600_000;

interface Cached<T> { at: number; data: T }

function readCache<T>(name: string): Cached<T> | null {
  try {
    const raw = localStorage.getItem(CK + name);
    return raw ? (JSON.parse(raw) as Cached<T>) : null;
  } catch {
    return null;
  }
}

export const peekTrending = (ctx: ModuleContext, cat = "") => readCache<Video[]>(`trend.${country(ctx)}.${cat}`)?.data ?? null;

export function clearCache() {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(CK)).forEach((k) => localStorage.removeItem(k));
  } catch {
    /* rien */
  }
}

function isoDuration(iso: string): string {
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return "";
  const h = Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0);
  const min = Number(m[3] ?? 0);
  const s = Number(m[4] ?? 0);
  if (!h && !min && !s) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(min)}:${pad(s)}` : `${min}:${pad(s)}`;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseVideos(json: any): Video[] {
  const items: any[] = Array.isArray(json?.items) ? json.items : [];
  return items
    .filter((v) => v?.id && v?.snippet)
    .map((v): Video => {
      const th = v.snippet.thumbnails ?? {};
      return {
        id: String(v.id),
        title: String(v.snippet.title ?? ""),
        channel: String(v.snippet.channelTitle ?? ""),
        thumb: (th.medium ?? th.high ?? th.standard ?? th.default ?? {}).url ?? thumbOf(String(v.id)),
        views: v.statistics?.viewCount ? Number(v.statistics.viewCount) : undefined,
        published: v.snippet.publishedAt,
        duration: v.contentDetails?.duration ? isoDuration(v.contentDetails.duration) : undefined,
      };
    });
}

const trendingUrl = (key: string, cc: string, cat: string, max = 24) =>
  `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&chart=mostPopular&regionCode=${cc}` +
  `${cat ? `&videoCategoryId=${cat}` : ""}&maxResults=${max}&hl=fr&key=${encodeURIComponent(key)}`;

/** Message d'erreur lisible à partir de la réponse de l'API. */
function explain(e: unknown): string {
  const s = String(e);
  if (/keyInvalid|API key not valid|API_KEY_INVALID/i.test(s)) return "Ta clé YouTube est refusée. Vérifie-la dans les réglages.";
  if (/accessNotConfigured|has not been used|SERVICE_DISABLED/i.test(s)) return "YouTube Data API v3 n'est pas activée pour ta clé.";
  if (/quotaExceeded|dailyLimitExceeded/i.test(s)) return "Le quota du jour de ta clé est épuisé. Réessaie demain.";
  if (/notFound|404/i.test(s)) return "Pas de tendances pour cette catégorie dans ton pays.";
  if (/Réseau indisponible|timed out|dns|connect/i.test(s)) return "Pas de connexion à YouTube. Vérifie ton internet.";
  return s.replace(/^Error:\s*/, "").slice(0, 200);
}

export async function trending(ctx: ModuleContext, cat = "", force = false): Promise<Video[]> {
  const key = apiKey(ctx);
  const cc = country(ctx);
  const name = `trend.${cc}.${cat}`;
  const c = readCache<Video[]>(name);
  if (c && !force && Date.now() - c.at < TTL) return c.data;
  try {
    const text = await ctx.invoke<string>("visionnage_fetch", { url: trendingUrl(key, cc, cat) });
    const data = parseVideos(JSON.parse(text));
    try {
      localStorage.setItem(CK + name, JSON.stringify({ at: Date.now(), data }));
    } catch {
      /* stockage plein : tant pis pour le cache */
    }
    return data;
  } catch (e) {
    if (c) return c.data;
    throw new Error(explain(e));
  }
}

/** Vérifie une clé (une seule vidéo demandée). */
export async function testKey(ctx: ModuleContext, key: string): Promise<void> {
  try {
    await ctx.invoke<string>("visionnage_fetch", { url: trendingUrl(key, "FR", "", 1) });
  } catch (e) {
    throw new Error(explain(e));
  }
}

// ---------- Mise en forme ----------

export function fmtViews(n?: number): string {
  if (n === undefined || !isFinite(n)) return "";
  const f = (x: number) => x.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  if (n >= 1e9) return `${f(n / 1e9)} Md de vues`;
  if (n >= 1e6) return `${f(n / 1e6)} M de vues`;
  if (n >= 1e3) return `${Math.round(n / 1e3).toLocaleString("fr-FR")} k vues`;
  return `${n} vue${n > 1 ? "s" : ""}`;
}

export function ago(iso?: string | number): string {
  if (iso === undefined || iso === "") return "";
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!isFinite(d) || d < 0) return "";
  if (d < 60) return "à l'instant";
  if (d < 3600) return `il y a ${Math.round(d / 60)} min`;
  if (d < 86400) return `il y a ${Math.round(d / 3600)} h`;
  if (d < 86400 * 30) return `il y a ${Math.round(d / 86400)} j`;
  if (d < 86400 * 365) return `il y a ${Math.round(d / 86400 / 30)} mois`;
  return `il y a ${Math.round(d / 86400 / 365)} an${d >= 86400 * 365 * 1.5 ? "s" : ""}`;
}

/** Titre de l'onglet YouTube sans le suffixe ni le compteur de notifications. */
export const cleanTitle = (t: string | null | undefined) =>
  (t ?? "").replace(/^\(\d+\)\s*/, "").replace(/\s*-\s*YouTube\s*$/i, "").trim();
