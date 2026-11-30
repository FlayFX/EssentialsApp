/**
 * Grille de widgets personnalisable, utilisée par l'accueil et par la vue
 * d'ensemble de chaque app : déplacer, étirer, ajouter, retirer, et 5
 * dispositions sauvegardées. La variante d'un widget (petit / moyen / grand)
 * suit la place qu'il occupe réellement.
 */

import { icon } from "../core/icons";

const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
import { GridStack, type GridItemHTMLElement, type GridStackNode } from "gridstack";
import "gridstack/dist/gridstack.min.css";
import { createContext, getModule } from "../core/registry";
import { getSettings } from "../core/settings";
import { load, save } from "../core/storage";
import type { Cleanup, EssentialsModule, WidgetSize } from "../core/types";
import { esc, modal, toast } from "../core/ui";

export interface WidgetItem { id: string; module: string; x: number; y: number; w: number; h: number }
interface LayoutSlot { name: string; savedAt: number; items: WidgetItem[] }

export interface BoardOptions {
  /** Identifiant de stockage : "home" ou "app.<id>". */
  id: string;
  /** Modules dont on peut ajouter les widgets. */
  modules: () => EssentialsModule[];
  /** Disposition initiale (les modules absents sont ignorés). */
  defaults: Omit<WidgetItem, "id">[];
  /** App qui contient la grille (transmise aux widgets). */
  appId?: string;
  /** HTML affiché à gauche de la barre d'outils. */
  title?: string;
  /** Message affiché quand la grille est vide (titre, texte). */
  empty?: { title: string; text: string };
  /** Finesse de la grille : 1 = 12 colonnes de 90 px, 2 = 24 colonnes de 45 px (Bureau). */
  scale?: 1 | 2;
}

const SLOT_COUNT = 5;
export const SIZE_PRESETS: Record<WidgetSize, { w: number; h: number }> = {
  small: { w: 3, h: 2 },
  medium: { w: 6, h: 3 },
  large: { w: 6, h: 5 },
};
const SIZE_LABELS: Record<WidgetSize, string> = { small: "Petit", medium: "Moyen", large: "Grand" };
const SIZE_ORDER: WidgetSize[] = ["small", "medium", "large"];

const uid = () => Math.random().toString(36).slice(2, 10);

/** Choisit la variante adaptée à la place réellement occupée. */
function variantFor(m: EssentialsModule, w: number, h: number, scale = 1): WidgetSize | null {
  const available = SIZE_ORDER.filter((s) => m.widgets?.[s]);
  if (!available.length) return null;
  const area = (w * h) / (scale * scale);
  const ideal: WidgetSize = area <= 8 ? "small" : area <= 20 ? "medium" : "large";
  if (available.includes(ideal)) return ideal;
  const idx = SIZE_ORDER.indexOf(ideal);
  const smaller = available.filter((s) => SIZE_ORDER.indexOf(s) < idx);
  return smaller.length ? smaller[smaller.length - 1] : available[0];
}

