/**
 * Dessin : rendu (canvas 2D et SVG) des fonds et des éléments.
 * Les chemins sont calculés une fois par élément (cache par objet) puis
 * remplis à chaque image avec la transformation de la vue : net à tout zoom.
 */

import {
  INK, bounds, centerlineD, closedShape, intersects, shapePathD, strokeIsClosed, strokePathD, unionBox,
  type Bg, type Box, type Item, type Note, type Page, type Shape, type Stroke, type TextItem,
} from "./model";

export interface Pal { paper: string; ink: string; grid: string; margin: string; dark: boolean }

export const BACKGROUNDS: [Bg, string][] = [
  ["blank", "Blanc"], ["grid", "Quadrillage"], ["dots", "Points"], ["lines", "Lignes"], ["chalk", "Tableau noir"], ["white", "Tableau blanc"],
];

/** « Blanc » suit le thème : en mode sombre, c'est un fond uni sombre. */
export const bgLabel = (bg: Bg) => (bg === "blank" && themeDark() ? "Uni" : BACKGROUNDS.find(([b]) => b === bg)?.[1] ?? "Fond");

const cssVar = (name: string, fb: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb;
export const themeDark = () => document.documentElement.dataset.mode === "dark";

/** Couleurs d'un fond selon le thème (papier = surface du thème, encre = texte du thème). */
export function palette(bg: Bg, dark = themeDark()): Pal {
  if (bg === "chalk") return { paper: "#26332F", ink: "#F2EEE3", grid: "rgba(242,238,227,0.07)", margin: "rgba(255,140,140,0.25)", dark: true };
  if (bg === "white") return { paper: "#FCFCFA", ink: "#1C1A17", grid: "rgba(28,26,23,0.07)", margin: "rgba(224,35,79,0.3)", dark: false };
  const paper = cssVar("--surface", dark ? "#1F1C18" : "#FFFFFF");
  const ink = cssVar("--text", dark ? "#F3EFE8" : "#1C1A17");
  return {
    paper, ink, dark,
    grid: dark ? "rgba(243,239,232,0.09)" : "rgba(28,26,23,0.085)",
    margin: dark ? "rgba(255,90,114,0.35)" : "rgba(224,35,79,0.35)",
  };
}

export const resolve = (c: string, pal: Pal) => (c === INK ? pal.ink : c);

export interface View { ox: number; oy: number; z: number }
const GRID = 32;

/** Fond en coordonnées écran (le contexte n'a que la mise à l'échelle HiDPI). */
export function drawBackground(ctx: CanvasRenderingContext2D, bg: Bg, pal: Pal, v: View, w: number, h: number, transparent = false) {
  if (!transparent) {
    ctx.fillStyle = pal.paper;
    ctx.fillRect(0, 0, w, h);
  }
  if (bg === "blank" || bg === "white" || bg === "chalk") return;
  let step = GRID * v.z;
  while (step < 12) step *= 2;
  const sx = ((v.ox % step) + step) % step, sy = ((v.oy % step) + step) % step;
  if (bg === "grid") {
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = sx; x < w; x += step) (ctx.moveTo(Math.round(x) + 0.5, 0), ctx.lineTo(Math.round(x) + 0.5, h));
    for (let y = sy; y < h; y += step) (ctx.moveTo(0, Math.round(y) + 0.5), ctx.lineTo(w, Math.round(y) + 0.5));
    ctx.stroke();
  } else if (bg === "dots") {
    ctx.fillStyle = pal.grid.replace(/[\d.]+\)$/, (m) => `${Math.min(0.5, parseFloat(m) * 2.6)})`);
    const r = Math.max(1, Math.min(2, v.z * 1.4));
    for (let x = sx; x < w; x += step) for (let y = sy; y < h; y += step) ctx.fillRect(x - r / 2, y - r / 2, r, r);
  } else if (bg === "lines") {
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = sy; y < h; y += step) (ctx.moveTo(0, Math.round(y) + 0.5), ctx.lineTo(w, Math.round(y) + 0.5));
    ctx.stroke();
    // Marge du cahier.
    const mx = v.ox + 64 * v.z;
    if (mx > 0 && mx < w) {
      ctx.strokeStyle = pal.margin;
      ctx.beginPath();
      ctx.moveTo(Math.round(mx) + 0.5, 0);
      ctx.lineTo(Math.round(mx) + 0.5, h);
      ctx.stroke();
    }
  }
}

