/** Données et exécution des setups (« moods », app Jeux), partagées par ses modules et l'app. */

import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { load, save } from "../core/storage";
import { toast } from "../core/ui";

export type StepKind = "launch" | "url" | "place" | "minimize_others" | "close" | "wait" | "power" | "page" | "volume" | "audio_output" | "spotify" | "music";

export interface MoodStep {
  kind: StepKind;
  /** Nom affiché (facultatif). */
  label?: string;
  path?: string;
  args?: string;
  process?: string;
  monitor?: number | null;
  placement?: string;
  wait?: number;
  url?: string;
  seconds?: number;
  guid?: string;
  route?: string;
  /** Volume : 0 à 100 (étape « volume »). */
  level?: number;
  /** Sortie son (étape « audio_output ») : nom ou partie du nom. */
  name?: string;
  /** Lien Spotify (spotify:playlist:… ou https://open.spotify.com/…). */
  uri?: string;
  /** Volume de Spotify en même temps que la lecture (facultatif). */
  volume?: number | null;
}

export interface Mood {
  id: string;
  name: string;
  icon: string;
  color: string;
  steps: MoodStep[];
  hotkey?: string;
  onStartup?: boolean;
  lastRun?: number;
  /** Image de la bannière : lien https ou fichier du PC (vide = automatique). */
  image?: string;
}

export interface Monitor { index: number; name: string; x: number; y: number; width: number; height: number; primary: boolean; scale?: number; work_width?: number; work_height?: number }

export const PLACEMENTS: [string, string][] = [
  ["maximize", "Plein écran (agrandie)"], ["left", "Moitié gauche"], ["right", "Moitié droite"],
  ["top", "Moitié haute"], ["bottom", "Moitié basse"], ["top-left", "Quart haut gauche"], ["top-right", "Quart haut droit"],
  ["bottom-left", "Quart bas gauche"], ["bottom-right", "Quart bas droit"], ["center", "Au centre"], ["none", "Ne pas déplacer"],
];

/** Rectangle relatif (0-1) d'un placement, pour l'aperçu. */
export function zoneRect(p: string | undefined): [number, number, number, number] {
  if (p?.startsWith("custom:")) {
    const v = p.slice(7).split(",").map(Number);
    if (v.length === 4 && v.every((n) => Number.isFinite(n))) {
      const c = (n: number) => Math.min(1, Math.max(0, n));
      const x = c(v[0]);
      const y = c(v[1]);
      return [x, y, Math.max(0.02, Math.min(1 - x, c(v[2]))), Math.max(0.02, Math.min(1 - y, c(v[3])))];
    }
  }
  switch (p) {
    case "left": return [0, 0, 0.5, 1];
    case "right": return [0.5, 0, 0.5, 1];
    case "top": return [0, 0, 1, 0.5];
    case "bottom": return [0, 0.5, 1, 0.5];
    case "top-left": return [0, 0, 0.5, 0.5];
    case "top-right": return [0.5, 0, 0.5, 0.5];
    case "bottom-left": return [0, 0.5, 0.5, 0.5];
    case "bottom-right": return [0.5, 0.5, 0.5, 0.5];
    case "center": return [0.2, 0.14, 0.6, 0.72];
    default: return [0, 0, 1, 1];
  }
}

export const STEP_INFO: Record<StepKind, [string, string]> = {
  launch: ["🚀", "Lancer une app ou un jeu"],
  url: ["🌐", "Ouvrir un site"],
  place: ["🪟", "Placer une fenêtre déjà ouverte"],
  minimize_others: ["⬇️", "Réduire toutes les autres fenêtres"],
  close: ["✖️", "Fermer une app"],
  wait: ["⏳", "Attendre"],
  power: ["⚡", "Changer le plan d'alimentation"],
  page: ["◈", "Ouvrir une page d'EssentialsApp"],
  volume: ["🔊", "Régler le volume d'une app"],
  audio_output: ["🎧", "Changer la sortie son"],
  spotify: ["🎵", "Lancer une playlist Spotify"],
  music: ["🎶", "Jouer de la musique (reprend Spotify)"],
};

/** « https://open.spotify.com/playlist/ID?si=… » → « spotify:playlist:ID ». */
export function spotifyUri(link: string): string {
  const m = link.trim().match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(playlist|album|track|artist|show|episode)\/([A-Za-z0-9]+)/);
  return m ? `spotify:${m[1]}:${m[2]}` : link.trim();
}

const KEY = "data.moods";
const uid = () => Math.random().toString(36).slice(2, 10);

export const getMoods = () => load<Mood[]>(KEY, []);
export function setMoods(m: Mood[]) {
  save(KEY, m);
  window.dispatchEvent(new Event("moods-changed"));
}
export function onMoodsChanged(fn: () => void): () => void {
  window.addEventListener("moods-changed", fn);
  return () => window.removeEventListener("moods-changed", fn);
}

