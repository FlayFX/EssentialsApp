/**
 * Réglages d'interface choisis par l'utilisateur (page « Personnaliser »).
 * Ils s'ajoutent au thème : le thème donne les couleurs, les réglages
 * donnent la disposition, les tailles, la transparence, les fonds…
 */

import { convertFileSrc } from "@tauri-apps/api/core";
import { load, save } from "./storage";

export type NavPosition = "float" | "left" | "right" | "top" | "bottom";
export type NavStyle = "full" | "icons" | "labels";

export interface UiSettings {
  nav: {
    position: NavPosition;
    style: NavStyle;
    /** Taille des boutons : 0.8 à 1.4. */
    size: number;
    /** Ordre des apps (les apps absentes de la liste vont à la fin). */
    order: string[];
    /** Apps installées mais masquées de la barre. */
    hidden: string[];
    showHome: boolean;
    showDesk: boolean;
    showSectionTitle: boolean;
    /** Boutons fixes de la barre. */
    showAllApps: boolean;
    showLibrary: boolean;
    showThemes: boolean;
  };
  /** Espacement général de l'interface. */
  density: "compact" | "normal" | "comfortable";
  /** Taille de toute l'interface : 0.8 à 1.4. */
  fontScale: number;
  /** Police (vide = celle du thème). */
  font: string;
  /** Arrondi des coins en px (null = celui du thème). */
  radius: number | null;
  /** Couleur d'accent (vide = celle du thème). */
  accent: string;
  modules: {
    /** Opacité du fond des modules : 0.2 à 1. */
    opacity: number;
    /** Flou derrière les modules en px. */
    blur: number;
    /** Espace entre les modules en px. */
    gap: number;
    /** Barre de titre des modules : toujours, au survol, jamais. */
    header: "show" | "hover" | "hide";
    border: boolean;
    shadow: boolean;
  };
  wallpaper: {
    /** Image perso (chemin sur le PC) pour l'Accueil et le Bureau. */
    home: string;
    desk: string;
    /** Assombrissement de l'image : 0 à 0.8. */
    dim: number;
    blur: number;
  };
  home: { greeting: boolean; title: string };
  /** Fenêtre en verre : fond flouté de Windows (Mica / Acrylique) ou simple transparence. */
  glass: { mode: "off" | "mica" | "acrylic" | "clear"; /** Opacité du fond de l'app : 0.1 à 1. */ opacity: number; /** Opacité des panneaux : 0.3 à 1. */ panels: number };
  animations: boolean;
  /** Page ouverte au lancement : "home", "desk" ou "app:<id>". */
  startPage: string;
  /** Installer les nouvelles versions automatiquement. */
  autoUpdate: boolean;
  /** App lancée depuis le code : vérifier les nouveautés (git) toutes les 30 min. */
  devCheck: boolean;
  /** … et les récupérer toutes seules. */
  devAutoPull: boolean;
  /** Pages web cachées mises en veille après N minutes (0 = jamais). */
  webSleep: number;
  /** Mode jeu automatique : l'app se fait oublier pendant un jeu en plein écran. */
  gameMode: boolean;
}

export const DEFAULT_SETTINGS: UiSettings = {
  nav: { position: "float", style: "full", size: 1, order: [], hidden: [], showHome: true, showDesk: true, showSectionTitle: true, showAllApps: true, showLibrary: true, showThemes: true },
  density: "normal",
  glass: { mode: "off", opacity: 0.55, panels: 0.8 },
  fontScale: 1,
  font: "",
  radius: null,
  accent: "",
  modules: { opacity: 0.88, blur: 10, gap: 7, header: "show", border: true, shadow: false },
  wallpaper: { home: "", desk: "", dim: 0.35, blur: 0 },
  home: { greeting: true, title: "" },
  animations: true,
  startPage: "home",
  autoUpdate: true,
  devCheck: true,
  devAutoPull: false,
  webSleep: 10,
  gameMode: true,
};

const KEY = "settings.ui";

/** Réapplique le thème (branché par themes.ts) quand une surcharge est retirée. */
let reapplyTheme = () => {};
export const registerThemeReapply = (fn: () => void) => (reapplyTheme = fn);