// ---------- Chemins en cache ----------

const pathCache = new WeakMap<Item, { d: string; p: Path2D; fill?: Path2D }>();
export function pathsOf(it: Stroke | Shape): { d: string; p: Path2D; fill?: Path2D } {
  let c = pathCache.get(it);
  if (!c) {
    const d = it.type === "stroke" ? strokePathD(it.pts, it.size, it.tool, true, it.taper) : shapePathD(it);
    c = { d, p: new Path2D(d) };
    if (it.type === "stroke" && it.fill && strokeIsClosed(it)) c.fill = new Path2D(centerlineD(it.pts));
    pathCache.set(it, c);
  }
  return c;
}

// ---------- Crayon : grain ----------

const grain = new Map<string, CanvasPattern | null>();
export function pencilPattern(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | string {
  let p = grain.get(color);
  if (p === undefined) {
    const c = document.createElement("canvas");
    c.width = c.height = 48;
    const g = c.getContext("2d")!;
    g.fillStyle = color;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 48 * 48; i++) {
      g.globalAlpha = 0.35 + rnd() * 0.65;
      g.fillRect(i % 48, Math.floor(i / 48), 1, 1);
    }
    p = ctx.createPattern(c, "repeat");
    grain.set(color, p);
    if (grain.size > 64) grain.delete(grain.keys().next().value!);
  }
  return p ?? color;
}

// ---------- Images ----------

const images = new Map<string, HTMLImageElement>();
let onImageLoad: (() => void) | null = null;
export const setImageListener = (fn: (() => void) | null) => (onImageLoad = fn);
export function imageFor(src: string): HTMLImageElement {
  let im = images.get(src);
  if (!im) {
    im = new Image();
    im.decoding = "async";
    im.onload = () => onImageLoad?.();
    im.src = src;
    images.set(src, im);
  }
  return im;
}

// ---------- Texte ----------

export const FONT = `"Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif`;
export const textFont = (size: number, bold: boolean) => `${bold ? 800 : 500} ${size}px ${FONT}`;
let measurer: CanvasRenderingContext2D | null = null;
export function measureText(text: string, size: number, bold: boolean): { w: number; h: number } {
  measurer ??= document.createElement("canvas").getContext("2d")!;
  measurer.font = textFont(size, bold);
  const lines = text.split("\n");
  const w = Math.max(size * 0.5, ...lines.map((l) => measurer!.measureText(l).width));
  return { w: Math.ceil(w) + 2, h: Math.ceil(lines.length * size * 1.3) };
}