/** Libellé lisible d'une étape. */
export function stepTitle(s: MoodStep): string {
  if (s.label) return s.label;
  const base = (p?: string) => (p ?? "").split(/[\\/]/).pop()?.replace(/\.(exe|lnk|url)$/i, "") || "?";
  switch (s.kind) {
    case "launch": return base(s.path);
    case "url": return (s.url ?? "").replace(/^https?:\/\/(www\.)?/, "").split("/")[0] || "Site";
    case "place": return base(s.process);
    case "close": return `Fermer ${base(s.process)}`;
    case "wait": return `Attendre ${s.seconds ?? 2} s`;
    case "volume": return `${s.process === "master" ? "Volume général" : base(s.process)} à ${s.level ?? 50} %`;
    case "audio_output": return `Sortie : ${s.name || "?"}`;
    case "spotify": return s.label || `Spotify${s.volume != null ? ` à ${s.volume} %` : ""}`;
    case "music": return `Musique${s.volume != null ? ` à ${s.volume} %` : ""}`;
    default: return STEP_INFO[s.kind][1];
  }
}

// ---------- Exécution ----------

let running: string | null = null;

/** Lance un mood ; la progression arrive par l'événement « mood-step ». */
export async function runMood(mood: Mood): Promise<void> {
  if (running) return toast("Un setup est déjà en cours.", true);
  running = mood.id;
  toast(`${mood.icon} ${mood.name} : c'est parti`);
  const steps = mood.steps.map((s) => ({
    ...s,
    monitor: s.monitor ?? null,
    placement: s.placement ?? "",
    args: s.args ?? "",
    process: s.process ?? "",
    wait: s.wait ?? 0,
    level: s.level ?? 50,
    name: s.name ?? "",
    uri: spotifyUri(s.uri ?? ""),
    volume: s.volume ?? null,
  }));
  const errors: string[] = [];
  const un = await listen<{ run: string; index: number; status: string; message: string }>("mood-step", (e) => {
    if (e.payload.run === mood.id && e.payload.status === "err") errors.push(`${stepTitle(mood.steps[e.payload.index])} : ${e.payload.message}`);
  });
  try {
    await invoke("mood_run", { run: mood.id, steps });
    setMoods(getMoods().map((m) => (m.id === mood.id ? { ...m, lastRun: Date.now() } : m)));
    if (errors.length) toast(`${mood.name} : ${errors.length} étape(s) en erreur. ${errors[0]}`, true);
  } catch (e) {
    toast(String(e), true);
  } finally {
    un();
    running = null;
  }
}

// ---------- Modèles prêts à adapter ----------

export function templates(): Omit<Mood, "id">[] {
  return [
    {
      name: "Gaming Valorant", icon: "🎯", color: "#ff4655",
      steps: [
        { kind: "minimize_others" },
        { kind: "launch", label: "Discord", path: "%LOCALAPPDATA%\\Discord\\Update.exe", args: "--processStart Discord.exe", process: "Discord.exe", monitor: 1, placement: "left" },
        { kind: "url", label: "Valorant Tracker", url: "https://tracker.gg/valorant" },
        { kind: "place", label: "Navigateur (tracker)", process: "msedge.exe", monitor: 1, placement: "right" },
        { kind: "launch", label: "VibranceGUI", path: "%ProgramFiles%\\vibranceGUI\\vibranceGUI.exe", process: "vibranceGUI.exe", monitor: 0, placement: "none" },
        { kind: "launch", label: "Valorant", path: "C:\\Riot Games\\Riot Client\\RiotClientServices.exe", args: "--launch-product=valorant --launch-patchline=live", process: "VALORANT-Win64-Shipping.exe", monitor: 0, placement: "none" },
      ],
    },
    {
      name: "Travail", icon: "💼", color: "#4f8cff",
      steps: [
        { kind: "minimize_others" },
        { kind: "launch", label: "VS Code", path: "%LOCALAPPDATA%\\Programs\\Microsoft VS Code\\Code.exe", process: "Code.exe", monitor: 0, placement: "left" },
        { kind: "url", label: "Messagerie", url: "https://mail.google.com" },
        { kind: "place", label: "Navigateur", process: "msedge.exe", monitor: 0, placement: "right" },
        { kind: "launch", label: "Spotify", path: "%APPDATA%\\Spotify\\Spotify.exe", process: "Spotify.exe", monitor: 1, placement: "maximize" },
        { kind: "page", label: "Tâches", route: "app:organisation:tasks" },
      ],
    },
    {
      name: "Chill", icon: "🛋️", color: "#8b5cf6",
      steps: [
        { kind: "close", process: "Code.exe" },
        { kind: "launch", label: "Spotify", path: "%APPDATA%\\Spotify\\Spotify.exe", process: "Spotify.exe", monitor: 1, placement: "left" },
        { kind: "launch", label: "Discord", path: "%LOCALAPPDATA%\\Discord\\Update.exe", args: "--processStart Discord.exe", process: "Discord.exe", monitor: 1, placement: "right" },
        { kind: "url", label: "YouTube", url: "https://www.youtube.com" },
      ],
    },
    {
      name: "Jeu + Spotify à 10 %", icon: "🎧", color: "#f59e0b",
      steps: [
        { kind: "audio_output", name: "casque" },
        { kind: "spotify", label: "Ma playlist de jeu", uri: "", volume: 10 },
        { kind: "launch", label: "Ton jeu (à choisir)", path: "steam://rungameid/730", process: "cs2.exe", monitor: 0, placement: "none" },
        { kind: "volume", process: "cs2.exe", level: 80 },
      ],
    },
    {
      name: "Jeu + Discord + Spotify", icon: "🎮", color: "#10b981",
      steps: [
        { kind: "launch", label: "Discord", path: "%LOCALAPPDATA%\\Discord\\Update.exe", args: "--processStart Discord.exe", process: "Discord.exe", monitor: 1, placement: "top" },
        { kind: "launch", label: "Spotify", path: "%APPDATA%\\Spotify\\Spotify.exe", process: "Spotify.exe", monitor: 1, placement: "bottom" },
        { kind: "wait", seconds: 2 },
        { kind: "launch", label: "Ton jeu (à choisir)", path: "steam://rungameid/730", process: "cs2.exe", monitor: 0, placement: "none" },
      ],
    },
  ];
}

