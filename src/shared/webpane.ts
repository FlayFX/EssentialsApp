/**
 * Page web intégrée dans n'importe quel conteneur (vue complète, widget de
 * l'accueil, moitié d'écran partagé…).
 *
 * Une webview native (commandes web_*) est posée exactement au-dessus de
 * l'élément HTML et suit sa position. Elle se masque toute seule quand
 * l'élément n'est pas entièrement visible : défilement, mode édition de la
 * grille, fenêtre modale ouverte, changement de page.
 *
 * Création paresseuse : la webview n'existe qu'à partir du premier affichage
 * réel de l'élément. Une page cachée depuis longtemps est mise en veille par
 * le cœur natif (web.rs) puis recréée à la même adresse quand elle revient :
 * rien à faire ici.
 */

import { isGaming } from "../core/gamemode";
import type { ModuleContext } from "../core/types";

export interface WebPane {
  id: string;
  navigate(url: string): Promise<void>;
  reload(): Promise<void>;
  back(): Promise<void>;
  currentUrl(): Promise<string | null>;
  setZoom(z: number): Promise<void>;
  /** Arrête le suivi et masque la page (elle reste en mémoire pour revenir vite). */
  detach(): void;
  /** Ferme la page pour de bon (libère la mémoire ; les connexions restent). */
  close(): void;
}

/** Pages déjà créées, gardées en vie entre deux affichages. */
const opened = new Map<string, { url: string }>();

/** Zone visible de l'élément, en tenant compte des conteneurs qui défilent. */
function visibleRect(el: HTMLElement): DOMRect | null {
  if (!el.isConnected) return null;
  if (el.closest(".editing")) return null;
  if (document.querySelector(".modal-backdrop, .lightbox")) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 30 || r.height < 30) return null;
  let top = 0, left = 0, right = window.innerWidth, bottom = window.innerHeight;
  for (let p = el.parentElement; p; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.display === "none" || cs.visibility === "hidden") return null;
    if (/(auto|scroll|hidden)/.test(cs.overflowY + cs.overflowX)) {
      const pr = p.getBoundingClientRect();
      top = Math.max(top, pr.top);
      left = Math.max(left, pr.left);
      right = Math.min(right, pr.right);
      bottom = Math.min(bottom, pr.bottom);
    }
  }
  // Barre d'onglets collante d'une app : rien ne doit passer dessous.
  const tabs = document.querySelector(".app-tabs");
  if (tabs) top = Math.max(top, tabs.getBoundingClientRect().bottom);
  const fully = r.top >= top - 1 && r.left >= left - 1 && r.bottom <= bottom + 1 && r.right <= right + 1;
  return fully ? r : null;
}

export function mountWebPane(
  el: HTMLElement,
  ctx: ModuleContext,
  opts: { id: string; url: string; mobile?: boolean },
): WebPane {
  const id = opts.id.replace(/[^a-zA-Z0-9-]/g, "-").slice(0, 40);
  // Sur le Bureau Windows (fenêtre transparente), les pages web ne peuvent
  // pas s'afficher : un bouton les ouvre dans l'app.
  if (document.body.classList.contains("layer")) {
    el.classList.add("webpane");
    el.innerHTML = `<button class="btn secondary small">Ouvrir dans l'app ↗</button>`;
    el.querySelector("button")!.onclick = () => ctx.openModule(ctx.moduleId);
    const noop = async () => {};
    return { id, navigate: noop, reload: noop, back: noop, currentUrl: async () => opts.url, setZoom: noop, detach: () => {}, close: () => {} };
  }
  let url = opts.url;
  let shown = false;
  let last = "";
  let busy = false;
  let alive = true;

  el.classList.add("webpane");
  if (!el.innerHTML) el.innerHTML = `<span class="muted">Chargement…</span>`;

  async function sync() {
    // Mode jeu : le cœur natif garde les pages cachées, on arrête de les suivre.
    if (!alive || busy || isGaming()) return;
    busy = true;
    try {
      const r = visibleRect(el);
      if (!r) {
        if (shown) {
          shown = false;
          await ctx.invoke("web_visible", { ids: [id], visible: false });
        }
        return;
      }
      const args = { id, x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
      const key = JSON.stringify(args);
      if (!opened.has(id)) {
        await ctx.invoke("web_open", { ...args, url, mobile: !!opts.mobile });
        opened.set(id, { url });
        last = key;
        shown = true;
        return;
      }
      if (key !== last) {
        last = key;
        await ctx.invoke("web_bounds", args);
      }
      if (!shown) {
        shown = true;
        await ctx.invoke("web_visible", { ids: [id], visible: true });
      }
    } catch (e) {
      el.innerHTML = `<p class="error">${String(e)}</p>`;
    } finally {
      busy = false;
    }
  }

  const timer = setInterval(sync, 200);
  const onScroll = () => void sync();
  document.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onScroll);
  const onRemoved = (e: Event) => {
    if (id.endsWith((e as CustomEvent<string>).detail)) {
      ctx.invoke("web_close", { ids: [id] }).catch(() => {});
      opened.delete(id);
    }
  };
  window.addEventListener("widget-removed", onRemoved);
  sync();

  function stop() {
    alive = false;
    clearInterval(timer);
    document.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", onScroll);
    window.removeEventListener("widget-removed", onRemoved);
  }

  return {
    id,
    async navigate(next: string) {
      url = next;
      if (opened.has(id)) {
        const r = el.getBoundingClientRect();
        await ctx.invoke("web_open", { id, url, x: r.left, y: r.top, width: r.width, height: r.height, mobile: !!opts.mobile });
      } else {
        await sync();
      }
    },
    reload: () => ctx.invoke("web_reload", { ids: [id] }),
    back: () => ctx.invoke("web_back", { id }),
    currentUrl: () => ctx.invoke<string | null>("web_url", { id }),
    setZoom: (z) => ctx.invoke("web_zoom", { id, zoom: z }),
    detach() {
      stop();
      ctx.invoke("web_visible", { ids: [id], visible: false }).catch(() => {});
    },
    close() {
      stop();
      opened.delete(id);
      ctx.invoke("web_close", { ids: [id] }).catch(() => {});
    },
  };
}