export const NOTE_FONT = 17;
export function wrapLines(text: string, maxW: number, font: string): string[] {
  measurer ??= document.createElement("canvas").getContext("2d")!;
  measurer.font = font;
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (measurer.measureText(next).width > maxW && line.trim()) {
        out.push(line.trimEnd());
        line = word.trimStart();
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

export const NOTE_TEXT = "#2E2300";

// ---------- Éléments ----------

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, pal: Pal) {
  const c = pathsOf(s);
  const color = resolve(s.color, pal);
  // Surligneur : un peu plus couvrant sur fond sombre (sinon il paraît terne).
  ctx.globalAlpha = s.tool === "marker" && pal.dark ? Math.min(0.7, s.opacity * 1.4) : s.opacity;
  if (c.fill && s.fill) {
    ctx.fillStyle = resolve(s.fill, pal);
    ctx.fill(c.fill);
  }
  ctx.fillStyle = s.tool === "pencil" ? pencilPattern(ctx, color) : color;
  ctx.fill(c.p);
  ctx.globalAlpha = 1;
}

function drawShape(ctx: CanvasRenderingContext2D, s: Shape, pal: Pal) {
  const c = pathsOf(s);
  if (s.fill && closedShape(s)) {
    ctx.globalAlpha = s.fillOpacity * s.opacity;
    ctx.fillStyle = resolve(s.fill, pal);
    ctx.fill(c.p);
  }
  ctx.globalAlpha = s.opacity;
  ctx.strokeStyle = resolve(s.color, pal);
  ctx.lineWidth = s.size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash(s.dash ? [s.size * 2.6, s.size * 2.2] : []);
  ctx.stroke(c.p);
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

function drawText(ctx: CanvasRenderingContext2D, t: TextItem, pal: Pal) {
  ctx.font = textFont(t.size, t.bold);
  ctx.fillStyle = resolve(t.color, pal);
  ctx.textBaseline = "top";
  t.text.split("\n").forEach((line, i) => ctx.fillText(line, t.x, t.y + i * t.size * 1.3 + t.size * 0.15));
}

function drawNote(ctx: CanvasRenderingContext2D, n: Note) {
  ctx.save();
  ctx.shadowColor = "rgba(40,30,10,0.18)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = n.color;
  ctx.beginPath();
  ctx.roundRect(n.x, n.y, n.w, n.h, 10);
  ctx.fill();
  ctx.restore();
  // Coin replié.
  ctx.fillStyle = "rgba(0,0,0,0.07)";
  ctx.beginPath();
  ctx.moveTo(n.x + n.w - 26, n.y + n.h);
  ctx.lineTo(n.x + n.w, n.y + n.h - 26);
  ctx.lineTo(n.x + n.w, n.y + n.h - 10);
  ctx.quadraticCurveTo(n.x + n.w, n.y + n.h, n.x + n.w - 10, n.y + n.h);
  ctx.closePath();
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.rect(n.x, n.y, n.w, n.h);
  ctx.clip();
  const font = `600 ${NOTE_FONT}px ${FONT}`;
  ctx.font = font;
  ctx.fillStyle = NOTE_TEXT;
  ctx.textBaseline = "top";
  wrapLines(n.text, n.w - 32, font).forEach((l, i) => ctx.fillText(l, n.x + 16, n.y + 16 + NOTE_FONT * 0.175 + i * NOTE_FONT * 1.35));
  ctx.restore();
}

function drawImage(ctx: CanvasRenderingContext2D, it: Extract<Item, { type: "image" }>) {
  const im = imageFor(it.src);
  if (im.complete && im.naturalWidth) ctx.drawImage(im, it.x, it.y, it.w, it.h);
  else {
    ctx.fillStyle = "rgba(127,127,127,0.15)";
    ctx.fillRect(it.x, it.y, it.w, it.h);
  }
}

export function drawItem(ctx: CanvasRenderingContext2D, it: Item, pal: Pal) {
  switch (it.type) {
    case "stroke": return drawStroke(ctx, it, pal);
    case "shape": return drawShape(ctx, it, pal);
    case "text": return drawText(ctx, it, pal);
    case "note": return drawNote(ctx, it);
    case "image": return drawImage(ctx, it);
  }
}

/** Images en dessous, surligneur ensuite (derrière l'encre), puis le reste dans l'ordre. */
export function drawItems(ctx: CanvasRenderingContext2D, items: Item[], pal: Pal, visible: Box | null, skip?: Set<string>) {
  const show = (it: Item) => (!visible || intersects(bounds(it), visible)) && !skip?.has(it.id);
  for (const it of items) if (it.type === "image" && show(it)) drawItem(ctx, it, pal);
  for (const it of items) if (it.type === "stroke" && it.tool === "marker" && show(it)) drawItem(ctx, it, pal);
  for (const it of items) if (it.type !== "image" && !(it.type === "stroke" && it.tool === "marker") && show(it)) drawItem(ctx, it, pal);
}

/** Rendu hors écran d'une page (miniatures, export PNG). */
export function renderPage(page: Page, opts: { maxW: number; maxH: number; items?: Item[]; transparent?: boolean; pad?: number; scale?: number; fixed?: Box }): HTMLCanvasElement {
  const items = opts.items ?? page.items;
  const pal = palette(page.bg);
  const pad = opts.pad ?? 32;
  const box = opts.fixed ?? unionBox(items) ?? { x: 0, y: 0, w: 960, h: 640 };
  const bw = box.w + pad * 2, bh = box.h + pad * 2;
  const z = opts.scale ?? Math.min(opts.maxW / bw, opts.maxH / bh);
  const c = document.createElement("canvas");
  const thumb = opts.scale === undefined;
  c.width = Math.max(1, Math.round(thumb ? opts.maxW : bw * z));
  c.height = Math.max(1, Math.round(thumb ? opts.maxH : bh * z));
  const ctx = c.getContext("2d")!;
  const v: View = { z, ox: (c.width - box.w * z) / 2 - box.x * z, oy: (c.height - box.h * z) / 2 - box.y * z };
  drawBackground(ctx, page.bg, pal, v, c.width, c.height, opts.transparent);
  ctx.setTransform(z, 0, 0, z, v.ox, v.oy);
  drawItems(ctx, items, pal, null);
  return c;
}

// ---------- SVG ----------

const xml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function toSvg(page: Page, items: Item[], transparent: boolean): string {
  const pal = palette(page.bg);
  const box = unionBox(items) ?? { x: 0, y: 0, w: 960, h: 640 };
  const pad = 32;
  const vb = [box.x - pad, box.y - pad, box.w + pad * 2, box.h + pad * 2].map((n) => Math.round(n * 100) / 100);
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(" ")}" width="${Math.round(vb[2])}" height="${Math.round(vb[3])}">`);
  if (!transparent) out.push(`<rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="${pal.paper}"/>`);
  const order = [
    ...items.filter((i) => i.type === "image"),
    ...items.filter((i) => i.type === "stroke" && i.tool === "marker"),
    ...items.filter((i) => i.type !== "image" && !(i.type === "stroke" && i.tool === "marker")),
  ];
  for (const it of order) {
    if (it.type === "stroke") {
      const c = pathsOf(it);
      if (it.fill && c.fill) out.push(`<path d="${centerlineD(it.pts)}" fill="${xml(resolve(it.fill, pal))}" opacity="${it.opacity}"/>`);
      out.push(`<path d="${c.d}" fill="${xml(resolve(it.color, pal))}" opacity="${Math.round(it.opacity * (it.tool === "pencil" ? 0.85 : 1) * 100) / 100}"/>`);
    } else if (it.type === "shape") {
      const d = pathsOf(it).d;
      const fill = it.fill && closedShape(it) ? `fill="${xml(resolve(it.fill, pal))}" fill-opacity="${it.fillOpacity}"` : `fill="none"`;
      const dash = it.dash ? ` stroke-dasharray="${it.size * 2.6} ${it.size * 2.2}"` : "";
      out.push(`<path d="${d}" ${fill} stroke="${xml(resolve(it.color, pal))}" stroke-width="${it.size}" stroke-linecap="round" stroke-linejoin="round" opacity="${it.opacity}"${dash}/>`);
    } else if (it.type === "text") {
      const lines = it.text.split("\n").map((l, i) => `<tspan x="${it.x}" y="${it.y + i * it.size * 1.3 + it.size * 1.0}">${xml(l)}</tspan>`).join("");
      out.push(`<text font-family="Plus Jakarta Sans, Segoe UI, sans-serif" font-size="${it.size}" font-weight="${it.bold ? 800 : 500}" fill="${xml(resolve(it.color, pal))}">${lines}</text>`);
    } else if (it.type === "note") {
      const font = `600 ${NOTE_FONT}px ${FONT}`;
      out.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" rx="10" fill="${xml(it.color)}"/>`);
      const lines = wrapLines(it.text, it.w - 32, font).map((l, i) => `<tspan x="${it.x + 16}" y="${it.y + 16 + i * NOTE_FONT * 1.35 + NOTE_FONT}">${xml(l)}</tspan>`).join("");
      out.push(`<text font-family="Plus Jakarta Sans, Segoe UI, sans-serif" font-size="${NOTE_FONT}" font-weight="600" fill="${NOTE_TEXT}">${lines}</text>`);
    } else {
      out.push(`<image href="${xml(it.src)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" preserveAspectRatio="none"/>`);
    }
  }
  out.push("</svg>");
  return out.join("\n");
}