export const newMood = (t?: Omit<Mood, "id">): Mood => ({
  id: uid(),
  ...(t ? structuredClone(t) : { name: "Nouveau setup", icon: "✨", color: "#4f8cff", steps: [] }),
});


// ---------- Images des bannières (carrousel de l'Accueil) ----------

/** Apps « outils » : on ne cherche pas d'image de jeu pour elles. */
const NOT_GAMES = /discord|spotify|chrome|edge|firefox|opera|brave|code|vibrance|obs|steam\.exe|epicgameslauncher|riotclient(?!services)|teams|slack|explorer|notepad|whatsapp|telegram|tracker/i;

interface Art { capsule: string; header: string; hero: string }
const ART_KEY = "data.setupArt";

/** Le « jeu » d'un setup : première étape de lancement qui n'est pas un outil. */
export function mainGame(m: Mood): MoodStep | undefined {
  return m.steps.find((s) => s.kind === "launch" && !NOT_GAMES.test(`${s.path ?? ""} ${s.process ?? ""} ${s.label ?? ""}`));
}

const steamArt = (id: string): Art => {
  const b = `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}`;
  return { capsule: `${b}/capsule_616x353.jpg`, header: `${b}/header.jpg`, hero: `${b}/library_hero.jpg` };
};

/** Nom lisible du jeu pour la recherche (label, sinon nom du processus). */
function gameName(s: MoodStep): string {
  const raw = s.label || (s.process ?? "").replace(/\.exe$/i, "") || (s.path ?? "").split(/[\\/]/).pop() || "";
  return raw.replace(/-Win64-Shipping|\(à choisir\)|ton jeu/gi, "").replace(/[_-]+/g, " ").trim();
}

/**
 * Image de la bannière d'un setup : celle choisie à la main, sinon la
 * jaquette Steam du jeu (lien steam://), sinon une recherche par nom dans
 * la boutique Steam (mémorisée). Renvoie null : bannière aux couleurs du setup.
 */
export async function setupArt(m: Mood): Promise<Art | null> {
  if (m.image) {
    const url = /^https?:/i.test(m.image) ? m.image : convertFileSrc(m.image);
    return { capsule: url, header: url, hero: url };
  }
  const game = mainGame(m);
  if (!game) return null;
  const steamId = (game.path ?? "").match(/steam:\/\/rungameid\/(\d+)/)?.[1];
  if (steamId) return steamArt(steamId);
  const name = gameName(game);
  if (!name) return null;
  const cache = load<Record<string, Art | null>>(ART_KEY, {});
  if (name in cache) return cache[name];
  const found = await invoke<{ capsule: string; header: string; hero: string } | null>("game_art", { term: name }).catch(() => undefined);
  if (found === undefined) return null; // hors ligne : on réessaiera plus tard
  cache[name] = found ? { capsule: found.capsule, header: found.header, hero: found.hero } : null;
  save(ART_KEY, cache);
  return cache[name];
}
