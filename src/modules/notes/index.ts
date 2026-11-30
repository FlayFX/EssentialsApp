import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";

/**
 * Pense-bête : un post-it où l'on écrit librement. Le texte est enregistré
 * à chaque frappe et partagé entre l'Accueil, le Bureau et la vue complète.
 */

const KEY = "text";
const PLACEHOLDER = "Note ce que tu ne veux pas oublier…";

function sticky(el: HTMLElement, ctx: ModuleContext, big: boolean) {
  const id = `note-${ctx.instanceId}`;
  el.innerHTML = `<div class="note-sticky ${big ? "big" : ""}">
    <label class="sr-only" for="${esc(id)}">Pense-bête</label>
    <textarea id="${esc(id)}" placeholder="${PLACEHOLDER}" spellcheck="true">${esc(ctx.storage.get(KEY, ""))}</textarea>
  </div>`;
  const area = el.querySelector("textarea")!;
  area.oninput = () => {
    ctx.storage.set(KEY, area.value);
    window.dispatchEvent(new CustomEvent("notes-changed", { detail: ctx.instanceId }));
  };
  // Une autre instance a été modifiée : on se met à jour (sauf si on écrit ici).
  const sync = (e: Event) => {
    if ((e as CustomEvent).detail !== ctx.instanceId && document.activeElement !== area) area.value = ctx.storage.get(KEY, "");
  };
  window.addEventListener("notes-changed", sync);
  return () => window.removeEventListener("notes-changed", sync);
}

const module: EssentialsModule = {
  id: "notes",
  name: "Pense-bête",
  description: "Un post-it pour noter vite ce que tu ne veux pas oublier.",
  icon: "🗒️",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["organisation"],
  category: "productivité",
  default: true,
  full: (el, ctx) => {
    el.innerHTML = `<div class="page-header"><div><h1>Pense-bête</h1><p>Enregistré automatiquement, sur l'Accueil comme ici.</p></div></div><div class="note-full"></div>`;
    return sticky(el.querySelector<HTMLElement>(".note-full")!, ctx, true);
  },
  widgets: {
    small: (el, ctx) => sticky(el, ctx, false),
    medium: (el, ctx) => sticky(el, ctx, false),
    large: (el, ctx) => sticky(el, ctx, true),
  },
};

export default module;
