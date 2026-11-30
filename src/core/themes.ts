/**
 * Thèmes : ceux du dossier `themes/` (open source, ajoutés par pull request)
 * plus ceux créés ou importés par l'utilisateur dans l'app.
 */

import { applySettings, registerThemeReapply } from "./settings";
import { load, save } from "./storage";
import type { ThemeDefinition } from "./types";

const files = import.meta.glob<{ default: ThemeDefinition }>("../../themes/*.json", { eager: true });

export const BUILTIN_THEMES: ThemeDefinition[] = Object.entries(files)
  .filter(([path]) => !path.endsWith("theme.schema.json"))
  .map(([, m]) => m.default);

const CUSTOM_KEY = "themes.custom";
const CURRENT_KEY = "themes.current";
const DEFAULT_ID = "sombre";

export function customThemes(): ThemeDefinition[] {
  return load<ThemeDefinition[]>(CUSTOM_KEY, []);
}

export function allThemes(): ThemeDefinition[] {
  return [...BUILTIN_THEMES, ...customThemes()];
}

export function isBuiltin(id: string): boolean {
  return BUILTIN_THEMES.some((t) => t.id === id);
}

export function getTheme(id: string): ThemeDefinition {
  return (
    allThemes().find((t) => t.id === id) ??
    BUILTIN_THEMES.find((t) => t.id === DEFAULT_ID) ??
    BUILTIN_THEMES[0]
  );
}

export function currentTheme(): ThemeDefinition {
  return getTheme(load(CURRENT_KEY, DEFAULT_ID));
}

type RequiredColor = Exclude<keyof ThemeDefinition["colors"], OptionalColor>;
type OptionalColor = "bar" | "barText" | "barMuted" | "barChip" | "player" | "playerText" | "playerMuted" | "playerChip" | "note" | "noteText" | "chip";

/** Couleurs facultatives d'un thème (sinon déduites dans styles.css). */
const OPTIONAL_VARS: Record<OptionalColor, string> = {
  bar: "--bar",
  barText: "--bar-text",
  barMuted: "--bar-muted",
  barChip: "--bar-chip",
  player: "--player",
  playerText: "--player-text",
  playerMuted: "--player-muted",
  playerChip: "--player-chip",
  note: "--note",
  noteText: "--note-text",
  chip: "--chip",
};

const COLOR_VARS: Record<RequiredColor, string> = {
  bg: "--bg",
  sidebar: "--sidebar",
  surface: "--surface",
  border: "--border",
  text: "--text",
  muted: "--muted",
  accent: "--accent",
  accentText: "--accent-text",
  ok: "--ok",
  warn: "--warn",
  danger: "--danger",
};

/** Applique un thème à la fenêtre (sans l'enregistrer, utile pour l'aperçu). */
export function applyTheme(t: ThemeDefinition): void {
  const root = document.documentElement.style;
  for (const [key, cssVar] of Object.entries(COLOR_VARS)) {
    root.setProperty(cssVar, t.colors[key as RequiredColor]);
  }
  for (const [key, cssVar] of Object.entries(OPTIONAL_VARS)) {
    const v = t.colors[key as OptionalColor];
    if (v) root.setProperty(cssVar, v);
    else root.removeProperty(cssVar);
  }
  root.setProperty("--radius", `${t.radius}px`);
  root.setProperty("--font", t.font || `"Segoe UI", system-ui, -apple-system, Roboto, sans-serif`);
  root.setProperty("--wallpaper", t.wallpaper || t.colors.bg);
  document.documentElement.dataset.mode = t.mode;
  // Les réglages de l'utilisateur (accent, police, arrondi…) passent après le thème.
  applySettings();
}

registerThemeReapply(() => applyTheme(currentTheme()));

export function setCurrentTheme(id: string): void {
  save(CURRENT_KEY, id);
  applyTheme(getTheme(id));
}

export function saveCustomTheme(t: ThemeDefinition): void {
  const list = customThemes().filter((x) => x.id !== t.id);
  save(CUSTOM_KEY, [...list, t]);
}

export function deleteCustomTheme(id: string): void {
  save(CUSTOM_KEY, customThemes().filter((x) => x.id !== id));
  if (load(CURRENT_KEY, DEFAULT_ID) === id) setCurrentTheme(DEFAULT_ID);
}

/** Vérifie qu'un objet importé est un thème valide ; renvoie un message d'erreur sinon. */
export function validateTheme(t: unknown): string | null {
  if (!t || typeof t !== "object") return "Le fichier n'est pas un objet JSON.";
  const th = t as Partial<ThemeDefinition>;
  for (const k of ["id", "name", "author", "version"] as const) {
    if (typeof th[k] !== "string" || !th[k]) return `Champ « ${k} » manquant.`;
  }
  if (!/^[a-z0-9-]+$/.test(th.id!)) return "L'id doit contenir seulement a-z, 0-9 et des tirets.";
  if (th.mode !== "dark" && th.mode !== "light") return "« mode » doit être dark ou light.";
  if (typeof th.radius !== "number") return "« radius » doit être un nombre.";
  if (!th.colors) return "« colors » manquant.";
  for (const k of Object.keys(COLOR_VARS)) {
    const v = (th.colors as Record<string, unknown>)[k];
    if (typeof v !== "string" || !CSS.supports("color", v)) return `Couleur « ${k} » invalide.`;
  }
  for (const k of Object.keys(OPTIONAL_VARS)) {
    const v = (th.colors as Record<string, unknown>)[k];
    if (v !== undefined && (typeof v !== "string" || !CSS.supports("color", v))) return `Couleur « ${k} » invalide.`;
  }
  // Pas d'url() : un thème ne doit pas pouvoir charger de ressource externe.
  const text = JSON.stringify(t);
  if (/url\s*\(/i.test(text)) return "Les url() ne sont pas autorisées dans un thème.";
  return null;
}
