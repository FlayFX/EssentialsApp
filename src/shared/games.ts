/**
 * Jeux (app Jeux) : liste des jeux détectés + ajoutés à la main, données par
 * jeu (favori, masqué, carrousel, setup, contour, temps de jeu…), jaquettes,
 * lancement et suivi du temps de jeu. Partagé par la Bibliothèque, le
 * carrousel de l'Accueil et la recherche.
 */

import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { load, save } from "../core/storage";
import { esc, modal, toast } from "../core/ui";
import { icon } from "../core/icons";
import { getMoods, mainGame, newMood, onMoodsChanged, runMood, setMoods, spotifyUri, type Mood, type MoodStep } from "./moods";
import "./games.css";

export interface Launchable {
  name: string;
  path: string;
  args: string;
  process: string;
  source: string;
  image: string;
  last_used: number;
  cover?: string;
  hero?: string;
  logo?: string;
  dir?: string;
  appid?: string;
}

export interface Game extends Launchable {
  /** Identifiant stable : boutique + chemin + arguments. */
  id: string;
}

export type OutlineId = "neon" | "gold" | "rainbow" | "fire" | "ice" | "dots" | "double" | "corners" | "pixel" | "pulse";
export type CarouselSource = "selection" | "recent" | "favorites" | "setup";

export interface GameMeta {
  favorite?: boolean;
  hidden?: boolean;
  inCarousel?: boolean;
  carouselOrder?: number;
  setupId?: string | null;
  /** Contour propre au jeu : undefined/null = celui par défaut, "none" = aucun. */
  outline?: OutlineId | "none" | null;
  playMinutes?: number;
  /** Dernière partie lancée depuis l'app (ms). */
  lastPlayed?: number;
  /** Première fois que le jeu a été vu (ms). */
  addedAt?: number;
  customName?: string;
  customCover?: string;
}

export interface GamePrefs {
  outline: OutlineId | "none";
  carousel: CarouselSource;
  sort: "name" | "played" | "added" | "time";
  view: "grid" | "list";
  size: number;
  filter: string;
}

/** Les 10 contours des jeux avec setup (dessinés dans games.css). */
export const OUTLINES: { id: OutlineId; name: string; desc: string }[] = [
  { id: "neon", name: "Néon", desc: "Halo violet lumineux" },
  { id: "gold", name: "Or", desc: "Anneau doré poli" },
  { id: "rainbow", name: "Arc-en-ciel", desc: "Dégradé qui tourne" },
  { id: "fire", name: "Feu", desc: "Flammes orange et rouges" },
  { id: "ice", name: "Glace", desc: "Givre cyan et blanc" },
  { id: "dots", name: "Pointillés", desc: "Trait en pointillés" },
  { id: "double", name: "Double trait", desc: "Deux traits fins" },
  { id: "corners", name: "Coins", desc: "Crochets de visée" },
  { id: "pixel", name: "Pixel", desc: "Bord 8-bit en escalier" },
  { id: "pulse", name: "Pulsation", desc: "Anneau qui respire" },
];

const isOutline = (o: unknown): o is OutlineId => OUTLINES.some((x) => x.id === o);

export const SOURCES = ["Steam", "Epic", "Xbox", "Riot", "GOG", "Ubisoft", "Manuel"] as const;
export const SOURCE_LABEL: Record<string, string> = {
  Steam: "Steam", Epic: "Epic Games", Xbox: "Xbox", Riot: "Riot Games", GOG: "GOG", Ubisoft: "Ubisoft", Manuel: "Ajoutés à la main",
};

export const CAROUSEL_SOURCES: [CarouselSource, string][] = [
  ["selection", "Ma sélection"], ["recent", "Récemment joués"], ["favorites", "Favoris"], ["setup", "Avec setup"],
];

const CACHE = "data.games.cache";
const MANUAL = "data.games.manual";
const META = "data.games.meta";
const PREFS = "data.games.prefs";
const ART = "data.games.art";
const SESSIONS = "data.games.sessions";

const DEFAULT_PREFS: GamePrefs = { outline: "neon", carousel: "selection", sort: "name", view: "grid", size: 168, filter: "all" };

export const gameId = (g: Pick<Launchable, "source" | "path" | "args">) =>
  `${g.source}|${(g.path ?? "").toLowerCase()}|${(g.args ?? "").trim().toLowerCase()}`;

