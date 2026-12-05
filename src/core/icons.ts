/**
 * Icônes au trait (24 × 24) utilisées par la navigation et la recherche.
 * Elles prennent la couleur du texte (currentColor), donc celle du thème.
 * Une app ou un module sans icône ici garde son emoji.
 */

const PATHS: Record<string, string> = {
  home: "M3 11l9-8 9 8M5 10v10h14V10",
  desk: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  library: "M12 5v14M5 12h14",
  themes: "M12 3a9 9 0 1 0 0 18a3 3 0 0 0 0-6a3 3 0 0 1 0-6h4a5 5 0 0 0-4-6zM7.5 10.5h.01M9.5 7h.01",
  customize: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4",
  search: "M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M21 21l-5-5",
  allapps: "M5 4h3v3H5zM10.5 4h3v3h-3zM16 4h3v3h-3zM5 10.5h3v3H5zM10.5 10.5h3v3h-3zM16 10.5h3v3h-3zM5 17h3v3H5zM10.5 17h3v3h-3zM16 17h3v3h-3z",
  volhigh: "M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19.5 5.5a9 9 0 0 1 0 13",
  vollow: "M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7",
  volmute: "M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6",
  settings: "M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3a1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8a1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5a1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  systeme: "M3 12h4l3-8 4 16 3-8h4",
  fichiers: "M3 6h6l2 2h10v11H3z",
  organisation: "M4 5h16v15H4zM4 9h16M8 3v4M16 3v4",
  gaming: "M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8",
  claude: "M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4",
  navigateur: "M3 4h8v7H3zM13 4h8v7h-8zM3 13h8v7H3zM13 13h8v7h-8z",
  telephone: "M7 2h10v20H7zM11 18h2",
  discord: "M4 5h16v11H9l-5 4z",
  social: "M18 8a3 3 0 1 0 0-6a3 3 0 0 0 0 6M6 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6M18 22a3 3 0 1 0 0-6a3 3 0 0 0 0 6M8.6 13.5l6.8 4M15.4 6.5l-6.8 4",
  spotify: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0a3 3 0 1 1 6 0M20 16a3 3 0 1 1-6 0a3 3 0 1 1 6 0",
  split: "M3 4h18v16H3zM12 4v16",
  captures: "M4 7h4l2-2h4l2 2h4v12H4zM12 10a3 3 0 1 0 0 6a3 3 0 1 0 0-6",
  photo: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  montage: "M4 5h16v14H4zM4 9h16M4 15h16M8 5v4M12 5v4M16 5v4M8 15v4M12 15v4M16 15v4",
  downloader: "M12 4v11M7 10l5 5 5-5M5 20h14",
  recorder: "M3 6h13v12H3zM16 10l5-3v10l-5-3",
  visionnage: "M3 5h18v12H3zM8 21h8M10 8.5l5 3-5 3z",
  youtube: "M6.5 5h11A3.5 3.5 0 0 1 21 8.5v7a3.5 3.5 0 0 1-3.5 3.5h-11A3.5 3.5 0 0 1 3 15.5v-7A3.5 3.5 0 0 1 6.5 5zM10 9l5 3-5 3z",
  pip: "M3 5h18v14H3zM12 12h7v5h-7z",
  "mood-auto": "M13 2L4 14h7l-1 8 9-12h-7z",
  jeux: "M7 7h10a5 5 0 0 1 4.9 6l-.8 3.6a2.5 2.5 0 0 1-4.3 1.1L14.5 15h-5l-2.3 2.7a2.5 2.5 0 0 1-4.3-1.1L2.1 13A5 5 0 0 1 7 7zM8 10v4M6 12h4M15.5 11.5h.01M18 13.5h.01",
  bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z",
  grid: "M4 4h6v7H4zM14 4h6v7h-6zM4 14h6v7H4zM14 14h6v7h-6z",
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  plus: "M12 5v14M5 12h14",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6",
  eyeoff: "M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-2.6 3.2M6.6 6.6C4.3 8.1 3 12 3 12s4 6 9 6a9 9 0 0 0 4.4-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2",
  filter: "M3 5h18M6 12h12M10 19h4",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  heart: "M12 20s-7-4.4-9.2-9A5 5 0 0 1 12 6a5 5 0 0 1 9.2 5c-2.2 4.6-9.2 9-9.2 9z",
  shuffle: "M3 7h3.5c2 0 3.2 1 4.4 2.7l2.2 3.6c1.2 1.7 2.4 2.7 4.4 2.7H21M18 13l3 3-3 3M3 17h3.5c1.3 0 2.2-.4 3-1.1M13.6 8.1c.8-.7 1.7-1.1 3-1.1H21M18 4l3 3-3 3",
  repeat: "M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4",
  repeat1: "M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4M11 10l1.5-1v6",
  lyrics: "M4 6h10M4 10h10M4 14h6M17 5v10.5a2.5 2.5 0 1 1-2-2.45",
  clock: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  shrink: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  refresh: "M20 11a8 8 0 0 0-14.6-4.5M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5M20 20v-4h-4",
  carousel: "M7 5h10v14H7zM3 7v10M21 7v10",
  chevl: "M15 6l-6 6 6 6",
  chevr: "M9 6l6 6-6 6",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  close: "M6 6l12 12M18 6L6 18",
  dessin: "M18.4 2.6a2 2 0 0 1 3 3L12 15l-3-3zM9 12c-2.5 0-4.5 2-4.5 4.5c0 1.5-1 2.5-2.5 3c1 .8 2.5 1.5 4 1.5c3 0 5.5-2.5 5.5-5.5",
  sketch: "M18.4 2.6a2 2 0 0 1 3 3L12 15l-3-3zM9 12c-2.5 0-4.5 2-4.5 4.5c0 1.5-1 2.5-2.5 3c1 .8 2.5 1.5 4 1.5c3 0 5.5-2.5 5.5-5.5",
  "sk-select": "M5 3l6.5 17 2.4-7.1L21 10.5z",
  "sk-hand": "M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5M14 10.5V5.5a1.5 1.5 0 0 1 3 0V12M17 9.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-5-2.7L4.2 14.5a1.5 1.5 0 0 1 2.4-1.8L8 14",
  "sk-pen": "M12 19l7-7 3 3-7 7zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18zM2 2l7.6 7.6M11 11a2 2 0 1 0 0-4a2 2 0 0 0 0 4",
  "sk-pencil": "M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5zM15 5l4 4",
  "sk-marker": "M9 11l-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4",
  "sk-eraser": "M7 21l-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21M22 21H7M5 11l9 9",
  "sk-shapes": "M3 3h8v8H3zM13 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M7 14l4 7H3z",
  "sk-text": "M5 6V4h14v2M12 4v16M9 20h6",
  "sk-note": "M5 4h14v10l-6 6H5zM13 20v-6h6",
  "sk-fill": "M19 11L11 3 2.4 11.6a2 2 0 0 0 0 2.8l5.2 5.2a2 2 0 0 0 2.8 0zM5 2l5 5M2 13h15M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4c.3 1.6 2 2.4 2 4",
  "sk-picker": "M2 22l1-1h3l9-9M3 21v-3l9-9M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3z",
  "sk-rect": "M4 6h16v12H4z",
  "sk-ellipse": "M3 12a9 7 0 1 0 18 0a9 7 0 1 0-18 0",
  "sk-line": "M5 19L19 5",
  "sk-arrow": "M5 19L19 5M10 5h9v9",
  "sk-triangle": "M12 4l9 16H3z",
  undo: "M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  redo: "M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13",
  share: "M12 15V3M7 8l5-5 5 5M5 13v7h14v-7",
  minus: "M5 12h14",
  copy: "M8 8h12v12H8zM4 16V4h12",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  stylus: "M15.5 4.5l4 4L9 19l-5 1 1-5zM13.5 6.5l4 4M4 20l2-2",
  pc: "M3 5h18v11H3zM8 20h8M12 16v4",
  documents: "M6 3h9l4 4v14H6zM14 3v5h5",
  pictures: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4",
  videos: "M3 6h13v12H3zM16 10l5-3v10l-5-3",
  music: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0a3 3 0 1 1 6 0M20 16a3 3 0 1 1-6 0a3 3 0 1 1 6 0",
  recent: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18",
  prev: "M18 6L9 12l9 6zM6 6h2v12H6z",
  next: "M6 6l9 6-9 6zM16 6h2v12h-2z",
  play: "M7 4l13 8-13 8z",
  pause: "M7 5h4v14H7zM13 5h4v14h-4z",
};

/** Ces icônes sont pleines (lecteur), les autres au trait. */
const FILLED = new Set(["prev", "next", "play", "pause"]);

export const hasIcon = (id: string) => id in PATHS;

/** SVG de l'icône `id`, ou `fallback` (souvent l'emoji de l'app) si elle n'existe pas. */
export function icon(id: string, size = 20, fallback = ""): string {
  const d = PATHS[id];
  if (!d) return fallback;
  const paint = FILLED.has(id)
    ? `fill="currentColor"`
    : `fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"`;
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" ${paint} aria-hidden="true"><path d="${d}"/></svg>`;
}
