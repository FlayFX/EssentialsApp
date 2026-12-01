/**
 * Outils communs à l'app Fichiers (Mes fichiers, Photos, Vidéos, Musique,
 * Recherche) : types de fichiers, masquage des fichiers techniques, filtres
 * (type, date, taille, tri), regroupement par jour / mois, favoris et
 * chargement paresseux des aperçus.
 */

import "./filelib.css";
import { load, save } from "../core/storage";

export type Kind = "photo" | "video" | "music" | "document" | "archive" | "other";

export const EXTS: Record<Exclude<Kind, "other">, string[]> = {
  photo: ["jpg", "jpeg", "png", "gif", "webp", "bmp", "heic", "heif", "avif", "tif", "tiff", "raw", "cr2", "cr3", "nef", "arw", "dng", "jfif"],
  video: ["mp4", "mkv", "mov", "avi", "webm", "m4v", "wmv", "flv", "mpg", "mpeg", "3gp", "mts", "m2ts", "ogv"],
  music: ["mp3", "flac", "wav", "ogg", "oga", "m4a", "aac", "wma", "opus", "aiff", "aif"],
  document: ["pdf", "doc", "docx", "odt", "rtf", "txt", "md", "xls", "xlsx", "ods", "csv", "ppt", "pptx", "odp", "epub", "pages", "numbers", "key"],
  archive: ["zip", "rar", "7z", "tar", "gz", "tgz", "xz", "bz2", "iso"],
};

/** Mêmes règles que medialib.rs (côté Rust). */
const JUNK_EXT = new Set([
  "html", "htm", "ini", "tmp", "temp", "log", "dll", "sys", "dat", "json", "xml", "css", "js", "mjs", "map", "db", "db-wal", "db-shm",
  "sqlite", "cache", "lock", "cfg", "pyc", "mui", "cat", "manifest", "etl", "dmp", "bak", "old", "crdownload", "part", "partial",
  "ts", "tsx", "jsx", "py", "rs", "c", "h", "cpp", "hpp", "cs", "java", "class", "o", "obj", "pdb", "lib", "a", "so", "dylib",
  "toml", "yml", "yaml", "plist", "reg", "bat", "cmd", "ps1", "sh", "vbs", "url", "ico", "cur", "ani", "ttf", "otf", "woff", "woff2",
  "pak", "bin", "vpk", "bundle", "asset", "assets", "sav", "nfo", "sfv", "md5", "sha1", "sig",
]);
const JUNK_NAMES = new Set(["desktop.ini", "thumbs.db", ".ds_store", "ehthumbs.db", "iconcache.db", "folder.jpg", "albumartsmall.jpg"]);
const JUNK_DIRS = new Set([
  "appdata", "node_modules", ".git", "$recycle.bin", "system volume information", "steam", "steamapps", "steamlibrary", "epic games",
  "riot games", "sfx", "sounds", "sound effects", "cache", "caches", "__pycache__", ".venv", "venv",
]);

export interface FileLike {
  name: string;
  path: string;
  dir?: boolean;
  size?: number | null;
  modified?: number | null;
  hidden?: boolean;
  /** Raccourci (.lnk) : fichier ciblé. */
  target?: string | null;
}

export const extOf = (n: string) => (n.includes(".") ? n.split(".").pop()!.toLowerCase() : "");
export const nameOf = (p: string) => p.split(/[\\/]/).pop() || p;
export const folderOf = (p: string) => p.replace(/[\\/][^\\/]*$/, "");

export function kindOf(name: string): Kind {
  const e = extOf(name);
  for (const k of Object.keys(EXTS) as (keyof typeof EXTS)[]) if (EXTS[k].includes(e)) return k;
  return "other";
}

/** Le vrai fichier (la cible d'un raccourci, sinon lui-même). */
export const realPath = (f: FileLike) => f.target || f.path;
export const fileKind = (f: FileLike): Kind | "folder" => (f.dir ? "folder" : kindOf(nameOf(realPath(f))));

const inJunkDir = (p: string) => p.toLowerCase().split(/[\\/]/).slice(0, -1).some((s) => JUNK_DIRS.has(s));

