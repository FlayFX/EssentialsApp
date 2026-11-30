import type { WidgetItem } from "../pages/board";

/** Disposition de l'Accueil à la première ouverture. */
export const HOME_DEFAULTS: Omit<WidgetItem, "id">[] = [
  { module: "mood-launcher", x: 0, y: 0, w: 12, h: 3 },
  { module: "spotify-player", x: 6, y: 3, w: 3, h: 5 },
  { module: "notes", x: 9, y: 3, w: 3, h: 2 },
  { module: "explorer", x: 0, y: 3, w: 6, h: 3 },
  { module: "audio-mixer", x: 9, y: 5, w: 3, h: 3 },
  { module: "spotify-library", x: 0, y: 8, w: 9, h: 3 },
  { module: "audio-output", x: 9, y: 8, w: 3, h: 3 },
];
