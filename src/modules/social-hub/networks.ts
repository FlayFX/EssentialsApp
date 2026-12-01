/** Réseaux sociaux proposés dans l'app Social (un onglet chacun). */

import { LOGOS } from "./logos";

export interface Network {
  id: string;
  name: string;
  /** Page d'accueil (version ordinateur). */
  url: string;
  /** Page d'accueil en version mobile, si différente. */
  mobileUrl?: string;
  /** Couleur de la marque. */
  color: string;
  /** Fond du logo s'il diffère de la couleur (dégradé Instagram…). */
  bg?: string;
  /** Texte sombre sur la couleur de la marque (Snapchat). */
  dark?: boolean;
  /** Propose « Version mobile » (mise en page iPhone) dans l'onglet. */
  mobileToggle?: boolean;
  /** Version mobile par défaut dans les petits widgets de l'accueil. */
  mobileInWidget?: boolean;
}

export const NETWORKS: Network[] = [
  { id: "instagram", name: "Instagram", url: "https://www.instagram.com/", color: "#e1306c", bg: "radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%, #d6249f 60%, #285aeb 90%)", mobileToggle: true, mobileInWidget: true },
  { id: "tiktok", name: "TikTok", url: "https://www.tiktok.com/", color: "#fe2c55", bg: "#010101", mobileToggle: true, mobileInWidget: true },
  { id: "whatsapp", name: "WhatsApp", url: "https://web.whatsapp.com/", color: "#25d366" },
  { id: "discord", name: "Discord", url: "https://discord.com/app", color: "#5865f2" },
  { id: "messenger", name: "Messenger", url: "https://www.messenger.com/", color: "#0084ff", bg: "radial-gradient(circle at 20% 100%, #0099ff 0%, #a033ff 60%, #ff5280 90%, #ff7061 100%)" },
  { id: "snapchat", name: "Snapchat", url: "https://web.snapchat.com/", color: "#fffc00", dark: true, mobileToggle: true },
  { id: "x", name: "X", url: "https://x.com/home", color: "#000000", mobileInWidget: true },
  { id: "facebook", name: "Facebook", url: "https://www.facebook.com/", mobileUrl: "https://m.facebook.com/", color: "#1877f2", mobileInWidget: true },
  { id: "threads", name: "Threads", url: "https://www.threads.com/", color: "#000000", mobileInWidget: true },
  { id: "bluesky", name: "Bluesky", url: "https://bsky.app/", color: "#1185fe", mobileInWidget: true },
  { id: "reddit", name: "Reddit", url: "https://www.reddit.com/", color: "#ff4500", mobileInWidget: true },
  { id: "linkedin", name: "LinkedIn", url: "https://www.linkedin.com/feed/", color: "#0a66c2" },
  { id: "telegram", name: "Telegram", url: "https://web.telegram.org/a/", color: "#26a5e4" },
];

/** Onglets ouverts au premier lancement. */
export const DEFAULT_TABS = ["whatsapp", "instagram", "tiktok", "discord"];

export const network = (id: string) => NETWORKS.find((n) => n.id === id);

/** Logo officiel (une couleur, `currentColor`). */
export function logo(id: string, size = 16): string {
  const d = LOGOS[id];
  if (!d) return "";
  return `<svg class="sb-logo" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
}

/** Logo blanc sur une pastille aux couleurs de la marque (favicon). */
export function badgeLogo(n: Network, size = 16): string {
  return `<span class="sb-fav${n.dark ? " dark" : ""}" style="--brand:${n.bg ?? n.color};--s:${size}px">${logo(n.id, Math.round(size * 0.62))}</span>`;
}

/** Nombre de non-lus d'après le titre de la page : « (3) WhatsApp », « Telegram (12) »… */
export function unreadFromTitle(title: string | null | undefined): string {
  const m = title?.match(/\((\d{1,4}\+?)\)/);
  if (!m) return "";
  const n = parseInt(m[1], 10);
  return n > 99 ? "99+" : m[1];
}
