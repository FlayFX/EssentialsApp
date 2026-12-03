/**
 * Grille de widgets personnalisable, utilisée par l'accueil et par la vue
 * d'ensemble de chaque app : déplacer, étirer, ajouter, retirer, et 5
 * dispositions sauvegardées. La variante d'un widget (petit / moyen / grand)
 * suit la place qu'il occupe réellement.
 */

import { showMenu, type MenuEntry } from "../shared/filegrid";
import { icon } from "../core/icons";

const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
import { GridStack, type GridItemHTMLElement, type GridStackNode } from "gridstack";
import "gridstack/dist/gridstack.min.css";
import { createContext, getModule } from "../core/registry";
import { getSettings } from "../core/settings";
import { load, save } from "../core/storage";
import type { Cleanup, EssentialsModule, WidgetSize } from "../core/types";
import { esc, modal, toast } from "../core/ui";

export interface WidgetItem { id: string; module: string; x: number; y: number; w: number; h: number; /** Couleur choisie pour ce module (#rrggbb). */ color?: string }

const WIDGET_SWATCHES: [string, string][] = [
  ["#e11d48", "Framboise"], ["#f97316", "Orange"], ["#facc15", "Jaune pense-bête"], ["#22c55e", "Vert"], ["#1db954", "Vert Spotify"],
  ["#06b6d4", "Lagon"], ["#3b82f6", "Bleu"], ["#7c3aed", "Violet"], ["#ec4899", "Rose"], ["#78716c", "Pierre"], ["#18181b", "Noir"], ["#fafaf9", "Blanc"],
];
const lumOf = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Colore un module : fond, texte lisible, puces et lecteur suivent. */
function tint(el: HTMLElement, hex: string | undefined) {
  const props = ["--w-bg", "--w-text", "--w-muted", "--w-chip"];
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) {
    props.forEach((p) => el.style.removeProperty(p));
    el.classList.remove("w-tinted");
    delete el.dataset.color;
    return;
  }
  const light = lumOf(hex) > 0.45;
  el.dataset.color = hex;
  el.classList.add("w-tinted");
  el.style.setProperty("--w-bg", hex);
  el.style.setProperty("--w-text", light ? "#161616" : "#ffffff");
  el.style.setProperty("--w-muted", light ? "rgba(22,22,22,.62)" : "rgba(255,255,255,.74)");
  el.style.setProperty("--w-chip", light ? "rgba(0,0,0,.08)" : "rgba(255,255,255,.16)");
}