/** Fichier technique / sans intérêt, masqué tant qu'on n'affiche pas tout. */
export function isJunk(f: FileLike): boolean {
  const n = f.name.toLowerCase();
  if (f.hidden || n.startsWith(".") || n.startsWith("~$") || JUNK_NAMES.has(n)) return true;
  if (inJunkDir(f.path)) return true;
  if (f.dir) return false;
  const e = extOf(n);
  // Raccourci : gardé seulement s'il mène à un média, un document ou un dossier.
  if (e === "lnk") {
    if (!f.target) return true;
    const t = extOf(nameOf(f.target));
    return !!t && kindOf(f.target) === "other";
  }
  if (JUNK_EXT.has(e)) return true;
  const k = kindOf(n);
  const size = f.size ?? Infinity;
  if (k === "music" && size < 200 * 1024) return true;
  if (k === "photo" && size < 16 * 1024) return true;
  return false;
}

// ---------- « Afficher tous les fichiers » (réglage commun) ----------

export const showAllFiles = () => load<boolean>("files.showAll", false);
export const setShowAllFiles = (v: boolean) => save("files.showAll", v);

// ---------- Filtres ----------

export type KindFilter = "all" | Exclude<Kind, "other"> | "folder";
export type DateFilter = "all" | "today" | "week" | "month" | "older";
export type SizeFilter = "all" | "small" | "medium" | "large" | "huge";
export type SortKey = "date" | "name" | "size" | "type";

export interface Filters {
  kind: KindFilter;
  date: DateFilter;
  size: SizeFilter;
  sort: SortKey;
}

export const DEFAULT_FILTERS: Filters = { kind: "all", date: "all", size: "all", sort: "date" };

export const KIND_LABELS: [KindFilter, string][] = [
  ["all", "Tout"],
  ["photo", "Photos"],
  ["video", "Vidéos"],
  ["music", "Musique"],
  ["document", "Documents"],
  ["archive", "Archives"],
];
const DATE_LABELS: [DateFilter, string][] = [["all", "Toutes les dates"], ["today", "Aujourd'hui"], ["week", "7 jours"], ["month", "30 jours"], ["older", "Plus ancien"]];
const SIZE_LABELS: [SizeFilter, string][] = [["all", "Toutes les tailles"], ["small", "Moins de 1 Mo"], ["medium", "1 à 100 Mo"], ["large", "100 Mo à 1 Go"], ["huge", "Plus de 1 Go"]];
const SORT_LABELS: [SortKey, string][] = [["date", "Plus récents"], ["name", "Nom"], ["size", "Taille"], ["type", "Type"]];

const MB = 1024 * 1024;
const startOfToday = () => new Date().setHours(0, 0, 0, 0) / 1000;

function dateOk(m: number | null | undefined, d: DateFilter): boolean {
  if (d === "all") return true;
  if (!m) return d === "older";
  const now = Date.now() / 1000;
  if (d === "today") return m >= startOfToday();
  if (d === "week") return m >= now - 7 * 86400;
  if (d === "month") return m >= now - 30 * 86400;
  return m < now - 30 * 86400;
}

function sizeOk(s: number | null | undefined, z: SizeFilter): boolean {
  if (z === "all") return true;
  if (s == null) return false;
  if (z === "small") return s < MB;
  if (z === "medium") return s >= MB && s < 100 * MB;
  if (z === "large") return s >= 100 * MB && s < 1024 * MB;
  return s >= 1024 * MB;
}

/**
 * Filtre et trie. `keepFolders` : dans un dossier, les sous-dossiers restent
 * visibles (en premier) quel que soit le filtre de type, pour naviguer.
 */
export function applyFilters<T extends FileLike>(items: T[], f: Filters, opts: { showAll?: boolean; keepFolders?: boolean } = {}): T[] {
  const out = items.filter((x) => {
    if (!opts.showAll && isJunk(x)) return false;
    if (x.dir) {
      if (opts.keepFolders) return true;
      if (f.kind !== "all" && f.kind !== "folder") return false;
      return dateOk(x.modified, f.date) && f.size === "all";
    }
    const k = fileKind(x);
    if (f.kind === "folder" || (f.kind !== "all" && k !== f.kind)) return false;
    return dateOk(x.modified, f.date) && sizeOk(x.size, f.size);
  });
  const by: Record<SortKey, (a: T, b: T) => number> = {
    date: (a, b) => (b.modified ?? 0) - (a.modified ?? 0),
    name: (a, b) => a.name.localeCompare(b.name, "fr", { numeric: true, sensitivity: "base" }),
    size: (a, b) => (b.size ?? -1) - (a.size ?? -1),
    type: (a, b) => extOf(a.name).localeCompare(extOf(b.name)) || a.name.localeCompare(b.name, "fr", { numeric: true }),
  };
  return out.sort((a, b) => (opts.keepFolders ? Number(!!b.dir) - Number(!!a.dir) : 0) || by[f.sort](a, b));
}

