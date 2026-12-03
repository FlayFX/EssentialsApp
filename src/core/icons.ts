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
  refresh: "M20 11a8 8 0 0 0-14.6-4.5M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5M20 20v-4h-4",
  carousel: "M7 5h10v14H7zM3 7v10M21 7v10",
  chevl: "M15 6l-6 6 6 6",
  chevr: "M9 6l6 6-6 6",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  close: "M6 6l12 12M18 6L6 18",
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
