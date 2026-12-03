/**
 * Visionnage : plateformes de streaming et sites ajoutés par l'utilisateur.
 * Tout s'ouvre dans l'app (connexion gardée). YouTube a sa propre app.
 */

import { esc } from "../../core/ui";
import { norm } from "./data";
import { I } from "./ui";

export interface Place {
  id: string;
  name: string;
  url: string;
  /** Lecture protégée (DRM) : afficher l'astuce « ouvre-la dans ton navigateur ». */
  drm?: boolean;
  color?: string;
}

export interface Platform extends Place {
  tagline: string;
  /** Logo dessiné en HTML / CSS (pas d'image distante). */
  mark: string;
  extra?: boolean;
  /** Recherche d'un titre sur la plateforme. */
  search?: (q: string) => string;
}

export const PLATFORMS: Platform[] = [
  {
    id: "netflix", name: "Netflix", url: "https://www.netflix.com/browse", drm: true, color: "#e50914", tagline: "Séries et films",
    mark: `<span class="mk-netflix">NETFLIX</span>`, search: (q) => `https://www.netflix.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: "disney", name: "Disney+", url: "https://www.disneyplus.com/", drm: true, color: "#0063e5", tagline: "Disney, Pixar, Marvel, Star Wars",
    mark: `<span class="mk-disney">Disney<b>+</b></span>`,
  },
  {
    id: "prime", name: "Prime Video", url: "https://www.primevideo.com/", drm: true, color: "#1a98ff", tagline: "Inclus avec Amazon Prime",
    mark: `<span class="mk-prime">prime video<i></i></span>`, search: (q) => `https://www.primevideo.com/search/?phrase=${encodeURIComponent(q)}`,
  },
  {
    id: "canal", name: "Canal+", url: "https://www.canalplus.com/", drm: true, color: "#111", tagline: "Cinéma, séries, sport", extra: true,
    mark: `<span class="mk-canal">CANAL<b>+</b></span>`,
  },
  {
    id: "hbomax", name: "HBO Max", url: "https://play.hbomax.com/", drm: true, color: "#002be7", tagline: "HBO, Warner Bros., DC", extra: true,
    mark: `<span class="mk-max"><small>HBO</small>max</span>`,
  },
  {
    id: "crunchyroll", name: "Crunchyroll", url: "https://www.crunchyroll.com/fr/", drm: true, color: "#f47521", tagline: "Animés en simulcast", extra: true,
    mark: `<span class="mk-crunchy"><i></i>crunchyroll</span>`,
  },
  {
    id: "appletv", name: "Apple TV", url: "https://tv.apple.com/fr", drm: true, color: "#111", tagline: "Séries et films Apple Originals", extra: true,
    mark: `<span class="mk-apple"><svg width="26" height="30" viewBox="0 0 17 20" aria-hidden="true"><path fill="currentColor" d="M14.1 10.6c0-2.6 2.1-3.8 2.2-3.9c-1.2-1.8-3.1-2-3.7-2c-1.6-.2-3.1.9-3.9.9s-2-.9-3.4-.9C3.6 4.8 1.9 5.8 1 7.5c-1.9 3.2-.5 8 1.3 10.6c.9 1.3 2 2.7 3.3 2.6c1.3-.1 1.8-.8 3.4-.8s2 .8 3.4.8s2.3-1.3 3.2-2.6c1-1.5 1.4-2.9 1.4-3c0 0-2.8-1.1-2.9-4.5zM11.5 3c.7-.9 1.2-2 1.1-3.2c-1 0-2.3.7-3 1.6c-.7.8-1.2 2-1.1 3.1c1.2.1 2.3-.6 3-1.5z"/></svg>tv</span>`,
  },
];

export interface Site { id: string; name: string; url: string }

export const SITE_SUGGESTIONS: { name: string; url: string }[] = [
  { name: "ARTE", url: "https://www.arte.tv/fr/" },
  { name: "france.tv", url: "https://www.france.tv/" },
  { name: "TF1+", url: "https://www.tf1.fr/" },
  { name: "M6+", url: "https://www.m6.fr/" },
  { name: "Twitch", url: "https://www.twitch.tv/" },
  { name: "Plex", url: "https://app.plex.tv/" },
  { name: "Molotov", url: "https://app.molotov.tv/" },
  { name: "Pluto TV", url: "https://pluto.tv/fr" },
];

export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

export const favicon = (url: string) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostOf(url))}&sz=128`;

/** Adresse saisie → adresse complète valide (https:// ajouté si besoin), ou null. */
export function cleanUrl(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    return u.hostname.includes(".") || u.hostname === "localhost" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function platformTile(pl: Platform): string {
  return `<button class="vn-brand br-${pl.id}" data-place="${pl.id}" data-q="${esc(norm(`${pl.name} ${pl.tagline}`))}" aria-label="Ouvrir ${esc(pl.name)}">
    <span class="vn-brand-glow"></span>
    <span class="vn-brand-mark">${pl.mark}</span>
    <span class="vn-brand-tag">${esc(pl.tagline)}</span>
  </button>`;
}

/** Tuile « YouTube » parmi les plateformes : ouvre l'app YouTube. */
export function youtubeTile(): string {
  return `<button class="vn-brand br-youtube" data-ytapp data-q="${esc(norm("youtube videos chaines abonnements tendances"))}" aria-label="Ouvrir l'app YouTube">
    <span class="vn-brand-glow"></span>
    <span class="vn-brand-mark"><span class="mk-youtube">${I.youtube(34)}YouTube</span></span>
    <span class="vn-brand-tag">Ouvrir l'app YouTube</span>
    <span class="vn-brand-arrow" aria-hidden="true">${I.right(16)}</span>
  </button>`;
}

export function siteTile(s: Site): string {
  const fav = favicon(s.url);
  return `<div class="vn-site" data-q="${esc(norm(`${s.name} ${hostOf(s.url)}`))}">
    <button class="vn-site-open" data-site="${esc(s.id)}" aria-label="Ouvrir ${esc(s.name)}">
      <span class="vn-site-bg" style="background-image:url('${esc(fav)}')"></span>
      <span class="vn-site-letter">${esc((s.name.trim()[0] ?? "?").toUpperCase())}</span>
      <img class="vn-site-fav" src="${esc(fav)}" alt="" draggable="false" referrerpolicy="no-referrer"/>
      <span class="vn-site-name">${esc(s.name)}</span>
      <span class="vn-site-host">${esc(hostOf(s.url))}</span>
    </button>
    <button class="vn-site-edit" data-edit="${esc(s.id)}" title="Modifier">${I.edit(15)}</button>
  </div>`;
}

export const addSiteTile = () => `<button class="vn-site-add" data-add-site>
  <span class="vn-site-plus">${I.plus(30)}</span>
  <strong>Ajouter un site</strong>
  <small>ARTE, france.tv, Twitch, Plex…</small>
</button>`;