/** Nombre d'éléments par type (pour les pastilles). */
export function countKinds(items: FileLike[], showAll: boolean): Record<string, number> {
  const c: Record<string, number> = { all: 0 };
  for (const x of items) {
    if (x.dir || (!showAll && isJunk(x))) continue;
    c.all++;
    const k = fileKind(x);
    c[k] = (c[k] ?? 0) + 1;
  }
  return c;
}

export interface BarOptions {
  /** Pastilles de type affichées (false = aucune). */
  kinds?: KindFilter[] | false;
  counts?: Record<string, number>;
  /** Affiche la case « Afficher tous les fichiers ». */
  showAllToggle?: boolean;
  /** Masque certains menus. */
  noSize?: boolean;
  noSort?: boolean;
}

const select = <T extends string>(name: string, label: string, list: [T, string][], value: T) =>
  `<label class="flb-select"><span class="sr-only">${label}</span><select data-flb="${name}" aria-label="${label}">${list
    .map(([v, l]) => `<option value="${v}" ${v === value ? "selected" : ""}>${l}</option>`)
    .join("")}</select></label>`;

/** Barre de filtres : pastilles de type, date, taille, tri, « Afficher tous les fichiers ». */
export function filterBar(el: HTMLElement, f: Filters, opts: BarOptions, onChange: (f: Filters) => void) {
  const kinds = opts.kinds === false ? [] : KIND_LABELS.filter(([k]) => !opts.kinds || opts.kinds.includes(k));
  const showAll = showAllFiles();
  el.classList.add("flb");
  el.innerHTML = `${kinds.length ? `<div class="chips flb-kinds" role="group" aria-label="Type de fichier">${kinds
    .map(([k, l]) => {
      const n = opts.counts?.[k];
      return `<button class="chip ${f.kind === k ? "active" : ""}" data-kind="${k}" aria-pressed="${f.kind === k}">${l}${n != null ? ` <span class="flb-n">${n}</span>` : ""}</button>`;
    })
    .join("")}</div>` : ""}
    <div class="flb-right">
      ${select("date", "Date", DATE_LABELS, f.date)}
      ${opts.noSize ? "" : select("size", "Taille", SIZE_LABELS, f.size)}
      ${opts.noSort ? "" : select("sort", "Trier par", SORT_LABELS, f.sort)}
      ${opts.showAllToggle ? `<label class="flb-all" title="Montre aussi les fichiers techniques (.dll, .ini, petits sons, icônes, fichiers cachés…)"><input type="checkbox" ${showAll ? "checked" : ""} /> Afficher tous les fichiers</label>` : ""}
    </div>`;
  el.querySelectorAll<HTMLElement>("[data-kind]").forEach((b) => (b.onclick = () => onChange({ ...f, kind: b.dataset.kind as KindFilter })));
  el.querySelectorAll<HTMLSelectElement>("[data-flb]").forEach((s) => (s.onchange = () => onChange({ ...f, [s.dataset.flb!]: s.value })));
  const all = el.querySelector<HTMLInputElement>(".flb-all input");
  if (all) all.onchange = () => (setShowAllFiles(all.checked), onChange({ ...f }));
}

// ---------- Regroupement ----------

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** « Aujourd'hui », « Hier », « Cette semaine », « Ce mois-ci », puis le mois. */
export function dayGroup(secs: number | null | undefined): string {
  if (!secs) return "Date inconnue";
  const today = startOfToday();
  if (secs >= today) return "Aujourd'hui";
  if (secs >= today - 86400) return "Hier";
  if (secs >= today - 6 * 86400) return "Cette semaine";
  const d = new Date(secs * 1000);
  const n = new Date();
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth()) return "Plus tôt ce mois-ci";
  return monthGroup(secs);
}