// ---------- Événements ----------

const changed = () => window.dispatchEvent(new Event("games-changed"));
export function onGamesChanged(fn: () => void): () => void {
  window.addEventListener("games-changed", fn);
  return () => window.removeEventListener("games-changed", fn);
}

// ---------- Réglages ----------

export function getPrefs(): GamePrefs {
  const p = { ...DEFAULT_PREFS, ...load<Partial<GamePrefs>>(PREFS, {}) };
  // Valeurs injectées dans le HTML (classes, style) : on n'accepte que les connues
  // (une sauvegarde de réglages importée peut contenir n'importe quoi).
  const size = Number(p.size);
  p.size = Number.isFinite(size) ? Math.min(260, Math.max(120, size)) : DEFAULT_PREFS.size;
  if (p.outline !== "none" && !isOutline(p.outline)) p.outline = DEFAULT_PREFS.outline;
  return p;
}
export function setPrefs(p: Partial<GamePrefs>, notify = true) {
  save(PREFS, { ...getPrefs(), ...p });
  if (notify) changed();
}

// ---------- Données par jeu ----------

export const allMeta = () => load<Record<string, GameMeta>>(META, {});
export const getMeta = (id: string): GameMeta => allMeta()[id] ?? {};
export function setMeta(id: string, patch: Partial<GameMeta>, notify = true) {
  const all = allMeta();
  all[id] = { ...all[id], ...patch };
  save(META, all);
  if (notify) changed();
}

// ---------- La liste ----------

const toGame = (l: Launchable): Game => ({ ...l, id: gameId(l) });

/** Jeux connus tout de suite (dernière détection + ajoutés à la main), sans doublons. */
export function cachedGames(): Game[] {
  const seen = new Set<string>();
  return [...load<Launchable[]>(CACHE, []), ...load<Launchable[]>(MANUAL, [])].map(toGame).filter((g) => !seen.has(g.id) && !!seen.add(g.id));
}

export const hasCache = () => load<Launchable[] | null>(CACHE, null) !== null;

let refreshing: Promise<Game[]> | null = null;
let failed = false;

/** Encore en train de chercher les jeux (première détection pas finie, ni ratée). */
export const searching = () => !hasCache() && !failed;