/** Fusion profonde avec les valeurs par défaut (réglages anciens ou partiels). */
function merge<T>(base: T, over: unknown): T {
  if (!over || typeof over !== "object" || Array.isArray(over)) return (over ?? base) as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === "object" && !Array.isArray(b) ? merge(b, v) : v;
  }
  return out as T;
}

export function getSettings(): UiSettings {
  return merge(DEFAULT_SETTINGS, load<unknown>(KEY, {}));
}

const listeners = new Set<(s: UiSettings) => void>();
export const onSettingsChanged = (fn: (s: UiSettings) => void) => listeners.add(fn);

export function setSettings(s: UiSettings) {
  save(KEY, s);
  reapplyTheme();
  applySettings(s);
  listeners.forEach((l) => l(s));
}

/** Modifie un réglage avec une fonction (ex. : updateSettings(s => s.nav.position = "top")). */
export function updateSettings(fn: (s: UiSettings) => void) {
  const s = getSettings();
  fn(s);
  setSettings(s);
}

export function resetSettings() {
  setSettings(structuredClone(DEFAULT_SETTINGS));
}

const DENSITY = { compact: 0.75, normal: 1, comfortable: 1.25 };

const imageUrl = (path: string) => {
  if (!path) return "";
  try {
    return `url("${convertFileSrc(path)}")`;
  } catch {
    return "";
  }
};

/** Applique les réglages à la fenêtre (variables CSS + classes sur <body>). */
export function applySettings(s: UiSettings = getSettings()) {
  const root = document.documentElement.style;
  document.body.style.setProperty("zoom", String(s.fontScale));
  root.setProperty("--space", String(DENSITY[s.density]));
  root.setProperty("--nav-size", String(s.nav.size));
  root.setProperty("--module-alpha", `${Math.round(s.modules.opacity * 100)}%`);
  root.setProperty("--module-blur", `${s.modules.blur}px`);
  root.setProperty("--module-gap", `${s.modules.gap}px`);
  root.setProperty("--wall-dim", String(s.wallpaper.dim));
  root.setProperty("--wall-blur", `${s.wallpaper.blur}px`);
  root.setProperty("--wall-home", imageUrl(s.wallpaper.home) || "none");
  root.setProperty("--wall-desk", imageUrl(s.wallpaper.desk) || "none");
  // Les surcharges du thème (accent, police, arrondi) sont posées après le thème.
  if (s.accent) root.setProperty("--accent", s.accent);
  if (s.font) root.setProperty("--font", s.font);
  if (s.radius !== null) root.setProperty("--radius", `${s.radius}px`);

  const b = document.body.classList;
  for (const p of ["float", "left", "right", "top", "bottom"]) b.toggle(`nav-${p}`, s.nav.position === p);
  for (const st of ["full", "icons", "labels"]) b.toggle(`nav-style-${st}`, s.nav.style === st);
  b.toggle("no-anim", !s.animations);
  b.toggle("mod-no-border", !s.modules.border);
  b.toggle("mod-shadow", s.modules.shadow);
  b.toggle("mod-header-hover", s.modules.header === "hover");
  b.toggle("mod-header-hide", s.modules.header === "hide");
  b.toggle("nav-no-section", !s.nav.showSectionTitle);
  b.toggle("has-wall-home", !!s.wallpaper.home);
  b.toggle("has-wall-desk", !!s.wallpaper.desk);
  b.toggle("glass", s.glass.mode !== "off");
  root.setProperty("--glass-alpha", `${Math.round(s.glass.opacity * 100)}%`);
  root.setProperty("--glass-panels", `${Math.round(s.glass.panels * 100)}%`);
}

/** Apps installées à afficher dans la barre, dans l'ordre choisi. */
export function navApps<T extends { id: string }>(installed: T[], s: UiSettings = getSettings()): T[] {
  const rank = (id: string) => {
    const i = s.nav.order.indexOf(id);
    return i === -1 ? 1e6 : i;
  };
  return installed.filter((a) => !s.nav.hidden.includes(a.id)).sort((a, b) => rank(a.id) - rank(b.id));
}
