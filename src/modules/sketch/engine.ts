/**
 * Dessin : le tableau (canvas infini). Pointer Events uniquement (souris,
 * stylet, tactile), points fusionnés (getCoalescedEvents) pour des traits
 * fluides et points prédits (getPredictedEvents) pour réduire la latence.
 *
 * Deux canvas superposés : le fond + les éléments enregistrés (redessinés
 * seulement quand ils changent ou que la vue bouge), et un calque léger pour
 * le trait en cours, les aperçus, la sélection et le curseur du pinceau.
 */

import {
  INK, bounds, closedShape, eraseFromStroke, hit, inBox, pointInPoly, recognize, samplePoints, scale, strokeIsClosed, strokePathD, translate,
  uid, unionBox, withNewId, recolor,
  type Box, type Item, type Note, type Page, type Shape, type ShapeKind, type Stroke, type StrokeTool, type TextItem,
} from "./model";
import { FONT, NOTE_FONT, NOTE_TEXT, drawBackground, drawItem, drawItems, measureText, palette, pencilPattern, resolve, setImageListener, textFont, type Pal, type View } from "./render";

export type Tool = "select" | "hand" | "pen" | "pencil" | "marker" | "eraser" | "shape" | "text" | "note" | "fill" | "picker";
export type SizeKey = "pen" | "pencil" | "marker" | "shape" | "eraser" | "text";

export interface Style {
  color: string;
  /** Couleur propre au surligneur (jaune par défaut). */
  markerColor: string;
  opacity: number;
  sizes: Record<SizeKey, number>;
  dash: boolean;
  fill: boolean;
  shape: ShapeKind;
  bold: boolean;
  eraser: "object" | "precise";
  noteColor: string;
}

export interface Prefs {
  penOnly: boolean;
  simPressure: boolean;
  curve: "soft" | "normal" | "firm";
  recognize: boolean;
  perfect: boolean;
}

export interface BoardOpts {
  mini?: boolean;
  style: () => Style;
  prefs: () => Prefs;
  /** Les éléments de la page ont changé (enregistrement, miniatures). */
  onChange: () => void;
  onSelection?: () => void;
  onView?: () => void;
  onPick?: (color: string) => void;
  onContext?: (x: number, y: number, item: Item | null) => void;
  onToast?: (msg: string, error?: boolean) => void;
}

const CURVE = { soft: 0.6, normal: 1, firm: 1.7 };
export const ZMIN = 0.25;
export const ZMAX = 4;
const HISTORY = 200;