/** « Décembre 2026 ». */
export function monthGroup(secs: number | null | undefined): string {
  if (!secs) return "Date inconnue";
  return cap(new Date(secs * 1000).toLocaleDateString("fr-FR", { month: "long", year: "numeric" }));
}

export function fmtDuration(s: number | null | undefined): string {
  if (!s || !isFinite(s)) return "";
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

// ---------- Favoris ----------

export interface Favorite { path: string; name: string; dir: boolean }

const favListeners = new Set<() => void>();
export const favorites = () => load<Favorite[]>("files.favorites", []);
export const isFavorite = (path: string) => favorites().some((f) => f.path === path);
export const onFavoritesChanged = (fn: () => void) => (favListeners.add(fn), () => favListeners.delete(fn));

export function toggleFavorite(f: FileLike): boolean {
  const list = favorites();
  const on = !list.some((x) => x.path === f.path);
  save("files.favorites", on ? [{ path: f.path, name: f.name, dir: !!f.dir }, ...list] : list.filter((x) => x.path !== f.path));
  favListeners.forEach((l) => l());
  return on;
}

// ---------- Chargement paresseux ----------

/**
 * Charge les aperçus (images `data-src`, vidéos `data-vsrc`) seulement quand
 * ils approchent de l'écran. `watch(root)` observe les nouveaux éléments.
 */
export function lazyLoader() {
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const n = e.target as HTMLElement;
        io.unobserve(n);
        if (n instanceof HTMLImageElement && n.dataset.src) n.src = n.dataset.src;
        else if (n instanceof HTMLVideoElement && n.dataset.vsrc) {
          n.preload = "metadata";
          n.src = n.dataset.vsrc;
        }
      }
    },
    { rootMargin: "400px 0px" },
  );
  return {
    watch(root: ParentNode) {
      root.querySelectorAll<HTMLElement>("img[data-src]:not([src]), video[data-vsrc]:not([src])").forEach((n) => io.observe(n));
    },
    disconnect: () => io.disconnect(),
  };
}

/**
 * Affiche une longue liste par morceaux : `chunk` éléments d'abord, puis la
 * suite quand on approche du bas (sentinelle observée).
 */
export function paginate(container: HTMLElement, total: number, chunk: number, renderRange: (from: number, to: number) => void): () => void {
  let shown = 0;
  const sentinel = document.createElement("div");
  sentinel.className = "pg-sentinel";
  const more = () => {
    if (shown >= total) return;
    const to = Math.min(total, shown + chunk);
    renderRange(shown, to);
    shown = to;
    container.appendChild(sentinel);
    if (shown >= total) io.disconnect();
  };
  const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && more(), { rootMargin: "800px 0px" });
  more();
  if (shown < total) io.observe(sentinel);
  return () => io.disconnect();
}

export const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString("fr-FR")} ${n > 1 ? many : one}`;

// ---------- Étiquettes (titre, artiste, durée) ----------

export interface MediaMeta { path: string; title: string | null; artist: string | null; album: string | null; duration: number | null }
const metaCache = new Map<string, MediaMeta>();

/**
 * Lit les étiquettes par lots (côté Rust, hors du fil de l'interface) et les
 * garde en mémoire. `onBatch` est appelé après chaque lot ; `alive()` faux = arrêt.
 */
export async function loadMeta(
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>,
  paths: string[],
  onBatch: (list: MediaMeta[]) => void,
  alive: () => boolean = () => true,
): Promise<void> {
  const known = paths.filter((p) => metaCache.has(p)).map((p) => metaCache.get(p)!);
  if (known.length) onBatch(known);
  const todo = paths.filter((p) => !metaCache.has(p));
  for (let i = 0; i < todo.length && alive(); i += 80) {
    const list = await invoke<MediaMeta[]>("media_meta", { paths: todo.slice(i, i + 80) }).catch(() => [] as MediaMeta[]);
    list.forEach((m) => metaCache.set(m.path, m));
    if (alive() && list.length) onBatch(list);
  }
}
export const cachedMeta = (path: string) => metaCache.get(path);