export function renderBoard(host: HTMLElement, opts: BoardOptions): Cleanup {
  const LAYOUT_KEY = `board.${opts.id}.layout`;
  const SLOTS_KEY = `board.${opts.id}.slots`;
  let editing = false;
  const cleanups = new Map<string, () => void>();
  const variants = new Map<string, WidgetSize>();
  const allowed = () => new Set(opts.modules().filter((m) => m.widgets).map((m) => m.id));

  const scale = opts.scale ?? 1;
  host.classList.add("board");
  host.innerHTML = `
    <div class="board-toolbar">
      <div class="board-title">${opts.title ?? ""}</div>
      <div class="board-actions">
        <button class="btn secondary edit-only" data-b="add">＋ Ajouter un module</button>
        <button class="btn secondary edit-only" data-b="center-all" title="Centre tout l'ensemble des modules sur la largeur">⇔ Tout centrer</button>
        <button class="btn secondary" data-b="slots">Dispositions</button>
        <button class="btn" data-b="edit">Personnaliser</button>
      </div>
    </div>
    <div class="grid-stack"></div>
    <div class="board-empty"><div class="board-empty-card">
      <h2>${esc(opts.empty?.title ?? "Espace vide")}</h2>
      <p>${esc(opts.empty?.text ?? "Ajoute des modules pour composer ton espace.")}</p>
      <button class="btn" data-b="empty-add">Ajouter un module</button>
    </div></div>`;
  const $ = (b: string) => host.querySelector<HTMLButtonElement>(`[data-b="${b}"]`)!;

  const grid = GridStack.init(
    {
      column: 12 * scale,
      cellHeight: 90 / scale,
      margin: Math.round(getSettings().modules.gap / 2) + 1,
      mode: "float",
      staticGrid: true,
      animate: true,
      columnOpts: { columnMax: 12 * scale, breakpoints: [{ w: 640, c: 1 }, { w: 860, c: 6 * scale }], layout: "moveScale" },
      resizable: { handles: "se,e,s,sw,w" },
    },
    host.querySelector<HTMLElement>(".grid-stack")!,
  )!;

  const updateEmpty = () => host.classList.toggle("is-empty", grid.getGridItems().length === 0);

  function persist() {
    const items: WidgetItem[] = grid.getGridItems().map((el) => {
      const n = el.gridstackNode!;
      return { id: String(n.id), module: el.dataset.module!, x: n.x!, y: n.y!, w: n.w!, h: n.h! };
    });
    save(LAYOUT_KEY, items);
    updateEmpty();
  }

  async function renderWidget(el: GridItemHTMLElement, force = false) {
    const n = el.gridstackNode!;
    const id = String(n.id);
    const m = getModule(el.dataset.module!);
    if (!m) return;
    const variant = variantFor(m, n.w!, n.h!, scale);
    if (!variant || (!force && variants.get(id) === variant)) return;
    variants.set(id, variant);
    cleanups.get(id)?.();
    cleanups.delete(id);

    const content = el.querySelector<HTMLElement>(".grid-stack-item-content")!;
    content.innerHTML = `
      <div class="widget widget-${variant}">
        <div class="widget-head">
          <span class="widget-title"><span class="widget-icon">${esc(m.icon)}</span>${esc(m.name)}</span>
          <button class="icon-btn widget-center" title="Centrer sur la largeur" aria-label="Centrer ce module">⇔</button>
          ${m.full ? `<button class="icon-btn widget-open" title="Ouvrir en grand">⤢</button>` : ""}
          <button class="icon-btn widget-remove" title="Retirer">×</button>
        </div>
        <div class="widget-body"></div>
      </div>`;
    const ctx = createContext(m, variant, opts.appId, id);
    content.querySelector<HTMLElement>(".widget-open")?.addEventListener("click", () => ctx.openModule(m.id));
    content.querySelector<HTMLElement>(".widget-center")!.onclick = () => {
      const node = el.gridstackNode!;
      grid.update(el, { x: Math.max(0, Math.round((grid.getColumn() - node.w!) / 2)) });
      persist();
    };
    content.querySelector<HTMLElement>(".widget-remove")!.onclick = () => {
      window.dispatchEvent(new CustomEvent("widget-removed", { detail: id }));
      cleanups.get(id)?.();
      cleanups.delete(id);
      grid.removeWidget(el);
      persist();
    };
    try {
      const c = await m.widgets![variant]!(content.querySelector<HTMLElement>(".widget-body")!, ctx);
      if (typeof c === "function") {
        // Le widget a pu être retiré ou redessiné pendant son chargement.
        if (variants.get(id) === variant && el.isConnected) cleanups.set(id, c);
        else c();
      }
    } catch (e) {
      content.querySelector(".widget-body")!.innerHTML = `<p class="error">Erreur : ${esc(String(e))}</p>`;
    }
  }

  function addItem(item: Omit<WidgetItem, "id"> & { id?: string }, auto = false) {
    const el = grid.addWidget({
      id: item.id ?? uid(), x: auto ? undefined : item.x, y: auto ? undefined : item.y,
      w: item.w, h: item.h, minW: 2 * scale, minH: scale, autoPosition: auto,
    });
    if (!el) return;
    el.dataset.module = item.module;
    renderWidget(el, true);
  }

  function loadItems(items: Omit<WidgetItem, "id">[]) {
    cleanups.forEach((c) => c());
    cleanups.clear();
    variants.clear();
    grid.removeAll(true, false);
    const ok = allowed();
    grid.batchUpdate();
    items.filter((i) => ok.has(i.module)).forEach((i) => addItem({ ...i, id: uid() }));
    grid.batchUpdate(false);
    updateEmpty();
  }

  const legacy = opts.id === "home" ? load<WidgetItem[] | null>("home.layout", null) : null;
  loadItems(load<WidgetItem[] | null>(LAYOUT_KEY, legacy) ?? opts.defaults);

  grid.on("resizestop", (_e, el) => {
    renderWidget(el as GridItemHTMLElement);
    persist();
  });
  grid.on("change", (_e, nodes: GridStackNode[]) => {
    nodes.forEach((n) => n.el && renderWidget(n.el));
    persist();
  });

  // Aide à l'alignement : ligne du milieu pendant le déplacement, et aimant
  // qui centre le module s'il est lâché à une colonne près du centre.
  const guide = document.createElement("div");
  guide.className = "center-guide";
  host.querySelector(".grid-stack")!.appendChild(guide);
  const isCentered = (n: GridStackNode) => Math.abs(n.x! + n.w! / 2 - grid.getColumn() / 2) < 0.01;
  const nearCenter = (n: GridStackNode) => Math.abs(n.x! + n.w! / 2 - grid.getColumn() / 2) <= Math.max(1, scale);
  grid.on("dragstart resizestart", () => host.classList.add("aligning"));
  grid.on("drag resize", (_e: Event, el: GridItemHTMLElement) => {
    const n = (el as GridItemHTMLElement).gridstackNode;
    if (n) guide.classList.toggle("hit", isCentered(n) || nearCenter(n));
  });
  grid.on("dragstop resizestop", (_e: Event, el: GridItemHTMLElement) => {
    host.classList.remove("aligning");
    guide.classList.remove("hit");
    const n = (el as GridItemHTMLElement).gridstackNode;
    if (n && !isCentered(n) && nearCenter(n) && grid.getColumn() > 1) {
      const x = Math.round((grid.getColumn() - n.w!) / 2);
      if (Math.abs(x + n.w! / 2 - grid.getColumn() / 2) < 1) grid.update(el as GridItemHTMLElement, { x });
    }
  });
  $("center-all").onclick = () => {
    const items = grid.getGridItems();
    if (!items.length) return;
    const left = Math.min(...items.map((e) => e.gridstackNode!.x!));
    const right = Math.max(...items.map((e) => e.gridstackNode!.x! + e.gridstackNode!.w!));
    const shift = Math.floor((grid.getColumn() - (right - left)) / 2) - left;
    if (!shift) return;
    grid.batchUpdate();
    // Dans le bon ordre pour que les modules ne se poussent pas entre eux.
    items.sort((a, b) => (b.gridstackNode!.x! - a.gridstackNode!.x!) * Math.sign(shift))
      .forEach((e) => grid.update(e, { x: e.gridstackNode!.x! + shift }));
    grid.batchUpdate(false);
    persist();
  };

  $("edit").onclick = () => {
    editing = !editing;
    grid.setStatic(!editing);
    host.classList.toggle("editing", editing);
    $("edit").textContent = editing ? "Terminer" : "Personnaliser";
    if (!editing) persist();
  };

  // Bouton de l'état vide : passe en édition puis ouvre la liste des modules.
  $("empty-add").onclick = () => {
    if (!editing) $("edit").click();
    $("add").click();
  };

  $("add").onclick = () => {
    const mods = opts.modules().filter((m) => m.widgets);
    const { el, close } = modal(
      "Ajouter un module",
      mods.length === 0
        ? `<p class="muted">Aucun module installé ne peut être placé ici. Va dans la Bibliothèque.</p>`
        : `<label class="picker-search">${icon("search", 16)}<span class="sr-only">Rechercher un module</span>
             <input type="search" placeholder="Rechercher un module (musique, fichiers, son…)" autocomplete="off" /></label>
           <div class="picker">${mods
            .map((m) => `<div class="picker-row" data-text="${esc(norm(`${m.name} ${m.description} ${m.category}`))}">
                <span class="picker-icon">${esc(m.icon)}</span>
                <div class="grow"><strong>${esc(m.name)}</strong><div class="sub">${esc(m.description)}</div></div>
                ${SIZE_ORDER.filter((s) => m.widgets![s]).map((s) => `<button class="chip" data-m="${m.id}" data-s="${s}">${SIZE_LABELS[s]}</button>`).join("")}
              </div>`)
            .join("")}</div><p class="muted picker-none" hidden>Aucun module ne correspond.</p>`,
    );
    const q = el.querySelector<HTMLInputElement>(".picker-search input");
    if (q) {
      q.focus();
      q.oninput = () => {
        const words = norm(q.value).split(/\s+/).filter(Boolean);
        let shown = 0;
        el.querySelectorAll<HTMLElement>(".picker-row").forEach((r) => {
          const ok = words.every((w) => r.dataset.text!.includes(w));
          r.hidden = !ok;
          if (ok) shown++;
        });
        el.querySelector<HTMLElement>(".picker-none")!.hidden = shown > 0;
      };
    }
    el.querySelectorAll<HTMLElement>("[data-m]").forEach((b) => {
      b.onclick = () => {
        const size = SIZE_PRESETS[b.dataset.s as WidgetSize];
        addItem({ module: b.dataset.m!, x: 0, y: 0, w: size.w * scale, h: size.h * scale }, true);
        persist();
        close();
      };
    });
  };

  $("slots").onclick = () => openSlots();

  function openSlots() {
    const slots = load<(LayoutSlot | null)[]>(SLOTS_KEY, opts.id === "home" ? load("home.slots", []) : []);
    const rows = Array.from({ length: SLOT_COUNT }, (_, i) => {
      const s = slots[i];
      return `<div class="slot-row">
        <span class="slot-num">${i + 1}</span>
        <div class="grow">${s
          ? `<strong>${esc(s.name)}</strong><div class="sub">${s.items.length} widgets · ${new Date(s.savedAt).toLocaleString("fr-FR")}</div>`
          : `<span class="muted">Emplacement vide</span>`}</div>
        ${s ? `<button class="chip" data-load="${i}">Charger</button><button class="chip" data-rename="${i}">Renommer</button>` : ""}
        <button class="chip" data-save="${i}">${s ? "Remplacer" : "Enregistrer ici"}</button>
        ${s ? `<button class="chip danger" data-del="${i}">Supprimer</button>` : ""}
      </div>`;
    }).join("");
    const { el, close } = modal(
      "Dispositions",
      `<p class="muted">Enregistre jusqu'à ${SLOT_COUNT} dispositions et passe de l'une à l'autre.</p>${rows}`,
    );
    const write = (s: (LayoutSlot | null)[]) => save(SLOTS_KEY, s);
    const reopen = () => (close(), openSlots());

    el.querySelectorAll<HTMLElement>("[data-save]").forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.save);
        persist();
        slots[i] = { name: slots[i]?.name ?? `Disposition ${i + 1}`, savedAt: Date.now(), items: load<WidgetItem[]>(LAYOUT_KEY, []) };
        write(slots);
        toast(`Disposition enregistrée dans l'emplacement ${i + 1}`);
        reopen();
      };
    });
    el.querySelectorAll<HTMLElement>("[data-load]").forEach((b) => {
      b.onclick = () => {
        const s = slots[Number(b.dataset.load)]!;
        loadItems(s.items);
        persist();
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
          reopen();
        };
        input.onkeydown = (e) => e.key === "Enter" && commit();
        input.onblur = commit;
      };
    });
    el.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => {
      b.onclick = () => {
        slots[Number(b.dataset.del)] = null;
        write(slots);
        reopen();
      };
    });
  }

  return () => {
    cleanups.forEach((c) => c());
    grid.destroy(false);
    host.classList.remove("board", "editing", "is-empty");
  };
}