/** Relance la détection (Steam, Epic…) en arrière-plan ; la liste en cache sert en attendant. */
export function refreshGames(): Promise<Game[]> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const list = await invoke<Launchable[]>("games_list");
      save(CACHE, list);
      const games = cachedGames();
      // Date d'ajout : la première fois qu'on voit le jeu.
      const meta = allMeta();
      const now = Date.now();
      let dirty = false;
      for (const g of games) {
        if (!meta[g.id]?.addedAt) {
          meta[g.id] = { ...meta[g.id], addedAt: now };
          dirty = true;
        }
      }
      if (dirty) save(META, meta);
      if (!load<boolean>("migrations.gamesSeed", false)) seedFromSetups(games);
      changed();
      return games;
    } catch {
      // Détection impossible : on montre ce qu'on a (plutôt que « Recherche… » sans fin).
      if (!hasCache()) (failed = true), changed();
      return cachedGames();
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export function addManualGame(path: string, name?: string): Game {
  const file = path.split(/[\\/]/).pop() ?? path;
  const l: Launchable = {
    name: name || file.replace(/\.(exe|lnk|url|bat)$/i, ""), path, args: "",
    process: /\.exe$/i.test(file) ? file : "", source: "Manuel", image: "", last_used: 0,
  };
  const list = load<Launchable[]>(MANUAL, []).filter((x) => gameId(x) !== gameId(l));
  save(MANUAL, [...list, l]);
  setMeta(gameId(l), { addedAt: Date.now() });
  return toGame(l);
}

export function removeManualGame(id: string) {
  save(MANUAL, load<Launchable[]>(MANUAL, []).filter((x) => gameId(x) !== id));
  changed();
}

export const displayName = (g: Game, m = getMeta(g.id)) => m.customName?.trim() || g.name;

// ---------- Setups ----------

/** Le setup lié au jeu (s'il existe encore). */
export function setupOf(g: Game, m = getMeta(g.id)): Mood | null {
  if (!m.setupId) return null;
  return getMoods().find((x) => x.id === m.setupId) ?? null;
}

const COLORS = ["#4f8cff", "#8b5cf6", "#ec4899", "#ff4655", "#f59e0b", "#10b981", "#06b6d4", "#64748b"];

function launchStep(g: Game): MoodStep {
  return { kind: "launch", label: displayName(g), path: g.path, args: g.args, process: g.process, monitor: 0, placement: "none" };
}

/** Crée un setup dont la première étape lance le jeu, et le relie au jeu. */
export function createSetupFor(g: Game): Mood {
  const mood = newMood({ name: displayName(g), icon: "🎮", color: COLORS[hash(g.name) % COLORS.length], steps: [launchStep(g)] });
  setMoods([...getMoods(), mood]);
  setMeta(g.id, { setupId: mood.id });
  return mood;
}

/** Détache le setup du jeu ; `remove` le supprime aussi. */
export function unlinkSetup(g: Game, remove: boolean) {
  const m = setupOf(g);
  setMeta(g.id, { setupId: null });
  if (remove && m) {
    invoke("hotkey_clear", { action: `mood:${m.id}` }).catch(() => {});
    setMoods(getMoods().filter((x) => x.id !== m.id));
  }
}

/** Un setup supprimé ailleurs (Setups libres) : on retire le lien. */
onMoodsChanged(() => {
  const ids = new Set(getMoods().map((m) => m.id));
  const all = allMeta();
  let dirty = false;
  for (const m of Object.values(all)) {
    if (m.setupId && !ids.has(m.setupId)) {
      m.setupId = null;
      dirty = true;
    }
  }
  if (dirty) save(META, all);
  changed();
});

/** Le jeu lancé par un setup (même lien steam://, même chemin ou même processus). */
function matchGame(step: MoodStep, games: Game[]): Game | undefined {
  const path = (step.path ?? "").toLowerCase();
  const args = (step.args ?? "").trim().toLowerCase();
  const proc = (step.process ?? "").toLowerCase();
  return games.find((g) => path && g.path.toLowerCase() === path && g.args.trim().toLowerCase() === args)
    ?? games.find((g) => proc && g.process.toLowerCase() === proc);
}

/**
 * Une seule fois, après la première détection : les setups existants qui
 * lancent un jeu sont reliés à ce jeu, et le carrousel de l'Accueil est
 * rempli avec ces jeux + les plus récents.
 */
function seedFromSetups(games: Game[]) {
  const all = allMeta();
  const picked: string[] = [];
  for (const mood of getMoods()) {
    const step = mainGame(mood);
    const g = step && matchGame(step, games);
    if (!g) continue;
    if (!all[g.id]?.setupId) all[g.id] = { ...all[g.id], setupId: mood.id };
    if (!picked.includes(g.id)) picked.push(g.id);
  }
  const hasSelection = Object.values(all).some((m) => m.inCarousel);
  if (!hasSelection) {
    const recent = [...games].sort((a, b) => (b.last_used || 0) - (a.last_used || 0));
    for (const g of recent) {
      if (picked.length >= 8) break;
      if (!picked.includes(g.id)) picked.push(g.id);
    }
    picked.forEach((id, i) => (all[id] = { ...all[id], inCarousel: true, carouselOrder: i }));
  }
  save(META, all);
  if (games.length) save("migrations.gamesSeed", true);
}

// ---------- Contours ----------

/** Contour affiché : seulement pour les jeux qui ont un setup. */
export function outlineFor(g: Game, m = getMeta(g.id), prefs = getPrefs()): OutlineId | null {
  if (!setupOf(g, m)) return null;
  const o = m.outline ?? prefs.outline;
  return isOutline(o) ? o : null;
}

// ---------- Jaquettes ----------

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const steamId = (g: Launchable) => g.appid || g.path.match(/steam:\/\/rungameid\/(\d+)/)?.[1] || "";
const steamBase = (id: string) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}`;
const fileUrl = (p: string) => (/^(https?:|data:)/i.test(p) ? p : convertFileSrc(p));

export interface Art { cover: string[]; hero: string[]; logo: string[] }

/** Images connues tout de suite (sans réseau), de la meilleure à la moins bonne. */
export function knownArt(g: Game, m = getMeta(g.id)): Art {
  const id = steamId(g);
  const found = load<Record<string, { appid: number } | null>>(ART, {})[g.name.toLowerCase()];
  const sid = id || (found ? String(found.appid) : "");
  const b = sid ? steamBase(sid) : "";
  const pick = (...l: (string | undefined)[]) => [...new Set(l.filter((x): x is string => !!x))];
  return {
    cover: pick(m.customCover && fileUrl(m.customCover), g.cover, b && `${b}/library_600x900.jpg`),
    hero: pick(g.hero, b && `${b}/library_hero.jpg`, m.customCover && fileUrl(m.customCover), g.image, b && `${b}/header.jpg`),
    logo: pick(g.logo, b && `${b}/logo.png`),
  };
}

const artQueue: (() => Promise<void>)[] = [];
let artBusy = 0;
const pumpArt = () => {
  while (artBusy < 3 && artQueue.length) {
    const job = artQueue.shift()!;
    artBusy++;
    job().finally(() => (artBusy--, pumpArt()));
  }
};

/** Jeux hors Steam : cherche le jeu dans la boutique Steam pour avoir ses images (mémorisé). */
export function lookupArt(g: Game): Promise<boolean> {
  if (steamId(g)) return Promise.resolve(false);
  const key = g.name.toLowerCase();
  if (key in load<Record<string, unknown>>(ART, {})) return Promise.resolve(false);
  return new Promise((resolve) => {
    artQueue.push(async () => {
      const found = await invoke<{ appid: number; name: string } | null>("game_art", { term: g.name }).catch(() => undefined);
      if (found === undefined) return resolve(false); // hors ligne : on réessaiera
      const cache = load<Record<string, { appid: number } | null>>(ART, {});
      // On ne garde que si le nom correspond vraiment (pas un autre jeu).
      const same = (a: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      cache[key] = found && (same(found.name).includes(same(g.name)) || same(g.name).includes(same(found.name))) ? { appid: found.appid } : null;
      save(ART, cache);
      resolve(!!cache[key]);
    });
    pumpArt();
  });
}

/** Couleur d'une jaquette générée, tirée du nom. */
export const hueOf = (name: string) => hash(name.toLowerCase()) % 360;

/** Jaquette générée : le nom du jeu sur une couleur tirée de son nom. */
export function generatedCover(name: string, source: string): string {
  const h = hueOf(name);
  const words = name.replace(/[™®©:]/g, "").split(/\s+/).filter(Boolean);
  const initials = words.slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return `<span class="gm-gen" style="--h:${h}" aria-hidden="true">
    <span class="gm-gen-ini">${esc(initials)}</span>
    <span class="gm-gen-name">${esc(name)}</span>
    <span class="gm-gen-src">${esc(SOURCE_LABEL[source] ?? source)}</span>
  </span>`;
}

/** Charge la première image qui marche de `urls` dans `box` (la jaquette générée reste sinon). */
export function fillImage(box: HTMLElement, urls: string[], cls = "gm-img") {
  const list = urls.filter(Boolean);
  if (!list.length) return;
  let i = 0;
  const img = new Image();
  img.className = cls;
  img.alt = "";
  img.decoding = "async";
  img.loading = "lazy";
  img.onerror = () => {
    i++;
    if (i < list.length) img.src = list[i];
    else img.remove();
  };
  img.onload = () => img.classList.add("on");
  img.src = list[0];
  box.appendChild(img);
}

// ---------- Lancer un jeu, suivre le temps de jeu ----------

interface Session { process: string; since: number; seen: boolean; last: number }

let tracker: number | null = null;

async function tick() {
  const sessions = load<Record<string, Session>>(SESSIONS, {});
  const ids = Object.keys(sessions);
  if (!ids.length) {
    if (tracker !== null) clearInterval(tracker);
    tracker = null;
    return;
  }
  const names = [...new Set(ids.map((id) => sessions[id].process))];
  const running = await invoke<string[]>("process_running", { names }).catch(() => null);
  if (!running) return;
  const on = new Set(running.map((n) => n.toLowerCase()));
  const now = Date.now();
  const all = allMeta();
  for (const id of ids) {
    const s = sessions[id];
    if (on.has(s.process.toLowerCase())) {
      if (s.seen) {
        // Au plus 2 min par relevé (PC en veille entre deux relevés).
        const add = Math.min(2, (now - s.last) / 60000);
        all[id] = { ...all[id], playMinutes: (all[id]?.playMinutes ?? 0) + add, lastPlayed: now };
      }
      s.seen = true;
      s.last = now;
    } else if (s.seen || now - s.since > 6 * 60000) {
      // Partie finie (ou le jeu n'a jamais démarré).
      delete sessions[id];
    }
  }
  save(META, all);
  save(SESSIONS, sessions);
  changed();
}

function startTracker() {
  if (tracker === null) tracker = window.setInterval(tick, 30000);
}

/** Reprise du suivi au démarrage de l'app (partie en cours). */
setTimeout(() => {
  if (Object.keys(load<Record<string, Session>>(SESSIONS, {})).length) startTracker();
}, 5000);

let launching = false;

/** Lance le jeu : son setup s'il en a un, sinon le jeu seul. */
export async function playGame(g: Game): Promise<void> {
  const mood = setupOf(g);
  const name = displayName(g);
  const process = g.process || (mood && mainGame(mood)?.process) || "";
  setMeta(g.id, { lastPlayed: Date.now() });
  if (process) {
    const sessions = load<Record<string, Session>>(SESSIONS, {});
    sessions[g.id] = { process, since: Date.now(), seen: false, last: Date.now() };
    save(SESSIONS, sessions);
    startTracker();
  }
  if (mood) {
    // Setup dont l'étape du jeu a été retirée : « Jouer » lance quand même le jeu, à la fin.
    const hasGame = mood.steps.some((s) => s.kind === "launch" && matchGame(s, [g]));
    return runMood(hasGame ? mood : { ...mood, steps: [...mood.steps, launchStep(g)] });
  }
  if (launching) return;
  launching = true;
  toast(`${name} : c'est parti`);
  try {
    const st = launchStep(g);
    await invoke("mood_run", {
      run: `game-${hash(g.id)}`,
      steps: [{ ...st, monitor: null, placement: "none", wait: 0, level: 50, name: "", uri: spotifyUri(""), volume: null, args: st.args ?? "", process: st.process ?? "" }],
    });
  } catch (e) {
    toast(String(e), true);
  } finally {
    launching = false;
  }
}