const svgCursor = (path: string, hx: number, hy: number, fb: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke-linecap='round' stroke-linejoin='round'><path d='${path}' stroke='white' stroke-width='4'/><path d='${path}' stroke='black' stroke-width='1.6'/></svg>`)}") ${hx} ${hy}, ${fb}`;
const CURSORS: Record<Tool, string> = {
  select: "default",
  hand: "grab",
  pen: "none", pencil: "none", marker: "none", eraser: "none",
  shape: "crosshair",
  text: "text",
  note: "copy",
  fill: svgCursor("M3 21l2-6 9-9 4 4-9 9zM14 6l4 4M19 13c1.5 2 2 3 2 4a2 2 0 0 1-4 0c0-1 .5-2 2-4", 3, 21, "crosshair"),
  picker: svgCursor("M3 21l1-4 9-9 3 3-9 9zM13 8l2-2 3 3-2 2M15 6l2-2a2 2 0 0 1 3 3l-2 2", 3, 21, "crosshair"),
};

type Pt = { x: number; y: number };
type Gesture =
  | { k: "draw"; id: number; tool: StrokeTool; pts: number[]; pred: number[]; color: string; size: number; opacity: number; lx: number; ly: number; lt: number; sp: number; tilt: number; tiltN: number; still: number; anchor: Pt; shape: Shape | null; pen: boolean }
  | { k: "erase"; id: number; before: Item[]; lx: number; ly: number; changed: boolean }
  | { k: "shape"; id: number; x0: number; y0: number; cur: Shape | null }
  | { k: "pan"; id: number; sx: number; sy: number; ox: number; oy: number }
  | { k: "lasso"; id: number; poly: number[]; add: boolean }
  | { k: "move"; id: number; sx: number; sy: number; before: Item[]; orig: Item[]; moved: boolean }
  | { k: "resize"; id: number; handle: number; box: Box; before: Item[]; orig: Item[] };

export class Board {
  readonly el: HTMLElement;
  private c0: HTMLCanvasElement;
  private c1: HTMLCanvasElement;
  private x0: CanvasRenderingContext2D;
  private x1: CanvasRenderingContext2D;
  private editor: HTMLTextAreaElement | null = null;
  private editing: { item: TextItem | Note; isNew: boolean } | null = null;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private frame = 0;
  private dirty0 = true;
  private dirty1 = true;
  private g: Gesture | null = null;
  private touches = new Map<number, Pt>();
  private pinch: { d: number; mx: number; my: number; wx: number; wy: number; z: number } | null = null;
  private hover: { x: number; y: number; eraser: boolean } | null = null;
  private hist = new Map<string, { u: Item[][]; r: Item[][] }>();
  private ro: ResizeObserver;
  private mo: MutationObserver;
  private pal!: Pal;
  page!: Page;
  view: View = { ox: 0, oy: 0, z: 1 };
  tool: Tool = "pen";
  space = false;
  sel = new Set<string>();

  constructor(host: HTMLElement, private opts: BoardOpts) {
    this.el = document.createElement("div");
    this.el.className = "sk-board";
    this.el.innerHTML = `<canvas class="sk-c0" aria-hidden="true"></canvas><canvas class="sk-c1" role="img" aria-label="Zone de dessin"></canvas>`;
    host.appendChild(this.el);
    this.c0 = this.el.querySelector(".sk-c0")!;
    this.c1 = this.el.querySelector(".sk-c1")!;
    this.x0 = this.c0.getContext("2d", { alpha: false })!;
    this.x1 = this.c1.getContext("2d")!;
    const c = this.c1;
    c.addEventListener("pointerdown", this.onDown);
    c.addEventListener("pointermove", this.onMove);
    c.addEventListener("pointerup", this.onUp);
    c.addEventListener("pointercancel", this.onCancel);
    c.addEventListener("pointerleave", this.onLeave);
    c.addEventListener("contextmenu", this.onContext);
    c.addEventListener("dblclick", this.onDbl);
    if (!opts.mini) c.addEventListener("wheel", this.onWheel, { passive: false });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.el);
    // Thème changé : on relit les couleurs du papier et de l'encre.
    this.mo = new MutationObserver(() => this.refreshPalette());
    this.mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode", "style"] });
    setImageListener(() => this.redraw());
    this.resize();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.ro.disconnect();
    this.mo.disconnect();
    setImageListener(null);
    this.commitText();
    this.el.remove();
  }

  // ---------- Page, vue ----------

  setPage(p: Page, keepView = false) {
    this.commitText();
    this.page = p;
    this.sel.clear();
    this.g = null;
    this.refreshPalette();
    if (!keepView) {
      if (this.opts.mini) this.miniView();
      else if (p.view && this.W) this.view = { z: p.view.z, ox: this.W / 2 - p.view.cx * p.view.z, oy: this.H / 2 - p.view.cy * p.view.z };
      else if (p.items.length) this.fit();
      else this.view = { z: 1, ox: Math.round(this.W * 0.08), oy: Math.round(this.H * 0.1) };
    }
    this.opts.onSelection?.();
    this.opts.onView?.();
    this.redraw();
  }

  /** Mémorise la vue dans la page (rouverte au même endroit). */
  rememberView() {
    if (!this.page || !this.W || this.opts.mini) return;
    const v = this.view;
    this.page.view = { cx: Math.round((this.W / 2 - v.ox) / v.z), cy: Math.round((this.H / 2 - v.oy) / v.z), z: Math.round(v.z * 1000) / 1000 };
  }

  refreshPalette() {
    if (!this.page) return;
    this.pal = palette(this.page.bg);
    this.redraw();
  }

  get palette(): Pal {
    return this.pal;
  }

  private miniView() {
    // 800 unités de large ; tout le brouillon reste visible s'il déborde (calculé à l'ouverture, pas à chaque trait).
    let z = this.W / 800 || 1;
    const b = this.page && unionBox(this.page.items);
    if (b) z = Math.max(z / 2.5, Math.min(z, this.H / Math.max(1, b.y + b.h + 12), this.W / Math.max(1, b.x + b.w + 12)));
    this.view = { z, ox: 0, oy: 0 };
  }

  private resize() {
    const r = this.el.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (w === this.W && h === this.H && dpr === this.dpr) return;
    // Garde le centre de la vue au même endroit.
    if (this.W && !this.opts.mini) {
      this.view.ox += (w - this.W) / 2;
      this.view.oy += (h - this.H) / 2;
    }
    const first = !this.W;
    this.W = w;
    this.H = h;
    this.dpr = dpr;
    for (const c of [this.c0, this.c1]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    if (this.opts.mini) this.miniView();
    else if (first && this.page) this.setPage(this.page);
    this.redraw();
  }

  screenToWorld(x: number, y: number): Pt {
    return { x: (x - this.view.ox) / this.view.z, y: (y - this.view.oy) / this.view.z };
  }

  zoomAt(z: number, sx = this.W / 2, sy = this.H / 2) {
    z = Math.max(ZMIN, Math.min(ZMAX, z));
    const w = this.screenToWorld(sx, sy);
    this.view = { z, ox: sx - w.x * z, oy: sy - w.y * z };
    this.positionEditor();
    this.opts.onView?.();
    this.redraw();
  }

  /** « Ajuster » : tout le contenu (ou la sélection) dans la vue. */
  fit(items: Item[] = this.page?.items ?? []) {
    const b = unionBox(items) ?? { x: 0, y: 0, w: 960, h: 600 };
    // Marges : barre d'outils à gauche, barre de style en haut, pages et zoom en bas.
    const [l, t, r, btm] = this.opts.mini ? [12, 12, 12, 12] : [this.H <= 640 ? 136 : 88, 84, 32, 80];
    const aw = Math.max(80, this.W - l - r), ah = Math.max(80, this.H - t - btm);
    const z = Math.max(ZMIN, Math.min(2, aw / Math.max(1, b.w), ah / Math.max(1, b.h)));
    this.view = { z, ox: l + aw / 2 - (b.x + b.w / 2) * z, oy: t + ah / 2 - (b.y + b.h / 2) * z };
    this.positionEditor();
    this.opts.onView?.();
    this.redraw();
  }

  panBy(dx: number, dy: number) {
    this.view.ox += dx;
    this.view.oy += dy;
    this.positionEditor();
    this.opts.onView?.();
    this.redraw();
  }

  setTool(t: Tool) {
    this.commitText();
    if (t !== "select" && this.sel.size) {
      this.sel.clear();
      this.opts.onSelection?.();
    }
    this.tool = t;
    this.updateCursor();
    this.redrawOverlay();
  }

  updateCursor() {
    this.c1.style.cursor = this.g?.k === "pan" ? "grabbing" : this.space ? "grab" : CURSORS[this.tool];
  }

  // ---------- Historique ----------

  private h() {
    let x = this.hist.get(this.page.id);
    if (!x) this.hist.set(this.page.id, (x = { u: [], r: [] }));
    return x;
  }

  /** Remplace les éléments de la page (une étape d'annulation). */
  commit(next: Item[], before: Item[] = this.page.items) {
    const h = this.h();
    h.u.push(before);
    if (h.u.length > HISTORY) h.u.shift();
    h.r = [];
    this.page.items = next;
    this.changed();
  }

  canUndo = () => !!this.page && this.h().u.length > 0;
  canRedo = () => !!this.page && this.h().r.length > 0;

  undo() {
    this.commitText();
    const h = this.h();
    const prev = h.u.pop();
    if (!prev) return;
    h.r.push(this.page.items);
    this.page.items = prev;
    this.pruneSel();
    this.changed();
  }

  redo() {
    this.commitText();
    const h = this.h();
    const next = h.r.pop();
    if (!next) return;
    h.u.push(this.page.items);
    this.page.items = next;
    this.pruneSel();
    this.changed();
  }

  private pruneSel() {
    const ids = new Set(this.page.items.map((i) => i.id));
    for (const id of this.sel) if (!ids.has(id)) this.sel.delete(id);
    this.opts.onSelection?.();
  }

  private changed() {
    this.opts.onChange();
    this.redraw();
  }

  redraw() {
    this.dirty0 = true;
    this.dirty1 = true;
    this.schedule();
  }

  redrawOverlay() {
    this.dirty1 = true;
    this.schedule();
  }

  private schedule() {
    if (!this.frame) this.frame = requestAnimationFrame(this.paint);
  }

  // ---------- Sélection ----------

  selected(): Item[] {
    return this.page.items.filter((i) => this.sel.has(i.id));
  }

  select(ids: Iterable<string>) {
    this.sel = new Set(ids);
    this.opts.onSelection?.();
    this.redrawOverlay();
  }

  selectAll() {
    if (this.tool !== "select") this.setTool("select");
    this.select(this.page.items.map((i) => i.id));
  }

  deleteSelection() {
    if (!this.sel.size) return;
    this.commit(this.page.items.filter((i) => !this.sel.has(i.id)));
    this.select([]);
  }

  duplicateSelection(offset = 24) {
    const copies = this.selected().map((i) => translate(withNewId(i), offset, offset));
    if (!copies.length) return;
    this.commit([...this.page.items, ...copies]);
    this.select(copies.map((c) => c.id));
  }

  insert(items: Item[], selectThem = true) {
    if (!items.length) return;
    this.commit([...this.page.items, ...items]);
    if (selectThem) {
      if (this.tool !== "select") this.setTool("select");
      this.select(items.map((i) => i.id));
    }
  }

  recolorSelection(color: string) {
    if (!this.sel.size) return;
    this.commit(this.page.items.map((i) => (this.sel.has(i.id) ? recolor(i, color) : i)));
  }

  updateSelection(fn: (i: Item) => Item) {
    if (!this.sel.size) return;
    this.commit(this.page.items.map((i) => (this.sel.has(i.id) ? fn(i) : i)));
  }

  arrange(front: boolean) {
    if (!this.sel.size) return;
    const a = this.page.items.filter((i) => this.sel.has(i.id));
    const b = this.page.items.filter((i) => !this.sel.has(i.id));
    this.commit(front ? [...b, ...a] : [...a, ...b]);
  }

  nudge(dx: number, dy: number) {
    this.updateSelection((i) => translate(i, dx, dy));
  }

  clear() {
    if (!this.page.items.length) return;
    this.commit([]);
    this.select([]);
  }

  /** Élément le plus haut sous un point (coordonnées monde). */
  itemAt(x: number, y: number, inside = false): Item | null {
    const tol = 6 / this.view.z;
    const items = this.page.items;
    // Ordre d'affichage inverse : encre, puis surligneur, puis images.
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.type !== "image" && !(it.type === "stroke" && it.tool === "marker") && hit(it, x, y, tol, inside)) return it;
    }
    for (let i = items.length - 1; i >= 0; i--) if (items[i].type === "stroke" && hit(items[i], x, y, tol, inside)) return items[i];
    for (let i = items.length - 1; i >= 0; i--) if (items[i].type === "image" && hit(items[i], x, y, tol, inside)) return items[i];
    return null;
  }

  // ---------- Événements ----------

  private pos(e: PointerEvent | MouseEvent): Pt {
    const r = this.c1.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private pressure(e: PointerEvent, g: Extract<Gesture, { k: "draw" }>, sx: number, sy: number): number {
    const prefs = this.opts.prefs();
    if (e.pointerType === "pen") {
      let p = Math.pow(Math.max(0.04, Math.min(1, e.pressure || 0.04)), CURVE[prefs.curve]);
      if (g.tool === "pencil") {
        // Crayon penché : trait plus large et plus léger.
        const tilt = Math.min(80, Math.hypot(e.tiltX || 0, e.tiltY || 0));
        g.tilt += tilt;
        g.tiltN++;
        p *= 1 + tilt / 40;
      }
      return Math.round(p * 100) / 100;
    }
    if (!prefs.simPressure) return 0.5;
    // Pression simulée : plus on va vite, plus le trait s'affine.
    const dt = Math.max(1, e.timeStamp - g.lt);
    const v = Math.hypot(sx - g.lx, sy - g.ly) / dt;
    const target = 0.9 - Math.min(0.7, v * 0.3);
    g.sp += (target - g.sp) * 0.3;
    return Math.round(g.sp * 100) / 100;
  }

  private onDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button === 2) return;
    if (this.editing && this.editor && e.target !== this.editor) this.commitText();
    const p = this.pos(e);
    const prefs = this.opts.prefs();
    if (e.pointerType === "touch") {
      this.touches.set(e.pointerId, p);
      if (this.touches.size >= 2 && !this.opts.mini) {
        this.cancelGesture();
        this.startPinch();
        return;
      }
      if (prefs.penOnly) {
        if (this.opts.mini) return;
        this.g = { k: "pan", id: e.pointerId, sx: p.x, sy: p.y, ox: this.view.ox, oy: this.view.oy };
        this.c1.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (this.g) return;
    this.c1.setPointerCapture(e.pointerId);
    const w = this.screenToWorld(p.x, p.y);
    if (!this.opts.mini && (e.button === 1 || this.space || this.tool === "hand")) {
      e.preventDefault();
      this.g = { k: "pan", id: e.pointerId, sx: p.x, sy: p.y, ox: this.view.ox, oy: this.view.oy };
      this.updateCursor();
      return;
    }
    // Bout gomme du stylet ou bouton latéral : gomme tant qu'il est appuyé.
    const penEraser = e.pointerType === "pen" && (e.button === 5 || e.button === 2 || (e.buttons & 32) !== 0 || (e.buttons & 2) !== 0);
    const tool: Tool = penEraser ? "eraser" : this.tool;
    const st = this.opts.style();
    switch (tool) {
      case "pen": case "pencil": case "marker": {
        const g: Extract<Gesture, { k: "draw" }> = {
          k: "draw", id: e.pointerId, tool, pts: [], pred: [], color: tool === "marker" ? st.markerColor : st.color, size: st.sizes[tool], opacity: tool === "marker" ? Math.min(st.opacity, 0.45) : st.opacity,
          lx: p.x, ly: p.y, lt: e.timeStamp, sp: 0.6, tilt: 0, tiltN: 0, still: 0, anchor: p, shape: null, pen: e.pointerType === "pen",
        };
        g.pts.push(round(w.x), round(w.y), this.pressure(e, g, p.x, p.y));
        this.g = g;
        this.armRecognition(g);
        break;
      }
      case "eraser":
        this.g = { k: "erase", id: e.pointerId, before: this.page.items, lx: w.x, ly: w.y, changed: false };
        this.eraseAt(w.x, w.y, w.x, w.y);
        break;
      case "shape":
        this.g = { k: "shape", id: e.pointerId, x0: w.x, y0: w.y, cur: null };
        break;
      case "select":
        this.selectDown(e, p, w);
        break;
      case "text": {
        const it = this.itemAt(w.x, w.y);
        if (it && it.type === "text") this.editText(it, false);
        else this.newText(w.x, w.y);
        break;
      }
      case "note": {
        const it = this.itemAt(w.x, w.y);
        if (it && it.type === "note") this.editText(it, false);
        else {
          const n: Note = { id: uid(), type: "note", x: round(w.x - 110), y: round(w.y - 24), w: 220, h: 200, text: "", color: st.noteColor };
          this.editText(n, true);
        }
        break;
      }
      case "fill":
        this.fillAt(w.x, w.y);
        break;
      case "picker":
        this.pickAt(w.x, w.y, p.x, p.y);
        break;
    }
    this.updateCursor();
    this.redrawOverlay();
  };

  private onMove = (e: PointerEvent) => {
    const p = this.pos(e);
    if (e.pointerType === "touch" && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, p);
      if (this.pinch) return this.movePinch();
    }
    const g = this.g;
    if (!g || g.id !== e.pointerId) {
      // Survol (souris ou stylet au-dessus de l'écran) : aperçu de la taille du pinceau.
      if (e.pointerType !== "touch") {
        this.hover = { x: p.x, y: p.y, eraser: e.pointerType === "pen" && (e.buttons & 32) !== 0 };
        this.redrawOverlay();
      }
      return;
    }
    this.hover = e.pointerType !== "touch" ? { x: p.x, y: p.y, eraser: g.k === "erase" } : null;
    const evs = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
    const list = evs.length ? evs : [e];
    switch (g.k) {
      case "draw": {
        for (const ce of list) {
          const q = this.pos(ce);
          if (Math.hypot(q.x - g.lx, q.y - g.ly) < 0.6) continue;
          const w = this.screenToWorld(q.x, q.y);
          const pr = this.pressure(ce, g, q.x, q.y);
          g.pts.push(round(w.x), round(w.y), pr);
          g.lx = q.x;
          g.ly = q.y;
          g.lt = ce.timeStamp;
        }
        // Points prédits : dessinés tout de suite, jamais enregistrés.
        g.pred = [];
        const pred = typeof e.getPredictedEvents === "function" ? e.getPredictedEvents() : [];
        const lastP = g.pts[g.pts.length - 1];
        for (const pe of pred.slice(0, 3)) {
          const q = this.pos(pe);
          const w = this.screenToWorld(q.x, q.y);
          g.pred.push(w.x, w.y, lastP);
        }
        if (Math.hypot(p.x - g.anchor.x, p.y - g.anchor.y) > 6) {
          g.anchor = p;
          g.shape = null;
          this.armRecognition(g);
        }
        break;
      }
      case "erase":
        for (const ce of list) {
          const q = this.pos(ce);
          const w = this.screenToWorld(q.x, q.y);
          this.eraseAt(g.lx, g.ly, w.x, w.y);
          g.lx = w.x;
          g.ly = w.y;
        }
        break;
      case "shape": {
        const w = this.screenToWorld(p.x, p.y);
        g.cur = this.makeShape(g.x0, g.y0, w.x, w.y, e.shiftKey);
        break;
      }
      case "pan":
        this.view.ox = g.ox + p.x - g.sx;
        this.view.oy = g.oy + p.y - g.sy;
        this.positionEditor();
        this.opts.onView?.();
        this.dirty0 = true;
        break;
      case "lasso": {
        const w = this.screenToWorld(p.x, p.y);
        g.poly.push(w.x, w.y);
        break;
      }
      case "move": {
        const w = this.screenToWorld(p.x, p.y);
        const dx = w.x - g.sx, dy = w.y - g.sy;
        if (!g.moved && Math.hypot(dx, dy) * this.view.z < 3) break;
        g.moved = true;
        const moved = new Map(g.orig.map((i) => [i.id, translate(i, dx, dy)]));
        this.page.items = g.before.map((i) => moved.get(i.id) ?? i);
        this.dirty0 = true;
        break;
      }
      case "resize": {
        const w = this.screenToWorld(p.x, p.y);
        const b = g.box;
        // Coin opposé fixe. Maj : garder les proportions.
        const ax = g.handle === 0 || g.handle === 3 ? b.x + b.w : b.x;
        const ay = g.handle === 0 || g.handle === 1 ? b.y + b.h : b.y;
        const fx = g.handle === 0 || g.handle === 3 ? -1 : 1;
        const fy = g.handle === 0 || g.handle === 1 ? -1 : 1;
        let sx = Math.max(0.02, (fx * (w.x - ax)) / Math.max(1, b.w));
        let sy = Math.max(0.02, (fy * (w.y - ay)) / Math.max(1, b.h));
        const keep = e.shiftKey || g.orig.some((i) => i.type === "image" || i.type === "text");
        if (keep) sx = sy = Math.max(sx, sy);
        const scaled = new Map(g.orig.map((i) => [i.id, scale(i, ax, ay, sx, sy)]));
        this.page.items = g.before.map((i) => scaled.get(i.id) ?? i);
        this.dirty0 = true;
        break;
      }
    }
    this.redrawOverlay();
  };

  private onUp = (e: PointerEvent) => {
    if (e.pointerType === "touch") {
      this.touches.delete(e.pointerId);
      if (this.pinch) {
        if (this.touches.size < 2) this.pinch = null;
        return;
      }
    }
    const g = this.g;
    if (!g || g.id !== e.pointerId) return;
    this.g = null;
    clearTimeout(this.stillTimer);
    switch (g.k) {
      case "draw": {
        if (g.shape) {
          this.commit([...this.page.items, g.shape]);
          break;
        }
        let opacity = g.opacity;
        if (g.tool === "pencil" && g.tiltN) opacity = Math.round(opacity * (1 - g.tilt / g.tiltN / 160) * 100) / 100;
        const s: Stroke = { id: uid(), type: "stroke", tool: g.tool, color: g.color, size: g.size, opacity, pts: g.pts };
        this.commit([...this.page.items, s]);
        break;
      }
      case "erase":
        if (g.changed) {
          const now = this.page.items;
          this.page.items = g.before;
          this.commit(now, g.before);
        }
        break;
      case "shape":
        if (g.cur && Math.hypot(g.cur.x2 - g.cur.x1, g.cur.y2 - g.cur.y1) * this.view.z > 4) this.commit([...this.page.items, g.cur]);
        break;
      case "lasso":
        this.finishLasso(g);
        break;
      case "move":
        if (g.moved) {
          const now = this.page.items;
          this.page.items = g.before;
          this.commit(now, g.before);
        }
        break;
      case "resize": {
        const now = this.page.items;
        this.page.items = g.before;
        if (now !== g.before) this.commit(now, g.before);
        break;
      }
      case "pan":
        this.opts.onView?.();
        break;
    }
    this.updateCursor();
    this.redraw();
  };

  private onCancel = (e: PointerEvent) => {
    this.touches.delete(e.pointerId);
    if (this.touches.size < 2) this.pinch = null;
    if (this.g?.id === e.pointerId) this.cancelGesture();
  };

  private onLeave = (e: PointerEvent) => {
    if (e.pointerType !== "touch" && !this.g) {
      this.hover = null;
      this.redrawOverlay();
    }
  };

  private onContext = (e: MouseEvent) => {
    e.preventDefault();
    if (this.opts.mini || this.g) return;
    const p = this.pos(e);
    const w = this.screenToWorld(p.x, p.y);
    const it = this.itemAt(w.x, w.y);
    if (it && !this.sel.has(it.id)) {
      if (this.tool !== "select") this.setTool("select");
      this.select([it.id]);
    }
    this.opts.onContext?.(e.clientX, e.clientY, it);
  };

  private onDbl = (e: MouseEvent) => {
    if (this.opts.mini || (this.tool !== "select" && this.tool !== "text")) return;
    const p = this.pos(e);
    const w = this.screenToWorld(p.x, p.y);
    const it = this.itemAt(w.x, w.y);
    if (it && (it.type === "text" || it.type === "note")) this.editText(it, false);
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? this.H : 1;
    const dx = e.deltaX * unit, dy = e.deltaY * unit;
    if (e.ctrlKey || e.metaKey) {
      const p = this.pos(e);
      this.zoomAt(this.view.z * Math.exp(-dy * 0.0025), p.x, p.y);
    } else if (e.shiftKey && !dx) this.panBy(-dy, 0);
    else this.panBy(-dx, -dy);
  };

  private cancelGesture() {
    const g = this.g;
    this.g = null;
    clearTimeout(this.stillTimer);
    if (g && (g.k === "erase" || g.k === "move" || g.k === "resize")) this.page.items = g.before;
    this.redraw();
  }

  private startPinch() {
    const [a, b] = [...this.touches.values()];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const w = this.screenToWorld(mx, my);
    this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx, my, wx: w.x, wy: w.y, z: this.view.z };
  }

  private movePinch() {
    const pz = this.pinch!;
    const [a, b] = [...this.touches.values()];
    if (!b) return;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const z = Math.max(ZMIN, Math.min(ZMAX, pz.z * (Math.hypot(a.x - b.x, a.y - b.y) / pz.d)));
    this.view = { z, ox: mx - pz.wx * z, oy: my - pz.wy * z };
    this.positionEditor();
    this.opts.onView?.();
    this.redraw();
  }

  // ---------- Outils ----------

  private stillTimer = 0;
  /** Reconnaissance de formes : stylet immobile ~0,6 s à la fin du trait. */
  private armRecognition(g: Extract<Gesture, { k: "draw" }>) {
    clearTimeout(this.stillTimer);
    if (!this.opts.prefs().recognize || g.tool !== "pen" || this.opts.mini) return;
    this.stillTimer = window.setTimeout(() => {
      if (this.g !== g) return;
      const r = recognize(g.pts);
      if (!r) return;
      g.shape = { id: uid(), type: "shape", kind: r.kind, x1: r.x1, y1: r.y1, x2: r.x2, y2: r.y2, color: g.color, size: Math.max(1, g.size * 0.75), opacity: g.opacity, dash: false, fill: null, fillOpacity: 0.25 };
      this.redrawOverlay();
    }, 600);
  }

  private makeShape(x0: number, y0: number, x1: number, y1: number, shift: boolean): Shape {
    const st = this.opts.style();
    const constrain = this.opts.prefs().perfect !== shift;
    let dx = x1 - x0, dy = y1 - y0;
    if (constrain) {
      if (st.shape === "line" || st.shape === "arrow") {
        const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
        const l = Math.hypot(dx, dy);
        dx = Math.cos(a) * l;
        dy = Math.sin(a) * l;
      } else {
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        dx = Math.sign(dx || 1) * m;
        dy = Math.sign(dy || 1) * m;
      }
    }
    return {
      id: uid(), type: "shape", kind: st.shape, x1: round(x0), y1: round(y0), x2: round(x0 + dx), y2: round(y0 + dy),
      color: st.color, size: st.sizes.shape, opacity: st.opacity, dash: st.dash, fill: st.fill ? st.color : null, fillOpacity: 0.22,
    };
  }

  private eraseAt(ax: number, ay: number, bx: number, by: number) {
    const g = this.g as Extract<Gesture, { k: "erase" }>;
    const r = this.opts.style().sizes.eraser / 2 / this.view.z;
    const precise = this.opts.style().eraser === "precise";
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / Math.max(0.5, r / 2)));
    let items = this.page.items;
    let changed = false;
    for (let s = 0; s <= steps; s++) {
      const x = ax + ((bx - ax) * s) / steps, y = ay + ((by - ay) * s) / steps;
      const next: Item[] = [];
      for (const it of items) {
        // Les images et les post-it ne s'effacent pas à la gomme (Sélection + Suppr).
        if (it.type === "image" || it.type === "note" || !inBox(bounds(it), x, y, r)) {
          next.push(it);
          continue;
        }
        if (precise && it.type === "stroke") {
          const parts = eraseFromStroke(it, x, y, r);
          if (parts) {
            next.push(...parts);
            changed = true;
          } else next.push(it);
        } else if (hit(it, x, y, r)) changed = true;
        else next.push(it);
      }
      items = next;
    }
    if (changed) {
      this.page.items = items;
      g.changed = true;
      this.dirty0 = true;
    }
  }

  private selectDown(e: PointerEvent, p: Pt, w: Pt) {
    const sel = this.selected();
    const box = unionBox(sel);
    if (box) {
      const h = this.handleAt(box, p.x, p.y, e.pointerType === "touch" ? 22 : 12);
      if (h >= 0) {
        this.g = { k: "resize", id: e.pointerId, handle: h, box, before: this.page.items, orig: sel };
        return;
      }
    }
    const it = this.itemAt(w.x, w.y);
    if (it) {
      if (e.shiftKey) {
        const ids = new Set(this.sel);
        if (ids.has(it.id)) ids.delete(it.id);
        else ids.add(it.id);
        this.select(ids);
      } else if (!this.sel.has(it.id)) this.select([it.id]);
      this.g = { k: "move", id: e.pointerId, sx: w.x, sy: w.y, before: this.page.items, orig: this.selected(), moved: false };
      return;
    }
    if (box && inBox(box, w.x, w.y) && !e.shiftKey) {
      this.g = { k: "move", id: e.pointerId, sx: w.x, sy: w.y, before: this.page.items, orig: sel, moved: false };
      return;
    }
    if (!e.shiftKey) this.select([]);
    this.g = { k: "lasso", id: e.pointerId, poly: [w.x, w.y], add: e.shiftKey };
  }

  private finishLasso(g: Extract<Gesture, { k: "lasso" }>) {
    if (g.poly.length < 6) return;
    const ids = new Set(g.add ? this.sel : []);
    for (const it of this.page.items) {
      const pts = samplePoints(it);
      let inside = 0;
      for (let i = 0; i < pts.length; i += 2) if (pointInPoly(g.poly, pts[i], pts[i + 1])) inside++;
      if (inside / (pts.length / 2) >= 0.5) ids.add(it.id);
    }
    this.select(ids);
  }

  /** Poignées de redimensionnement (0 haut-gauche, 1 haut-droite, 2 bas-droite, 3 bas-gauche). */
  private handlesOf(b: Box): Pt[] {
    const v = this.view;
    const x0 = b.x * v.z + v.ox - 6, y0 = b.y * v.z + v.oy - 6, x1 = (b.x + b.w) * v.z + v.ox + 6, y1 = (b.y + b.h) * v.z + v.oy + 6;
    return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  }

  private handleAt(b: Box, x: number, y: number, r: number): number {
    return this.handlesOf(b).findIndex((h) => Math.abs(h.x - x) <= r && Math.abs(h.y - y) <= r);
  }

  private fillAt(x: number, y: number) {
    const it = this.itemAt(x, y, true);
    const st = this.opts.style();
    if (it?.type === "shape" && closedShape(it)) this.commit(this.page.items.map((i) => (i === it ? { ...it, fill: st.color, fillOpacity: st.opacity } : i)));
    else if (it?.type === "stroke" && strokeIsClosed(it)) this.commit(this.page.items.map((i) => (i === it ? { ...it, fill: st.color } : i)));
    else if (it?.type === "text") this.commit(this.page.items.map((i) => (i === it ? { ...it, color: st.color } : i)));
    else if (it?.type === "note") this.commit(this.page.items.map((i) => (i === it ? { ...it, color: st.noteColor } : i)));
    else this.opts.onToast?.("Clique dans une forme fermée (rectangle, cercle, triangle ou tracé qui se rejoint).");
  }

  private pickAt(x: number, y: number, sx: number, sy: number) {
    const it = this.itemAt(x, y, true);
    let color: string | null = null;
    if (it?.type === "shape" && it.fill && !hit(it, x, y, 6 / this.view.z, false)) color = it.fill;
    else if (it && it.type !== "image") color = it.color;
    if (!color) {
      try {
        const d = this.x0.getImageData(Math.round(sx * this.dpr), Math.round(sy * this.dpr), 1, 1).data;
        color = `#${[d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
      } catch {
        color = null;
      }
    }
    if (color) this.opts.onPick?.(color);
  }

  // ---------- Texte et post-it ----------

  private newText(x: number, y: number) {
    const st = this.opts.style();
    const t: TextItem = { id: uid(), type: "text", x: round(x), y: round(y - st.sizes.text * 0.65), w: 10, h: st.sizes.text * 1.3, text: "", size: st.sizes.text, bold: st.bold, color: st.color };
    this.editText(t, true);
  }

  isEditing = () => !!this.editing;

  editText(item: TextItem | Note, isNew: boolean) {
    this.commitText();
    this.editing = { item, isNew };
    const ta = document.createElement("textarea");
    ta.className = `sk-editor ${item.type === "note" ? "sk-editor-note" : ""}`;
    ta.value = item.text;
    ta.spellcheck = true;
    ta.setAttribute("aria-label", item.type === "note" ? "Texte du post-it" : "Texte");
    ta.placeholder = item.type === "note" ? "Écris ici…" : "Tape ton texte";
    this.el.appendChild(ta);
    this.editor = ta;
    ta.addEventListener("input", () => this.positionEditor());
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        this.commitText();
      }
    });
    ta.addEventListener("blur", () => setTimeout(() => this.editor === ta && this.commitText(), 0));
    this.positionEditor();
    this.redraw();
    requestAnimationFrame(() => ta.focus());
  }

  private positionEditor() {
    const ta = this.editor;
    const ed = this.editing;
    if (!ta || !ed) return;
    const v = this.view;
    const it = ed.item;
    ta.style.left = `${it.x * v.z + v.ox}px`;
    ta.style.top = `${it.y * v.z + v.oy}px`;
    if (it.type === "note") {
      Object.assign(ta.style, {
        width: `${it.w * v.z}px`, height: `${it.h * v.z}px`, fontSize: `${NOTE_FONT * v.z}px`, padding: `${16 * v.z}px`,
        background: it.color, color: NOTE_TEXT, borderRadius: `${10 * v.z}px`, font: `600 ${NOTE_FONT * v.z}px/${1.35} ${FONT}`,
      });
    } else {
      const m = measureText(ta.value || ta.placeholder, it.size, it.bold);
      Object.assign(ta.style, {
        width: `${(m.w + it.size) * v.z}px`, height: `${(m.h + it.size * 0.3) * v.z}px`, font: textFont(it.size * v.z, it.bold), lineHeight: "1.3",
        color: resolve(it.color, this.pal), padding: "0",
      });
    }
  }

  commitText() {
    const ed = this.editing;
    const ta = this.editor;
    if (!ed || !ta) return;
    this.editing = null;
    this.editor = null;
    const text = ta.value.replace(/\s+$/, "");
    ta.remove();
    const it = ed.item;
    const exists = this.page.items.some((i) => i.id === it.id);
    if (!text.trim() && it.type === "text") {
      if (exists) this.commit(this.page.items.filter((i) => i.id !== it.id));
      else this.redraw();
      return;
    }
    let next: Item;
    if (it.type === "text") {
      const m = measureText(text, it.size, it.bold);
      next = { ...it, text, w: m.w, h: m.h };
    } else next = { ...it, text };
    if (exists) {
      if (text === it.text) return this.redraw();
      this.commit(this.page.items.map((i) => (i.id === it.id ? next : i)));
    } else this.commit([...this.page.items, next]);
  }

  // ---------- Rendu ----------

  private paint = () => {
    this.frame = 0;
    if (!this.page || !this.pal) return;
    const { dpr, view: v } = this;
    if (this.dirty0) {
      this.dirty0 = false;
      const c = this.x0;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawBackground(c, this.page.bg, this.pal, v, this.W, this.H);
      c.setTransform(dpr * v.z, 0, 0, dpr * v.z, dpr * v.ox, dpr * v.oy);
      const vis = { x: -v.ox / v.z, y: -v.oy / v.z, w: this.W / v.z, h: this.H / v.z };
      const skip = new Set<string>();
      if (this.editing) skip.add(this.editing.item.id);
      drawItems(c, this.page.items, this.pal, vis, skip);
    }
    if (this.dirty1) {
      this.dirty1 = false;
      this.paintOverlay();
    }
  };

  private paintOverlay() {
    const c = this.x1;
    const { dpr, view: v } = this;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.c1.width, this.c1.height);
    c.setTransform(dpr * v.z, 0, 0, dpr * v.z, dpr * v.ox, dpr * v.oy);
    const g = this.g;
    if (g?.k === "draw") {
      if (g.shape) drawItem(c, g.shape, this.pal);
      else {
        const pts = g.pred.length ? g.pts.concat(g.pred) : g.pts;
        const path = new Path2D(strokePathD(pts, g.size, g.tool, false));
        const color = resolve(g.color, this.pal);
        c.globalAlpha = g.opacity;
        c.fillStyle = g.tool === "pencil" ? pencilPattern(c, color) : color;
        c.fill(path);
        c.globalAlpha = 1;
      }
    } else if (g?.k === "shape" && g.cur) drawItem(c, g.cur, this.pal);
    else if (g?.k === "lasso" && g.poly.length > 2) {
      c.beginPath();
      c.moveTo(g.poly[0], g.poly[1]);
      for (let i = 2; i < g.poly.length; i += 2) c.lineTo(g.poly[i], g.poly[i + 1]);
      c.closePath();
      c.fillStyle = "rgba(91,91,246,0.08)";
      c.fill();
      c.lineWidth = 1.5 / v.z;
      c.setLineDash([6 / v.z, 5 / v.z]);
      c.strokeStyle = this.accent();
      c.stroke();
      c.setLineDash([]);
    }
    // Sélection : cadre + poignées (en pixels écran).
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const box = this.tool === "select" ? unionBox(this.selected()) : null;
    if (box && g?.k !== "lasso") {
      const x = box.x * v.z + v.ox - 6, y = box.y * v.z + v.oy - 6, w = box.w * v.z + 12, h = box.h * v.z + 12;
      c.strokeStyle = this.accent();
      c.lineWidth = 1.5;
      c.setLineDash([5, 4]);
      c.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
      c.setLineDash([]);
      for (const hd of this.handlesOf(box)) {
        c.fillStyle = "#fff";
        c.beginPath();
        c.arc(hd.x, hd.y, 6, 0, Math.PI * 2);
        c.fill();
        c.lineWidth = 2;
        c.stroke();
      }
    }
    // Curseur du pinceau (taille réelle).
    const hv = this.hover;
    const drawing = this.tool === "pen" || this.tool === "pencil" || this.tool === "marker" || this.tool === "eraser";
    if (hv && (drawing || hv.eraser) && !this.space) {
      const st = this.opts.style();
      const eraser = hv.eraser || this.tool === "eraser" || g?.k === "erase";
      const r = eraser ? st.sizes.eraser / 2 : (st.sizes[this.tool as SizeKey] * v.z) / 2;
      c.lineWidth = 1;
      c.strokeStyle = "rgba(255,255,255,0.9)";
      c.beginPath();
      c.arc(hv.x, hv.y, Math.max(2, r) + 1, 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = "rgba(0,0,0,0.75)";
      c.beginPath();
      c.arc(hv.x, hv.y, Math.max(2, r), 0, Math.PI * 2);
      c.stroke();
      if (!eraser && g?.k !== "draw") {
        c.fillStyle = resolve(this.tool === "marker" ? st.markerColor : st.color, this.pal);
        c.globalAlpha = 0.35;
        c.beginPath();
        c.arc(hv.x, hv.y, Math.max(1.5, r), 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 1;
      }
    }
  }

  private accentCache = "";
  private accent(): string {
    return (this.accentCache ||= getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#5B5BF6");
  }

  /** Couleur de l'encre automatique sur le fond courant. */
  inkColor(): string {
    return this.pal?.ink ?? "#1C1A17";
  }

  get size() {
    return { w: this.W, h: this.H };
  }
}

const round = (v: number) => Math.round(v * 100) / 100;
export { INK };
