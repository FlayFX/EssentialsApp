/** Rendu de l'historique du presse-papiers, partagé par le module et la petite fenêtre Ctrl+Maj+V. */

import { esc } from "../core/ui";

export interface ClipEntry { id: number; text: string; at: number; pinned: boolean }

export function ago(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  return new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

export function clipList(entries: ClipEntry[], opts: { actions: boolean; lines: number }): string {
  if (!entries.length) return `<p class="muted">Rien pour l'instant. Copie du texte (Ctrl+C) et il apparaîtra ici.</p>`;
  return `<div class="clip-list">${entries
    .map(
      (e) => `<div class="clip ${e.pinned ? "pinned" : ""}" data-copy="${e.id}" title="Cliquer pour copier">
        <div class="clip-text" style="-webkit-line-clamp:${opts.lines}">${esc(e.text)}</div>
        <div class="clip-meta"><span>${e.pinned ? "📌 " : ""}${ago(e.at)}</span>
          ${opts.actions ? `<span class="clip-actions">
            <button class="icon-btn" data-pin="${e.id}" data-pinned="${e.pinned}" title="${e.pinned ? "Désépingler" : "Épingler"}">📌</button>
            <button class="icon-btn" data-del="${e.id}" title="Supprimer">×</button></span>` : ""}
        </div>
      </div>`,
    )
    .join("")}</div>`;
}