// ---------- Carrousel de l'Accueil ----------

/** Jeux du carrousel selon la source choisie. */
export function carouselGames(source = getPrefs().carousel): Game[] {
  const meta = allMeta();
  const games = cachedGames().filter((g) => !meta[g.id]?.hidden);
  const m = (g: Game) => meta[g.id] ?? {};
  switch (source) {
    case "recent":
      return games.filter((g) => m(g).lastPlayed || g.last_used)
        .sort((a, b) => (m(b).lastPlayed ?? b.last_used * 1000) - (m(a).lastPlayed ?? a.last_used * 1000)).slice(0, 20);
    case "favorites":
      return byOrder("favorites", games.filter((g) => m(g).favorite).sort((a, b) => displayName(a, m(a)).localeCompare(displayName(b, m(b)), "fr")));
    case "setup":
      return byOrder("setup", games.filter((g) => setupOf(g, m(g))).sort((a, b) => displayName(a, m(a)).localeCompare(displayName(b, m(b)), "fr")));
    default:
      return games.filter((g) => m(g).inCarousel).sort((a, b) => (m(a).carouselOrder ?? 999) - (m(b).carouselOrder ?? 999));
  }
}

export function toggleCarousel(g: Game, on: boolean) {
  const all = allMeta();
  const max = Math.max(-1, ...Object.values(all).filter((x) => x.inCarousel).map((x) => x.carouselOrder ?? 0));
  setMeta(g.id, { inCarousel: on, carouselOrder: on ? max + 1 : undefined });
}

