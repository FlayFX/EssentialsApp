/**
 * Page d'accueil : un HUD entièrement personnalisable.
 * Chaque module peut y placer un widget (petit / moyen / grand) que l'on peut
 * déplacer et étirer librement ; la variante affichée s'adapte à la taille.
 * 5 dispositions peuvent être sauvegardées.
 */

import { GridStack, type GridItemHTMLElement, type GridStackNode } from "gridstack";
import "gridstack/dist/gridstack.min.css";
import { createContext, getModule, installedModules, isInstalled } from "../core/registry";
import { load, save } from "../core/storage";
import type { Cleanup, EssentialsModule, WidgetSize } from "../core/types";
import { esc, modal, toast } from "../core/ui";

export interface WidgetItem {
  id: string;
  module: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LayoutSlot {
  name: string;
  savedAt: number;
  items: WidgetItem[];
}

const CURRENT_KEY = "home.layout";
const SLOTS_KEY = "home.slots";
const SLOT_COUNT = 5;

/** Taille initiale (en cases d'une grille de 12 colonnes) de chaque format. */
export const SIZE_PRESETS: Record<WidgetSize, { w: number; h: number }> = {
  small: { w: 3, h: 2 },
  medium: { w: 6, h: 3 },
  large: { w: 6, h: 5 },
};

const SIZE_LABELS: Record<WidgetSize, string> = { small: "Petit", medium: "Moyen", large: "Grand" };
const SIZE_ORDER: WidgetSize[] = ["small", "medium", "large"];

const DEFAULT_LAYOUT: Omit<WidgetItem, "id">[] = [
  { module: "clock", x: 0, y: 0, w: 3, h: 2 },
  { module: "system", x: 3, y: 0, w: 6, h: 2 },
  { module: "cleaner", x: 9, y: 0, w: 3, h: 2 },
  { module: "launcher", x: 0, y: 2, w: 7, h: 4 },
  { module: "planner", x: 7, y: 2, w: 5, h: 4 },
];

const uid = () => Math.random().toString(36).slice(2, 10);

function currentLayout(): WidgetItem[] {
  const saved = load<WidgetItem[] | null>(CURRENT_KEY, null);
  if (saved) return saved;
  return DEFAULT_LAYOUT.map((i) => ({ ...i, id: uid() }));
}

/** Choisit la variante à afficher selon la place réellement occupée. */
function variantFor(m: EssentialsModule, w: number, h: number): WidgetSize | null {
  const available = SIZE_ORDER.filter((s) => m.widgets?.[s]);
  if (available.length === 0) return null;
  const area = w * h;
  const ideal: WidgetSize = area <= 8 ? "small" : area <= 20 ? "medium" : "large";
  if (available.includes(ideal)) return ideal;
  // Sinon la plus grande variante qui tient, ou à défaut la plus petite.
  const idx = SIZE_ORDER.indexOf(ideal);
  const smaller = available.filter((s) => SIZE_ORDER.indexOf(s) < idx);
  return smaller.length ? smaller[smaller.length - 1] : available[0];
}

export function renderHome(page: HTMLElement): Cleanup {
  let editing = false;
  const cleanups = new Map<string, () => void>();
  const variants = new Map<string, WidgetSize>();

  page.classList.add("home");
  page.innerHTML = `
    <div class="home-toolbar">
      <div class="home-greeting"></div>
      <div class="home-actions">
        <button class="btn secondary edit-only" id="add-widget">＋ Ajouter un widget</button>
        <button class="btn secondary" id="layouts">Dispositions</button>
        <button class="btn" id="toggle-edit">Personnaliser</button>
      </div>
    </div>
    <div class="grid-stack"></div>
    <div class="home-empty">Ton accueil est vide. Clique sur « Personnaliser » puis « Ajouter un widget ».</div>`;

  const hour = new Date().getHours();
  page.querySelector(".home-greeting")!.textContent =
    hour < 6 ? "Bonne nuit" : hour < 18 ? "Bonjour" : "Bonsoir";

  const grid = GridStack.init(
    {
      column: 12,
      cellHeight: 90,
      margin: 7,
      mode: "float",
      staticGrid: true,
      animate: true,
      columnOpts: { breakpoints: [{ w: 640, c: 1 }, { w: 1000, c: 6 }], layout: "moveScale" },
      resizable: { handles: "se,e,s,sw,w" },
    },
    page.querySelector<HTMLElement>(".grid-stack")!,
  )!;

  const updateEmpty = () =>
    page.classList.toggle("is-empty", grid.getGridItems().length === 0);

  function persist() {
    const items: WidgetItem[] = grid.getGridItems().map((el) => {
      const n = el.gridstackNode!;
      return { id: String(n.id), module: el.dataset.module!, x: n.x!, y: n.y!, w: n.w!, h: n.h! };
    });
    save(CURRENT_KEY, items);
    updateEmpty();
  }

  async function renderWidget(el: GridItemHTMLElement, force = false) {
    const n = el.gridstackNode!;
    const id = String(n.id);
    const m = getModule(el.dataset.module!);
    if (!m) return;
    const variant = variantFor(m, n.w!, n.h!);
    if (!variant) return;
    if (!force && variants.get(id) === variant) return;
    variants.set(id, variant);
    cleanups.get(id)?.();
    cleanups.delete(id);

    const content = el.querySelector<HTMLElement>(".grid-stack-item-content")!;
    content.innerHTML = `
      <div class="widget widget-${variant}">
        <div class="widget-head">
          <span class="widget-title"><span class="widget-icon">${esc(m.icon)}</span>${esc(m.name)}</span>
          <button class="icon-btn widget-open" title="Ouvrir en plein écran">⤢</button>
          <button class="icon-btn widget-remove" title="Retirer">×</button>
        </div>
        <div class="widget-body"></div>
      </div>`;
    content.querySelector<HTMLElement>(".widget-open")!.onclick = () =>
      createContext(m, "page").navigate(m.id);
    content.querySelector<HTMLElement>(".widget-remove")!.onclick = () => {
      cleanups.get(id)?.();
      cleanups.delete(id);
      grid.removeWidget(el);
      persist();
    };
    try {
      const c = await m.widgets![variant]!(
        content.querySelector<HTMLElement>(".widget-body")!,
        createContext(m, variant),
      );
      if (typeof c === "function") cleanups.set(id, c);
    } catch (e) {
      content.querySelector(".widget-body")!.innerHTML =
        `<p class="error">Erreur : ${esc(String(e))}</p>`;
    }
  }

  function addItem(item: WidgetItem) {
    const el = grid.addWidget({ id: item.id, x: item.x, y: item.y, w: item.w, h: item.h, minW: 2, minH: 1 });
    if (!el) return;
    el.dataset.module = item.module;
    renderWidget(el, true);
  }

  function loadItems(items: WidgetItem[]) {
    cleanups.forEach((c) => c());
    cleanups.clear();
    variants.clear();
    grid.removeAll(true, false);
    grid.batchUpdate();
    items.filter((i) => isInstalled(i.module) && getModule(i.module)?.widgets).forEach(addItem);
    grid.batchUpdate(false);
    updateEmpty();
  }

  loadItems(currentLayout());

  grid.on("resizestop", (_e, el) => {
    renderWidget(el as GridItemHTMLElement);
    persist();
  });
  grid.on("change", (_e, nodes: GridStackNode[]) => {
    nodes.forEach((n) => n.el && renderWidget(n.el));
    persist();
  });

  // ---- Mode édition ----
  const toggleBtn = page.querySelector<HTMLButtonElement>("#toggle-edit")!;
  toggleBtn.onclick = () => {
    editing = !editing;
    grid.setStatic(!editing);
    page.classList.toggle("editing", editing);
    toggleBtn.textContent = editing ? "Terminer" : "Personnaliser";
    if (!editing) persist();
  };

  // ---- Ajouter un widget ----
  page.querySelector<HTMLElement>("#add-widget")!.onclick = () => {
    const mods = installedModules().filter((m) => m.widgets);
    const { el, close } = modal(
      "Ajouter un widget",
      mods.length === 0
        ? `<p class="muted">Aucun module installé ne propose de widget. Va dans la Bibliothèque.</p>`
        : `<div class="picker">${mods
            .map(
              (m) => `<div class="picker-row">
                <span class="picker-icon">${esc(m.icon)}</span>
                <div class="grow"><strong>${esc(m.name)}</strong><div class="sub">${esc(m.description)}</div></div>
                ${SIZE_ORDER.filter((s) => m.widgets![s])
                  .map((s) => `<button class="chip" data-m="${m.id}" data-s="${s}">${SIZE_LABELS[s]}</button>`)
                  .join("")}
              </div>`,
            )
            .join("")}</div>`,
    );
    el.querySelectorAll<HTMLElement>("[data-m]").forEach((b) => {
      b.onclick = () => {
        const size = SIZE_PRESETS[b.dataset.s as WidgetSize];
        const el = grid.addWidget({ id: uid(), w: size.w, h: size.h, minW: 2, minH: 1, autoPosition: true });
        if (el) {
          el.dataset.module = b.dataset.m!;
          renderWidget(el, true);
          persist();
        }
        close();
      };
    });
  };

  // ---- Dispositions sauvegardées ----
  page.querySelector<HTMLElement>("#layouts")!.onclick = () => openSlots();

  function openSlots() {
    const slots = load<(LayoutSlot | null)[]>(SLOTS_KEY, []);
    const rows = Array.from({ length: SLOT_COUNT }, (_, i) => {
      const s = slots[i];
      return `<div class="slot-row">
        <span class="slot-num">${i + 1}</span>
        <div class="grow">
          ${s
            ? `<strong>${esc(s.name)}</strong><div class="sub">${s.items.length} widgets · ${new Date(s.savedAt).toLocaleString("fr-FR")}</div>`
            : `<span class="muted">Emplacement vide</span>`}
        </div>
        ${s ? `<button class="chip" data-load="${i}">Charger</button><button class="chip" data-rename="${i}">Renommer</button>` : ""}
        <button class="chip" data-save="${i}">${s ? "Remplacer" : "Enregistrer ici"}</button>
        ${s ? `<button class="chip danger" data-del="${i}">Supprimer</button>` : ""}
      </div>`;
    }).join("");
    const { el, close } = modal(
      "Dispositions",
      `<p class="muted">Enregistre jusqu'à ${SLOT_COUNT} dispositions de ton accueil et passe de l'une à l'autre.</p>${rows}`,
    );
    const write = (s: (LayoutSlot | null)[]) => save(SLOTS_KEY, s);

    el.querySelectorAll<HTMLElement>("[data-save]").forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.save);
        persist();
        const name = slots[i]?.name ?? `Disposition ${i + 1}`;
        slots[i] = { name, savedAt: Date.now(), items: load<WidgetItem[]>(CURRENT_KEY, []) };
        write(slots);
        toast(`Disposition enregistrée dans l'emplacement ${i + 1}`);
        close();
        openSlots();
      };
    });
    el.querySelectorAll<HTMLElement>("[data-load]").forEach((b) => {
      b.onclick = () => {
        const s = slots[Number(b.dataset.load)]!;
        const items = s.items.map((i) => ({ ...i, id: uid() }));
        save(CURRENT_KEY, items);
        loadItems(items);
        toast(`« ${s.name} » chargée`);
        close();
      };
    });
    el.querySelectorAll<HTMLElement>("[data-rename]").forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.rename);
        const row = b.closest(".slot-row")!.querySelector(".grow")!;
        row.innerHTML = `<input class="input" value="${esc(slots[i]!.name)}" maxlength="40" />`;
        const input = row.querySelector("input")!;
        input.focus();
        input.select();
        const commit = () => {
          slots[i]!.name = input.value.trim() || slots[i]!.name;
          write(slots);
          close();
          openSlots();
        };
        input.onkeydown = (e) => e.key === "Enter" && commit();
        input.onblur = commit;
      };
    });
    el.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => {
      b.onclick = () => {
        slots[Number(b.dataset.del)] = null;
        write(slots);
        close();
        openSlots();
      };
    });
  }

  return () => {
    cleanups.forEach((c) => c());
    grid.destroy(false);
    page.classList.remove("home", "editing", "is-empty");
  };
}
