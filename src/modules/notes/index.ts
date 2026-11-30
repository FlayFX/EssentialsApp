import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";

/**
 * Pense-bête : un post-it où l'on écrit librement. Le texte est enregistré
 * à chaque frappe et partagé entre l'Accueil, le Bureau et la vue complète.
 */

const KEY = "text";
const PLACEHOLDER = "Note ce que tu ne veux pas oublier…";

/** Couleurs de post-it ("" = couleur du thème). */
const COLORS: [string, string][] = [
  ["", "Couleur du thème"], ["#ffe58a", "Jaune"], ["#ffc9a3", "Orange"], ["#ffc2d4", "Rose"],
  ["#dccbff", "Violet"], ["#bfe3ff", "Bleu"], ["#c7f0b5", "Vert"], ["#e9e9e9", "Gris"], ["#2b2b2b", "Noir"],
];

function paint(target: HTMLElement | null, color: string) {
  if (!target) return;
  target.style.setProperty("--note", color || "");
  target.style.setProperty("--note-text", color ? (color === "#2b2b2b" ? "#f3f3f3" : "#2a2a2a") : "");
  if (!color) (target.style.removeProperty("--note"), target.style.removeProperty("--note-text"));
}

function sticky(el: HTMLElement, ctx: ModuleContext, big: boolean) {
  const id = `note-${ctx.instanceId}`;
  el.innerHTML = `<div class="note-sticky ${big ? "big" : ""}">
    <label class="sr-only" for="${esc(id)}">Pense-bête</label>
    <textarea id="${esc(id)}" placeholder="${PLACEHOLDER}" spellcheck="true">${esc(ctx.storage.get(KEY, ""))}</textarea>
    <div class="note-colors" role="group" aria-label="Couleur du post-it"></div>
  </div>`;
  const area = el.querySelector("textarea")!;
  // Couleur propre à chaque post-it (Accueil, Bureau, vue complète).
  const colorKey = `color.${ctx.instanceId}`;
  const box = el.closest<HTMLElement>(".widget") ?? el;
  const drawColors = () => {
    const current = ctx.storage.get(colorKey, "");
    paint(box, current);
    const dots = el.querySelector<HTMLElement>(".note-colors")!;
    dots.innerHTML = COLORS.map(([c, name]) => `<button type="button" class="${c === current ? "on" : ""}" data-color="${c}" title="${name}" aria-label="${name}"
      style="background:${c || "conic-gradient(#ffe58a 0 33%, #bfe3ff 0 66%, #ffc2d4 0)"}"></button>`).join("");
    dots.querySelectorAll<HTMLElement>("[data-color]").forEach((b) => {
      b.onclick = () => (ctx.storage.set(colorKey, b.dataset.color!), drawColors());
    });
  };
  drawColors();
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