function colorPop(anchor: HTMLElement, current: string | undefined, pick: (c: string | undefined) => void) {
  document.querySelector(".w-colors")?.remove();
  const pop = document.createElement("div");
  pop.className = "w-colors";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", "Couleur du module");
  pop.innerHTML = `<b>Couleur du module</b>
    <button class="w-colors-reset ${current ? "" : "on"}" data-c="">Couleur du thème</button>
    <div class="w-colors-grid">${WIDGET_SWATCHES.map(([c, n]) => `<button data-c="${c}" class="${current === c ? "on" : ""}" style="--sw:${c}" title="${n}" aria-label="${n}"></button>`).join("")}
      <label class="w-colors-custom" title="Couleur libre"><input type="color" value="${current ?? "#7c3aed"}" aria-label="Couleur libre" />+</label></div>`;
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(window.innerWidth - 248, r.right - 240))}px`;
  pop.style.top = `${r.bottom + 8 + pop.offsetHeight > window.innerHeight ? Math.max(8, r.top - 8 - pop.offsetHeight) : r.bottom + 8}px`;
  const close = () => (pop.remove(), document.removeEventListener("pointerdown", outside, true), document.removeEventListener("keydown", key));
  const outside = (e: Event) => !pop.contains(e.target as Node) && !anchor.contains(e.target as Node) && close();
  const key = (e: KeyboardEvent) => e.key === "Escape" && close();
  setTimeout(() => document.addEventListener("pointerdown", outside, true));
  document.addEventListener("keydown", key);
  pop.querySelectorAll<HTMLElement>("[data-c]").forEach((b) => (b.onclick = () => (pick(b.dataset.c || undefined), close())));
  pop.querySelector<HTMLInputElement>("input")!.oninput = (e) => pick((e.target as HTMLInputElement).value);
}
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
  /**
   * Page épurée : pas de boutons, seulement un petit « Personnaliser » discret
   * (qui mène aux réglages). Les outils n'apparaissent qu'en mode modification.
   */
  minimal?: { onCustomize: () => void; startEditing?: boolean };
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
  host.classList.toggle("board-minimal", !!opts.minimal);
  host.innerHTML = `
    <div class="board-toolbar">
      <div class="board-title">${opts.title ?? ""}</div>
      <div class="board-actions">
        <button class="btn secondary edit-only" data-b="add">＋ Ajouter un module</button>
        <button class="btn secondary" data-b="align" aria-haspopup="menu" title="Aligner les modules">⇔ Aligner ▾</button>
        <button class="btn secondary" data-b="slots">Dispositions</button>
        <button class="btn" data-b="edit">Personnaliser</button>
        ${opts.minimal ? `<div class="board-corners">
          <button class="board-corner" data-b="slots-corner" title="Changer de disposition (enregistrées ou toutes prêtes)">${icon("grid", 13)}Dispositions</button>
          <button class="board-corner" data-b="customize" title="Personnaliser la page d'accueil">${icon("settings", 13)}Personnaliser</button>
        </div>` : ""}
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
      return { id: String(n.id), module: el.dataset.module!, x: n.x!, y: n.y!, w: n.w!, h: n.h!, ...(el.dataset.color ? { color: el.dataset.color } : {}) };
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
          ${m.id === "spotify-player" ? "" : `<button class="icon-btn widget-color" title="Couleur du module" aria-label="Changer la couleur de ce module"><span class="w-dot"></span></button>`}
          <button class="icon-btn widget-center" title="Centrer sur la largeur" aria-label="Centrer ce module">⇔</button>
          ${m.full ? `<button class="icon-btn widget-open" title="Ouvrir en grand">⤢</button>` : ""}
          <button class="icon-btn widget-remove" title="Retirer">×</button>
        </div>
        <div class="widget-body"></div>
      </div>`;
    const ctx = createContext(m, variant, opts.appId, id);
    content.querySelector<HTMLElement>(".widget-open")?.addEventListener("click", () => ctx.openModule(m.id));
    content.querySelector<HTMLElement>(".widget-color")?.addEventListener("click", (e) =>
      colorPop(e.currentTarget as HTMLElement, el.dataset.color, (c) => (tint(el, c), persist())));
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
    tint(el, item.color);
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
  // Positions avant un déplacement : si le module lâché pousse ses voisins,
  // on les remet en place et on colle plutôt le module à côté d'eux.
  type R = { x: number; y: number; w: number; h: number };
  let before = new Map<GridItemHTMLElement, R>();
  const rectOf = (n: GridStackNode): R => ({ x: n.x!, y: n.y!, w: n.w!, h: n.h! });
  const overlap = (a: R, b: R) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const touchesSide = (a: R, list: R[]) => list.some((b) => (a.x === b.x + b.w || b.x === a.x + a.w) && a.y < b.y + b.h && b.y < a.y + a.h);
  grid.on("dragstart resizestart", () => {
    host.classList.add("aligning");
    before = new Map(grid.getGridItems().map((el) => [el, rectOf(el.gridstackNode!)]));
  });
  grid.on("drag resize", (_e: Event, el: GridItemHTMLElement) => {
    const n = (el as GridItemHTMLElement).gridstackNode;
    if (n) guide.classList.toggle("hit", isCentered(n) || nearCenter(n));
  });
  grid.on("dragstop resizestop", (e: Event, el: GridItemHTMLElement) => {
    host.classList.remove("aligning");
    guide.classList.remove("hit");
    const item = el as GridItemHTMLElement;
    const n = item.gridstackNode;
    if (!n) return;
    const cols = grid.getColumn();
    const others = grid.getGridItems().filter((x) => x !== item);
    const pushed = others.filter((x) => {
      const b = before.get(x);
      return b && (b.x !== x.gridstackNode!.x || b.y !== x.gridstackNode!.y);
    });
    const fixed = others.map((x) => before.get(x) ?? rectOf(x.gridstackNode!));
    const free = (r: R) => r.x >= 0 && r.y >= 0 && r.x + r.w <= cols && !fixed.some((b) => overlap(r, b));
    let target: R | null = null;
    if (pushed.length) {
      const cur = rectOf(n);
      if (e.type === "resizestop") {
        // Redimensionnement : le module s'arrête au bord du voisin au lieu de le pousser.
        const start = before.get(item) ?? cur;
        for (let w = cur.w; w >= Math.min(start.w, cur.w) && !target; w--) {
          for (let h = cur.h; h >= 1 && !target; h--) if (free({ ...cur, w, h })) target = { ...cur, w, h };
        }
      } else {
        // Déplacement : la place libre la plus proche de l'endroit visé, collée aux voisins.
        let best = Infinity;
        const reach = Math.max(2, Math.ceil(cur.w / 2) + 1);
        for (let dy = -cur.h; dy <= cur.h; dy++) {
          for (let dx = -reach; dx <= reach; dx++) {
            const r = { ...cur, x: cur.x + dx, y: cur.y + dy };
            const d = Math.abs(dx) + Math.abs(dy) * 1.2;
            if (d < best && free(r)) ((best = d), (target = r));
          }
        }
      }
    }
    if (target) {
      grid.batchUpdate();
      for (const x of pushed) grid.update(x, before.get(x)!);
      grid.update(item, target);
      grid.batchUpdate(false);
    }
    // Aimant du centre, seulement si le module n'est pas collé à un voisin.
    const now = rectOf(item.gridstackNode!);
    const list = others.map((x) => rectOf(x.gridstackNode!));
    if (!isCentered(item.gridstackNode!) && nearCenter(item.gridstackNode!) && cols > 1 && !touchesSide(now, list)) {
      const x = Math.round((cols - now.w) / 2);
      const r = { ...now, x };
      if (Math.abs(x + now.w / 2 - cols / 2) < 1 && !list.some((b) => overlap(r, b))) grid.update(item, { x });
    }
  });
  // ---- Menu « Aligner » : par ligne (modules qui commencent à la même hauteur) ou l'ensemble.
  type Box = { el: GridItemHTMLElement; x: number; y: number; w: number; h: number };
  const boxes = (): Box[] =>
    grid.getGridItems().map((el) => ({ el, x: el.gridstackNode!.x!, y: el.gridstackNode!.y!, w: el.gridstackNode!.w!, h: el.gridstackNode!.h! }));
  const rows = (list: Box[]) => {
    const m = new Map<number, Box[]>();
    for (const b of list) m.set(b.y, [...(m.get(b.y) ?? []), b]);
    return [...m.values()].map((r) => r.sort((a, b) => a.x - b.x));
  };
  /** Place tous les modules d'un coup, sans qu'ils se poussent pendant le déplacement. */
  const place = (list: Box[], xOf: (b: Box) => number) => {
    if (!list.length || grid.getColumn() <= 1) return;
    const target = list.map((b) => ({ b, x: Math.max(0, Math.min(grid.getColumn() - b.w, xOf(b))) }));
    grid.batchUpdate();
    target.forEach(({ b }) => grid.update(b.el, { y: b.y + 1000 }));
    target.forEach(({ b, x }) => grid.update(b.el, { x, y: b.y }));
    grid.batchUpdate(false);
    persist();
  };
  const perRow = (fn: (row: Box[], cols: number) => number[]) => {
    const list = boxes();
    const pos = new Map<Box, number>();
    for (const row of rows(list)) fn(row, grid.getColumn()).forEach((x, i) => pos.set(row[i], x));
    place(list, (b) => pos.get(b) ?? b.x);
  };
  const width = (row: Box[]) => row.reduce((a, b) => a + b.w, 0);
  const packFrom = (row: Box[], start: number) => {
    let x = start;
    return row.map((b) => ((x += b.w), x - b.w));
  };
  const ALIGN: [string, () => void][] = [
    ["Centrer l'ensemble", () => {
      const list = boxes();
      if (!list.length) return;
      const left = Math.min(...list.map((b) => b.x));
      const right = Math.max(...list.map((b) => b.x + b.w));
      const shift = Math.floor((grid.getColumn() - (right - left)) / 2) - left;
      if (shift) place(list, (b) => b.x + shift);
    }],
    ["Centrer chaque ligne", () => perRow((row, c) => {
      const left = row[0].x;
      const right = Math.max(...row.map((b) => b.x + b.w));
      const shift = Math.floor((c - (right - left)) / 2) - left;
      return row.map((b) => b.x + shift);
    })],
    ["Coller à gauche", () => perRow((row) => packFrom(row, 0))],
    ["Coller à droite", () => perRow((row, c) => packFrom(row, c - width(row)))],
    ["Coller au centre", () => perRow((row, c) => packFrom(row, Math.floor((c - width(row)) / 2)))],
    ["Répartir l'espace", () => perRow((row, c) => {
      const free = Math.max(0, c - width(row));
      const gap = Math.floor(free / (row.length + 1));
      const extra = free - gap * (row.length + 1);
      return packFrom(row, 0).map((x, i) => x + gap * (i + 1) + Math.floor(extra / 2));
    })],
    ["Remonter les modules (combler les trous)", () => (grid.compact(), persist())],
  ];
  $("align").onclick = (e) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    showMenu(r.left, r.bottom + 6, [
      "#Aligner les modules",
      ...ALIGN.slice(0, 1).map(([l, f]) => [l, f] as MenuEntry),
      "#Ligne par ligne",
      ...ALIGN.slice(1, 6).map(([l, f]) => [l, f] as MenuEntry),
      "-",
      ...ALIGN.slice(6).map(([l, f]) => [l, f] as MenuEntry),
    ]);
  };

  $("edit").onclick = () => {
    editing = !editing;
    grid.setStatic(!editing);
    host.classList.toggle("editing", editing);
    $("edit").textContent = editing ? "Terminer" : "Personnaliser";
    if (!editing) persist();
  };

  if (opts.minimal) {
    host.querySelector<HTMLElement>('[data-b="customize"]')!.onclick = opts.minimal.onCustomize;
    if (opts.minimal.startEditing) setTimeout(() => !editing && $("edit").click(), 50);
  }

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
  host.querySelector<HTMLElement>('[data-b="slots-corner"]')?.addEventListener("click", () => openSlots());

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
