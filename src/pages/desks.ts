/**
 * Plusieurs Bureaux : chacun a son nom et sa propre disposition de modules.
 * Le premier garde l'identifiant historique « desk » (dispositions existantes conservées).
 */

import { load, save } from "../core/storage";
import { esc, modal } from "../core/ui";

export interface Desk { id: string; name: string }

const KEY = "desks";
const LAST = "desks.last";

export const getDesks = () => {
  const list = load<Desk[]>(KEY, []);
  return list.length ? list : [{ id: "desk", name: "Bureau" }];
};
const setDesks = (d: Desk[]) => save(KEY, d);
export const lastDesk = () => {
  const id = load<string>(LAST, "desk");
  return getDesks().some((d) => d.id === id) ? id : getDesks()[0].id;
};
export const rememberDesk = (id: string) => save(LAST, id);
/** Clé de stockage de la grille de ce Bureau. */
export const boardId = (id: string) => (id === "desk" ? "desk" : `desk.${id}`);

/** Onglets des Bureaux (dans la barre d'outils de la grille). */
export function deskTabs(current: string): string {
  return `<div class="desk-tabs" role="tablist">${getDesks()
    .map((d) => `<button class="desk-tab ${d.id === current ? "on" : ""}" role="tab" aria-selected="${d.id === current}" data-desk="${esc(d.id)}" title="Double-clic pour renommer">${esc(d.name)}</button>`)
    .join("")}<button class="desk-tab add" data-desk-add title="Nouveau Bureau" aria-label="Nouveau Bureau">＋</button>
    <button class="desk-tab edit" data-desk-edit title="Renommer ou supprimer ce Bureau" aria-label="Renommer ce Bureau">✎</button></div>`;
}

/** Branche les onglets : changer, ajouter, renommer, supprimer. */
export function bindDeskTabs(root: HTMLElement, current: string, go: (id: string) => void) {
  root.querySelectorAll<HTMLElement>("[data-desk]").forEach((b) => {
    b.onclick = () => b.dataset.desk !== current && go(b.dataset.desk!);
    b.ondblclick = () => editDesk(b.dataset.desk!, go);
  });
  root.querySelector<HTMLElement>("[data-desk-add]")!.onclick = () => {
    const list = getDesks();
    const id = Math.random().toString(36).slice(2, 8);
    setDesks([...list, { id, name: `Bureau ${list.length + 1}` }]);
    go(id);
    setTimeout(() => editDesk(id, go, true), 50);
  };
  root.querySelector<HTMLElement>("[data-desk-edit]")!.onclick = () => editDesk(current, go);
}

function editDesk(id: string, go: (id: string) => void, isNew = false) {
  const list = getDesks();
  const d = list.find((x) => x.id === id);
  if (!d) return;
  const { el, close } = modal(
    isNew ? "Nouveau Bureau" : "Renommer le Bureau",
    `<form id="df"><label class="field"><span>Nom</span><input class="input" name="name" value="${esc(d.name)}" maxlength="30" required /></label>
      <div class="row">${list.length > 1 ? `<button type="button" class="btn danger" id="del">Supprimer ce Bureau</button>` : ""}<span class="grow"></span><button class="btn">Enregistrer</button></div></form>`,
  );
  const input = el.querySelector<HTMLInputElement>("input")!;
  input.focus();
  input.select();
  el.querySelector<HTMLFormElement>("#df")!.onsubmit = (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (name) setDesks(getDesks().map((x) => (x.id === id ? { ...x, name } : x)));
    close();
    go(id);
  };
  el.querySelector<HTMLElement>("#del")?.addEventListener("click", () => {
    if (!confirm(`Supprimer « ${d.name} » et ses modules ?`)) return;
    const rest = getDesks().filter((x) => x.id !== id);
    setDesks(rest);
    save(`board.${boardId(id)}.layout`, null);
    close();
    go(rest[0].id);
  });
}
