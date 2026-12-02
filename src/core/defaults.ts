import type { WidgetItem } from "../pages/board";

/** Disposition de l'Accueil à la première ouverture. */
export const HOME_DEFAULTS: Omit<WidgetItem, "id">[] = [
  { module: "games-carousel", x: 0, y: 0, w: 12, h: 4 },
  { module: "spotify-player", x: 6, y: 4, w: 3, h: 5 },
  { module: "notes", x: 9, y: 4, w: 3, h: 2 },
  { module: "explorer", x: 0, y: 4, w: 6, h: 3 },
  { module: "audio-mixer", x: 9, y: 6, w: 3, h: 3 },
  { module: "spotify-library", x: 0, y: 9, w: 9, h: 3 },
  { module: "audio-output", x: 9, y: 9, w: 3, h: 3 },
];

/** Pages d'accueil toutes prêtes (Personnaliser › Page d'accueil). */
export const HOME_PRESETS: { id: string; name: string; desc: string; items: Omit<WidgetItem, "id">[] }[] = [
  {
    id: "musique", name: "Musique au centre", desc: "Spotify au milieu, l'heure et la Maintenance PC à gauche, pense-bête à droite, son en bas",
    items: [
      { module: "clock", x: 0, y: 0, w: 3, h: 2 },
      { module: "system", x: 0, y: 2, w: 3, h: 3 },
      { module: "spotify-player", x: 3, y: 0, w: 6, h: 5 },
      { module: "notes", x: 9, y: 0, w: 3, h: 5 },
      { module: "audio-mixer", x: 0, y: 5, w: 8, h: 3 },
      { module: "audio-output", x: 8, y: 5, w: 4, h: 3 },
    ],
  },
  {
    id: "gaming", name: "Gaming", desc: "Tes jeux en grand, la musique, l'état du PC et le son",
    items: [
      { module: "games-carousel", x: 0, y: 0, w: 12, h: 4 },
      { module: "spotify-player", x: 0, y: 4, w: 4, h: 4 },
      { module: "system", x: 4, y: 4, w: 4, h: 4 },
      { module: "audio-mixer", x: 8, y: 4, w: 4, h: 4 },
    ],
  },
  {
    id: "minimal", name: "Minimaliste", desc: "L'heure, la musique et un pense-bête, au centre, rien d'autre",
    items: [
      { module: "clock", x: 3, y: 0, w: 6, h: 2 },
      { module: "spotify-player", x: 3, y: 2, w: 6, h: 4 },
      { module: "notes", x: 3, y: 6, w: 6, h: 2 },
    ],
  },
  {
    id: "travail", name: "Travail", desc: "Tâches, agenda, fichiers récents et pense-bête",
    items: [
      { module: "clock", x: 0, y: 0, w: 3, h: 2 },
      { module: "tasks", x: 0, y: 2, w: 3, h: 4 },
      { module: "explorer", x: 3, y: 0, w: 6, h: 4 },
      { module: "notes", x: 9, y: 0, w: 3, h: 3 },
      { module: "calendar", x: 9, y: 3, w: 3, h: 3 },
      { module: "spotify-player", x: 3, y: 4, w: 6, h: 2 },
    ],
  },
  { id: "complet", name: "Tout-en-un", desc: "Jeux, fichiers, musique, pense-bête, son et playlists", items: HOME_DEFAULTS },
];
