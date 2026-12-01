/**
 * Toutes les apps, en grandes cartes façon Netflix. Chaque carte a un
 * interrupteur « Dans la barre » pour choisir ce qui apparaît dans le menu du haut.
 */

import { icon } from "../core/icons";
import { ALL_APPS, installApp, installedApps, onRegistryChanged } from "../core/registry";
import { getSettings, onSettingsChanged, updateSettings } from "../core/settings";
import type { Cleanup } from "../core/types";
import { esc, toast } from "../core/ui";

/** Couleur stable par app (dégradé de la carte). */
function hue(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function renderAllApps(el: HTMLElement, navigate: (r: string) => void, embedded = false): Cleanup {
  const draw = () => {
    const hidden = new Set(getSettings().nav.hidden);
    const mine = installedApps();
    const others = ALL_APPS.filter((a) => !mine.some((m) => m.id === a.id));
    const tile = (a: { id: string; name: string; icon: string; description: string }, installed: boolean) => {
      const inBar = installed && !hidden.has(a.id);
      return `<div class="aa-card ${installed ? "" : "off"}" style="--h:${hue(a.id)}">
        <button class="aa-open" data-open="${esc(a.id)}" aria-label="${installed ? "Ouvrir" : "Installer"} ${esc(a.name)}">
          <span class="aa-ico">${icon(a.id, 40, `<span class="emoji">${esc(a.icon)}</span>`)}</span>
          <span class="aa-name">${esc(a.name)}</span>
          <span class="aa-desc">${esc(a.description)}</span>
        </button>
        ${installed
          ? `<button class="aa-pin ${inBar ? "on" : ""}" data-pin="${esc(a.id)}" aria-pressed="${inBar}" title="${inBar ? "Retirer de la barre du haut" : "Afficher dans la barre du haut"}">
              <span class="aa-switch"></span>${inBar ? "Dans la barre" : "Hors barre"}</button>`
          : `<span class="aa-pin ghost">＋ Installer</span>`}
      </div>`;
    };
    const head = `<div class="row aa-tools"><span class="sub grow">L'interrupteur choisit si l'app apparaît dans la barre du haut (${mine.length - mine.filter((a) => hidden.has(a.id)).length} sur ${mine.length}).</span>
        <button class="btn secondary small" data-all="show">Tout dans la barre</button><button class="btn secondary small" data-all="hide">Vider la barre</button></div>`;
    el.innerHTML = (embedded ? head : `<div class="page-header"><div><h1>Toutes les apps</h1><p>Clique pour ouvrir une app.</p></div></div>${head}`) + `
      <h2 class="aa-section">Mes apps</h2>
      <div class="aa-grid">${mine.map((a) => tile(a, true)).join("")}</div>
      ${others.length ? `<h2 class="aa-section">À découvrir</h2><div class="aa-grid">${others.map((a) => tile(a, false)).join("")}</div>` : ""}`;

    el.querySelectorAll<HTMLElement>("[data-open]").forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.open!;
        if (!mine.some((a) => a.id === id)) {
          installApp(id);
          toast("App installée");
        }
        navigate(`app:${id}`);
      };
    });
    el.querySelectorAll<HTMLElement>("[data-pin]").forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.pin!;
        updateSettings((s) => {
          s.nav.hidden = s.nav.hidden.includes(id) ? s.nav.hidden.filter((x) => x !== id) : [...s.nav.hidden, id];
        });
      };
    });
    el.querySelectorAll<HTMLElement>("[data-all]").forEach((b) => {
      b.onclick = () => updateSettings((s) => (s.nav.hidden = b.dataset.all === "show" ? [] : mine.map((a) => a.id)));
    });
  };
  draw();
  // Ces abonnements n'ont pas de désinscription : on ignore une fois la page quittée.
  let alive = true;
  const redraw = () => alive && el.isConnected && draw();
  onSettingsChanged(redraw);
  onRegistryChanged(redraw);
  return () => void (alive = false);
}
