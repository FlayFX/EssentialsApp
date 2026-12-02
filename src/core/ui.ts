/** Petits utilitaires d'interface partagés par l'app et les modules. */

import { isGaming } from "./gamemode";

export function esc(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

export function fmtBytes(n: number): string {
  const units = ["o", "Ko", "Mo", "Go", "To"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function fmtUptime(s: number): string {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d} j ${h} h` : `${h} h ${m} min`;
}

export function fmtDate(secs: number): string {
  return new Date(secs * 1000).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function toast(msg: string, error = false): void {
  let box = document.getElementById("toasts");
  if (!box) {
    box = document.createElement("div");
    box.id = "toasts";
    document.body.appendChild(box);
  }
  const el = document.createElement("div");
  el.className = `toast${error ? " error" : ""}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

export function pageHeader(title: string, subtitle: string, actions = ""): string {
  return `<header class="page-header">
    <div><h1>${title}</h1><p>${subtitle}</p></div>
    <div class="header-actions">${actions}</div>
  </header>`;
}

export function meter(pct: number): string {
  const p = Math.max(0, Math.min(100, pct));
  const level = p > 90 ? "high" : p > 70 ? "mid" : "";
  return `<div class="meter ${level}"><div style="width:${p.toFixed(0)}%"></div></div>`;
}

/** Fenêtre modale simple. Renvoie l'élément de contenu et une fonction de fermeture. */
export function modal(title: string, body: string): { el: HTMLElement; close: () => void } {
  const wrap = document.createElement("div");
  wrap.className = "modal-backdrop";
  wrap.innerHTML = `<div class="modal" role="dialog" aria-label="${esc(title)}">
    <header><h2>${esc(title)}</h2><button class="icon-btn" data-close title="Fermer">×</button></header>
    <div class="modal-body">${body}</div>
  </div>`;
  // Échap ferme la fenêtre du dessus (et seulement elle).
  const onKey = (e: KeyboardEvent) => {
    if (!wrap.isConnected) return document.removeEventListener("keydown", onKey);
    if (e.key !== "Escape" || [...document.querySelectorAll(".modal-backdrop")].pop() !== wrap) return;
    e.stopPropagation();
    close();
  };
  const close = () => {
    wrap.remove();
    document.removeEventListener("keydown", onKey);
  };
  document.addEventListener("keydown", onKey);
  wrap.addEventListener("click", (e) => {
    if (e.target === wrap || (e.target as HTMLElement).closest("[data-close]")) close();
  });
  document.body.appendChild(wrap);
  return { el: wrap.querySelector(".modal-body")!, close };
}

/**
 * Exécute `fn` tout de suite puis toutes les `ms` ; renvoie la fonction d'arrêt.
 * Pendant un jeu en plein écran (mode jeu, gamemode.ts), les tours sont sautés.
 */
export function every(ms: number, fn: () => void | Promise<void>): () => void {
  let stopped = false;
  const tick = async () => {
    if (stopped || isGaming()) return;
    try {
      await fn();
    } catch {
      /* une erreur ponctuelle ne doit pas arrêter le rafraîchissement */
    }
  };
  tick();
  const id = setInterval(tick, ms);
  return () => {
    stopped = true;
    clearInterval(id);
  };
}