/** Ordre choisi à la main pour Favoris et Avec setup (les nouveaux jeux vont à la fin). */
const orderKey = (source: CarouselSource) => `data.games.order.${source}`;
function byOrder(source: CarouselSource, list: Game[]): Game[] {
  const ids = load<string[]>(orderKey(source), []);
  if (!ids.length) return list;
  const pos = new Map(ids.map((id, i) => [id, i]));
  return list
    .map((g, i) => ({ g, k: pos.get(g.id) ?? ids.length + i }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.g);
}
/** Le carrousel peut-il être réorganisé (pas « Récemment joués », trié par date) ? */
export const canReorder = (source: CarouselSource) => source !== "recent";
export function setCarouselOrder(source: CarouselSource, ids: string[]) {
  if (source === "selection") return reorderCarousel(ids);
  save(orderKey(source), ids);
  changed();
}

/** Nouvel ordre du carrousel (ids dans l'ordre voulu). */
export function reorderCarousel(ids: string[]) {
  const all = allMeta();
  ids.forEach((id, i) => (all[id] = { ...all[id], inCarousel: true, carouselOrder: i }));
  save(META, all);
  changed();
}

/** Fenêtre « Choisir mes jeux » : coche les jeux du carrousel. */
export function chooseCarouselGames() {
  const games = cachedGames().filter((g) => !getMeta(g.id).hidden).sort((a, b) => displayName(a).localeCompare(displayName(b), "fr"));
  const { el } = modal("Mes jeux sur l'Accueil", games.length
    ? `<label class="picker-search">${icon("search", 16)}<span class="sr-only">Rechercher un jeu</span><input type="search" placeholder="Rechercher un jeu…" autocomplete="off" /></label>
       <p class="sub">Coche les jeux à mettre dans le carrousel. Tu changes l'ordre dans Jeux › Bibliothèque › Carrousel de l'Accueil.</p>
       <div class="gc-pick">${games.map((g) => `<label class="gc-pick-row" data-name="${esc(displayName(g).toLowerCase())}">
         <input type="checkbox" data-id="${esc(g.id)}" ${getMeta(g.id).inCarousel ? "checked" : ""} />
         <span class="gc-pick-cover" data-cover="${esc(g.id)}">${generatedCover(displayName(g), g.source)}</span>
         <span class="grow ellipsis"><b>${esc(displayName(g))}</b><span class="sub">${esc(SOURCE_LABEL[g.source] ?? g.source)}${setupOf(g) ? " · avec setup" : ""}</span></span>
       </label>`).join("")}</div>`
    : `<p class="muted">Aucun jeu trouvé pour l'instant. Ouvre Jeux pour en ajouter un.</p>`);
  el.querySelectorAll<HTMLInputElement>("[data-id]").forEach((c) => {
    c.onchange = () => {
      const g = games.find((x) => x.id === c.dataset.id);
      if (g) toggleCarousel(g, c.checked);
    };
  });
  el.querySelectorAll<HTMLElement>("[data-cover]").forEach((b) => {
    const g = games.find((x) => x.id === b.dataset.cover);
    if (g) fillImage(b, knownArt(g).cover);
  });
  const input = el.querySelector<HTMLInputElement>("input[type=search]");
  if (input) {
    input.oninput = () => {
      const q = input.value.trim().toLowerCase();
      el.querySelectorAll<HTMLElement>(".gc-pick-row").forEach((r) => (r.hidden = !!q && !r.dataset.name!.includes(q)));
    };
    input.focus({ preventScroll: true });
  }
}

// ---------- Petits formats ----------

export function fmtPlaytime(min = 0): string {
  if (min < 1) return "Jamais mesuré";
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60);
  const r = Math.round(min % 60);
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function fmtWhen(ms?: number): string {
  if (!ms) return "Jamais";
  const d = Math.floor((Date.now() - ms) / 86400000);
  if (d <= 0) return "Aujourd'hui";
  if (d === 1) return "Hier";
  if (d < 7) return `Il y a ${d} jours`;
  return new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: d > 300 ? "numeric" : undefined });
}

/** Petit aperçu d'un contour (galerie des réglages). */
export function outlinePreview(o: OutlineId | "none", name: string, selected: boolean): string {
  return `<button class="gm-ol-opt ${selected ? "on" : ""}" data-outline="${o}" aria-pressed="${selected}">
    <span class="gm-card gm-ol-demo ${o === "none" ? "" : `ol-${o}`}"><span class="gm-cover">${generatedCover(name, "Steam")}</span></span>
    <b>${esc(o === "none" ? "Aucun" : OUTLINES.find((x) => x.id === o)!.name)}</b>
    <span class="sub">${esc(o === "none" ? "Juste le badge Setup" : OUTLINES.find((x) => x.id === o)!.desc)}</span>
  </button>`;
}
