/**
 * Dessin : modèle de document et géométrie (tracés à main levée, formes,
 * boîtes englobantes, tests de clic, transformations, reconnaissance de
 * formes). Les éléments sont immuables : toute modification crée un nouvel
 * objet, ce qui rend l'historique (annuler / rétablir) et les caches simples.
 */

export type Bg = "blank" | "grid" | "dots" | "lines" | "chalk" | "white";
export type StrokeTool = "pen" | "pencil" | "marker";
export type ShapeKind = "rect" | "ellipse" | "line" | "arrow" | "triangle";

/** « ink » = encre automatique (noire sur papier clair, blanche sur fond sombre, craie au tableau noir). */
export const INK = "ink";

interface Base { id: string }
export interface Stroke extends Base {
  type: "stroke";
  tool: StrokeTool;
  color: string;
  size: number;
  opacity: number;
  /** x, y, pression (à plat). */
  pts: number[];
  /** Affinage des extrémités [début, fin] (faux pour un morceau coupé à la gomme). */
  taper?: [boolean, boolean];
  /** Remplissage d'un tracé fermé (outil Remplissage). */
  fill?: string;
}
export interface Shape extends Base {
  type: "shape";
  kind: ShapeKind;
  x1: number; y1: number; x2: number; y2: number;
  color: string;
  size: number;
  opacity: number;
  dash: boolean;
  fill: string | null;
  fillOpacity: number;
}
export interface TextItem extends Base {
  type: "text";
  x: number; y: number; w: number; h: number;
  text: string;
  size: number;
  bold: boolean;
  color: string;
}
export interface Note extends Base {
  type: "note";
  x: number; y: number; w: number; h: number;
  text: string;
  color: string;
}
export interface ImageItem extends Base {
  type: "image";
  x: number; y: number; w: number; h: number;
  src: string;
}
export type Item = Stroke | Shape | TextItem | Note | ImageItem;

export interface Page { id: string; bg: Bg; items: Item[]; view?: { cx: number; cy: number; z: number } }
export interface Drawing { v: 1; id: string; name: string; created: number; updated: number; pages: Page[] }

export interface Box { x: number; y: number; w: number; h: number }

export const uid = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function newPage(bg: Bg = "grid"): Page {
  return { id: uid(), bg, items: [] };
}

export function newDrawing(name = "Sans titre", bg: Bg = "grid"): Drawing {
  const t = Date.now();
  return { v: 1, id: `d-${uid()}`, name, created: t, updated: t, pages: [newPage(bg)] };
}

const r2 = (v: number) => Math.round(v * 100) / 100;

// ---------------------------------------------------------------------------
// Tracés à main levée : lissage (streamline), affinage selon la pression
// (thinning) et extrémités effilées (taper), rendus comme un chemin rempli
// (union de disques reliés par des trapèzes, même sens de rotation → la
// règle « nonzero » donne une forme d'un seul tenant, sans double opacité).
// ---------------------------------------------------------------------------

interface ToolGeo { thinning: number; streamline: number; taper: number }
export const TOOL_GEO: Record<StrokeTool, ToolGeo> = {
  pen: { thinning: 0.62, streamline: 0.42, taper: 1 },
  pencil: { thinning: 0.35, streamline: 0.3, taper: 0.5 },
  marker: { thinning: 0, streamline: 0.5, taper: 0 },
};

/** Points lissés et rayon de chaque point. */
export function strokeSamples(pts: number[], size: number, tool: StrokeTool, done: boolean, taper: [boolean, boolean] = [true, true]): number[] {
  const g = TOOL_GEO[tool];
  const n = pts.length / 3;
  if (!n) return [];
  const xs: number[] = [], ys: number[] = [], ps: number[] = [];
  let px = pts[0], py = pts[1], pp = pts[2];
  const minD = Math.max(0.2, size * 0.06);
  xs.push(px); ys.push(py); ps.push(pp);
  for (let i = 1; i < n; i++) {
    const x = pts[i * 3], y = pts[i * 3 + 1], p = pts[i * 3 + 2];
    const k = 1 - g.streamline;
    const nx = px + (x - px) * k, ny = py + (y - py) * k;
    pp = pp + (p - pp) * 0.5;
    if (Math.hypot(nx - xs[xs.length - 1], ny - ys[ys.length - 1]) < minD && i < n - 1) {
      px = nx; py = ny;
      continue;
    }
    px = nx; py = ny;
    xs.push(nx); ys.push(ny); ps.push(pp);
  }
  // Le trait finit là où le stylet s'est levé.
  if (done && n > 1) {
    const lx = pts[(n - 1) * 3], ly = pts[(n - 1) * 3 + 1];
    if (Math.hypot(lx - xs[xs.length - 1], ly - ys[ys.length - 1]) > minD) (xs.push(lx), ys.push(ly), ps.push(ps[ps.length - 1]));
  }
  const m = xs.length;
  const len = [0];
  for (let i = 1; i < m; i++) len.push(len[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]));
  const total = len[m - 1];
  const ts = g.taper && taper[0] ? Math.min(size * 3 * g.taper, total * 0.3) : 0;
  const te = g.taper && taper[1] && done ? Math.min(size * 4 * g.taper, total * 0.35) : 0;
  const out: number[] = [];
  for (let i = 0; i < m; i++) {
    let r = size * (0.5 - g.thinning * (0.5 - Math.max(0.02, ps[i])));
    if (ts > 0 && len[i] < ts) r *= Math.max(0.12, easeOut(len[i] / ts));
    if (te > 0 && total - len[i] < te) r *= Math.max(0.08, easeOut((total - len[i]) / te));
    out.push(xs[i], ys[i], Math.max(0.25, r));
  }
  return out;
}

const easeOut = (t: number) => t * (2 - t);

/** Chemin SVG (aussi utilisé par Path2D) d'un tracé à main levée. */
export function strokePathD(pts: number[], size: number, tool: StrokeTool, done: boolean, taper?: [boolean, boolean]): string {
  const s = strokeSamples(pts, size, tool, done, taper);
  const m = s.length / 3;
  if (!m) return "";
  const parts: string[] = [];
  const circle = (x: number, y: number, r: number) => {
    const a = r2(r);
    parts.push(`M${r2(x + r)} ${r2(y)}A${a} ${a} 0 1 1 ${r2(x - r)} ${r2(y)}A${a} ${a} 0 1 1 ${r2(x + r)} ${r2(y)}Z`);
  };
  circle(s[0], s[1], s[2]);
  for (let i = 1; i < m; i++) {
    const ax = s[(i - 1) * 3], ay = s[(i - 1) * 3 + 1], ar = s[(i - 1) * 3 + 2];
    const bx = s[i * 3], by = s[i * 3 + 1], br = s[i * 3 + 2];
    const d = Math.hypot(bx - ax, by - ay);
    if (d > 1e-6) {
      const nx = -(by - ay) / d, ny = (bx - ax) / d;
      let q = [ax + nx * ar, ay + ny * ar, bx + nx * br, by + ny * br, bx - nx * br, by - ny * br, ax - nx * ar, ay - ny * ar];
      // Même sens de rotation que les disques (aire positive, repère y vers le bas).
      let area = 0;
      for (let k = 0; k < 4; k++) {
        const j = (k + 1) % 4;
        area += q[k * 2] * q[j * 2 + 1] - q[j * 2] * q[k * 2 + 1];
      }
      if (area < 0) q = [q[6], q[7], q[4], q[5], q[2], q[3], q[0], q[1]];
      parts.push(`M${r2(q[0])} ${r2(q[1])}L${r2(q[2])} ${r2(q[3])}L${r2(q[4])} ${r2(q[5])}L${r2(q[6])} ${r2(q[7])}Z`);
    }
    circle(bx, by, br);
  }
  return parts.join("");
}

/** Contour (ligne médiane) d'un tracé, pour le remplir quand il est fermé. */
export function centerlineD(pts: number[]): string {
  const n = pts.length / 3;
  if (n < 3) return "";
  let d = `M${r2(pts[0])} ${r2(pts[1])}`;
  for (let i = 1; i < n; i++) d += `L${r2(pts[i * 3])} ${r2(pts[i * 3 + 1])}`;
  return d + "Z";
}

export function arrowHead(s: Shape): number[] {
  const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
  const len = Math.min(Math.max(12, s.size * 3.5), Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * 0.6 + 4);
  const a = Math.PI / 7;
  return [s.x2 - len * Math.cos(ang - a), s.y2 - len * Math.sin(ang - a), s.x2 - len * Math.cos(ang + a), s.y2 - len * Math.sin(ang + a)];
}

/** Chemin SVG d'une forme. */
export function shapePathD(s: Shape): string {
  const x = Math.min(s.x1, s.x2), y = Math.min(s.y1, s.y2), w = Math.abs(s.x2 - s.x1), h = Math.abs(s.y2 - s.y1);
  switch (s.kind) {
    case "rect": {
      const r = Math.min(w / 2, h / 2, Math.max(4, s.size * 1.5));
      return `M${r2(x + r)} ${r2(y)}H${r2(x + w - r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(x + w)} ${r2(y + r)}V${r2(y + h - r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(x + w - r)} ${r2(y + h)}H${r2(x + r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(x)} ${r2(y + h - r)}V${r2(y + r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(x + r)} ${r2(y)}Z`;
    }
    case "ellipse": {
      const rx = Math.max(0.5, w / 2), ry = Math.max(0.5, h / 2), cx = x + w / 2, cy = y + h / 2;
      return `M${r2(cx + rx)} ${r2(cy)}A${r2(rx)} ${r2(ry)} 0 1 1 ${r2(cx - rx)} ${r2(cy)}A${r2(rx)} ${r2(ry)} 0 1 1 ${r2(cx + rx)} ${r2(cy)}Z`;
    }
    case "triangle":
      return `M${r2(x + w / 2)} ${r2(y)}L${r2(x + w)} ${r2(y + h)}L${r2(x)} ${r2(y + h)}Z`;
    case "line":
      return `M${r2(s.x1)} ${r2(s.y1)}L${r2(s.x2)} ${r2(s.y2)}`;
    case "arrow": {
      const [ax, ay, bx, by] = arrowHead(s);
      return `M${r2(s.x1)} ${r2(s.y1)}L${r2(s.x2)} ${r2(s.y2)}M${r2(ax)} ${r2(ay)}L${r2(s.x2)} ${r2(s.y2)}L${r2(bx)} ${r2(by)}`;
    }
  }
}

export const closedShape = (s: Shape) => s.kind === "rect" || s.kind === "ellipse" || s.kind === "triangle";

/** Un tracé dont les extrémités se rejoignent (cercle, nuage…) peut être rempli. */
export function strokeIsClosed(s: Stroke): boolean {
  const n = s.pts.length / 3;
  if (n < 8) return false;
  const b = bounds(s);
  const gap = Math.hypot(s.pts[0] - s.pts[(n - 1) * 3], s.pts[1] - s.pts[(n - 1) * 3 + 1]);
  return gap < Math.max(18, Math.max(b.w, b.h) * 0.2);
}

// ---------------------------------------------------------------------------
// Boîtes englobantes et tests de clic
// ---------------------------------------------------------------------------

const boxCache = new WeakMap<Item, Box>();

export function bounds(it: Item): Box {
  const c = boxCache.get(it);
  if (c) return c;
  let b: Box;
  switch (it.type) {
    case "stroke": {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < it.pts.length; i += 3) {
        const x = it.pts[i], y = it.pts[i + 1];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      const pad = it.size;
      b = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
      break;
    }
    case "shape": {
      const pad = it.size / 2 + (it.kind === "arrow" ? Math.max(12, it.size * 3.5) * 0.5 : 0);
      const x0 = Math.min(it.x1, it.x2), y0 = Math.min(it.y1, it.y2);
      b = { x: x0 - pad, y: y0 - pad, w: Math.abs(it.x2 - it.x1) + pad * 2, h: Math.abs(it.y2 - it.y1) + pad * 2 };
      break;
    }
    default:
      b = { x: it.x, y: it.y, w: it.w, h: it.h };
  }
  boxCache.set(it, b);
  return b;
}

export function unionBox(items: Item[]): Box | null {
  if (!items.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of items) {
    const b = bounds(it);
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const intersects = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const inBox = (b: Box, x: number, y: number, pad = 0) => x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;

export function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function pointInPoly(poly: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) inside = !inside;
  }
  return inside;
}

function strokePoly(s: Stroke): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.pts.length; i += 3) out.push(s.pts[i], s.pts[i + 1]);
  return out;
}

/** Le point (x, y) touche-t-il l'élément ? `inside` : l'intérieur des formes fermées compte. */
export function hit(it: Item, x: number, y: number, tol: number, inside = false): boolean {
  if (!inBox(bounds(it), x, y, tol)) return false;
  switch (it.type) {
    case "stroke": {
      const r = it.size * (it.tool === "marker" ? 0.5 : 0.6) + tol;
      const p = it.pts;
      if (p.length === 3) return Math.hypot(p[0] - x, p[1] - y) <= r;
      for (let i = 3; i < p.length; i += 3) if (segDist(x, y, p[i - 3], p[i - 2], p[i], p[i + 1]) <= r) return true;
      return (!!it.fill || inside) && strokeIsClosed(it) && pointInPoly(strokePoly(it), x, y);
    }
    case "shape": {
      const r = it.size / 2 + tol;
      const x0 = Math.min(it.x1, it.x2), y0 = Math.min(it.y1, it.y2), w = Math.abs(it.x2 - it.x1), h = Math.abs(it.y2 - it.y1);
      const filled = !!it.fill || inside;
      if (it.kind === "line" || it.kind === "arrow") return segDist(x, y, it.x1, it.y1, it.x2, it.y2) <= r;
      if (it.kind === "rect") {
        const inR = x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h;
        if (filled && inR) return true;
        const d = Math.min(
          segDist(x, y, x0, y0, x0 + w, y0), segDist(x, y, x0 + w, y0, x0 + w, y0 + h),
          segDist(x, y, x0 + w, y0 + h, x0, y0 + h), segDist(x, y, x0, y0 + h, x0, y0),
        );
        return d <= r;
      }
      if (it.kind === "ellipse") {
        const rx = Math.max(1, w / 2), ry = Math.max(1, h / 2);
        const nx = (x - (x0 + rx)) / rx, ny = (y - (y0 + ry)) / ry;
        const k = Math.hypot(nx, ny);
        if (filled && k <= 1) return true;
        return Math.abs(k - 1) * Math.min(rx, ry) <= r;
      }
      const tri = [x0 + w / 2, y0, x0 + w, y0 + h, x0, y0 + h];
      if (filled && pointInPoly(tri, x, y)) return true;
      return Math.min(segDist(x, y, tri[0], tri[1], tri[2], tri[3]), segDist(x, y, tri[2], tri[3], tri[4], tri[5]), segDist(x, y, tri[4], tri[5], tri[0], tri[1])) <= r;
    }
    default:
      return true;
  }
}

/** Points représentatifs d'un élément (sélection au lasso). */
export function samplePoints(it: Item): number[] {
  if (it.type === "stroke") {
    const out: number[] = [];
    const step = Math.max(1, Math.floor(it.pts.length / 3 / 24)) * 3;
    for (let i = 0; i < it.pts.length; i += step) out.push(it.pts[i], it.pts[i + 1]);
    return out;
  }
  const b = bounds(it);
  return [b.x + b.w / 2, b.y + b.h / 2, b.x + b.w * 0.2, b.y + b.h * 0.2, b.x + b.w * 0.8, b.y + b.h * 0.8, b.x + b.w * 0.2, b.y + b.h * 0.8, b.x + b.w * 0.8, b.y + b.h * 0.2];
}

// ---------------------------------------------------------------------------
// Transformations (renvoient de nouveaux objets)
// ---------------------------------------------------------------------------

export function translate(it: Item, dx: number, dy: number): Item {
  switch (it.type) {
    case "stroke": {
      const pts = it.pts.slice();
      for (let i = 0; i < pts.length; i += 3) (pts[i] = r2(pts[i] + dx), pts[i + 1] = r2(pts[i + 1] + dy));
      return { ...it, pts };
    }
    case "shape":
      return { ...it, x1: it.x1 + dx, y1: it.y1 + dy, x2: it.x2 + dx, y2: it.y2 + dy };
    default:
      return { ...it, x: it.x + dx, y: it.y + dy };
  }
}

/** Mise à l'échelle autour du point (ax, ay). */
export function scale(it: Item, ax: number, ay: number, sx: number, sy: number): Item {
  const k = Math.sqrt(Math.abs(sx * sy)) || 1;
  const X = (x: number) => ax + (x - ax) * sx;
  const Y = (y: number) => ay + (y - ay) * sy;
  switch (it.type) {
    case "stroke": {
      const pts = it.pts.slice();
      for (let i = 0; i < pts.length; i += 3) (pts[i] = r2(X(pts[i])), pts[i + 1] = r2(Y(pts[i + 1])));
      return { ...it, pts, size: Math.max(0.5, it.size * k) };
    }
    case "shape":
      return { ...it, x1: X(it.x1), y1: Y(it.y1), x2: X(it.x2), y2: Y(it.y2) };
    case "text": {
      const size = Math.max(4, it.size * Math.abs(sy));
      return { ...it, x: Math.min(X(it.x), X(it.x + it.w)), y: Math.min(Y(it.y), Y(it.y + it.h)), w: Math.abs(it.w * sx), h: Math.abs(it.h * sy), size };
    }
    default: {
      const x1 = X(it.x), x2 = X(it.x + it.w), y1 = Y(it.y), y2 = Y(it.y + it.h);
      return { ...it, x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.max(8, Math.abs(x2 - x1)), h: Math.max(8, Math.abs(y2 - y1)) };
    }
  }
}

export function recolor(it: Item, color: string): Item {
  if (it.type === "image") return it;
  return { ...it, color } as Item;
}

export function withNewId(it: Item): Item {
  return { ...it, id: uid() };
}

// ---------------------------------------------------------------------------
// Gomme précise : retire les points touchés et coupe le tracé en morceaux.
// ---------------------------------------------------------------------------

export function eraseFromStroke(s: Stroke, x: number, y: number, r: number): Stroke[] | null {
  const p = s.pts;
  const rr = r + s.size * 0.4;
  // Rééchantillonne pour que la gomme coupe aussi entre deux points éloignés.
  const step = Math.max(0.5, r / 2);
  const dense: number[] = [p[0], p[1], p[2]];
  for (let i = 3; i < p.length; i += 3) {
    const ax = p[i - 3], ay = p[i - 2], ap = p[i - 1], bx = p[i], by = p[i + 1], bp = p[i + 2];
    const k = Math.min(200, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let j = 1; j <= k; j++) {
      const t = j / k;
      dense.push(ax + (bx - ax) * t, ay + (by - ay) * t, ap + (bp - ap) * t);
    }
  }
  let touched = false;
  const runs: number[][] = [];
  let cur: number[] = [];
  const startIdx: number[] = [];
  for (let i = 0; i < dense.length; i += 3) {
    if (Math.hypot(dense[i] - x, dense[i + 1] - y) <= rr) {
      touched = true;
      if (cur.length) runs.push(cur);
      cur = [];
    } else {
      if (!cur.length) startIdx.push(i);
      cur.push(r2(dense[i]), r2(dense[i + 1]), Math.round(dense[i + 2] * 100) / 100);
    }
  }
  if (cur.length) runs.push(cur);
  if (!touched) return null;
  const last = dense.length - 3;
  return runs
    .map((run, k) => {
      const first = startIdx[k] === 0;
      const end = startIdx[k] + run.length - 3 === last;
      return { ...s, id: uid(), pts: thin(run, step * 0.9), taper: [first && (s.taper?.[0] ?? true), end && (s.taper?.[1] ?? true)] as [boolean, boolean], fill: undefined };
    })
    .filter((x) => x.pts.length >= 6);
}

/** Retire les points trop rapprochés (après rééchantillonnage). */
function thin(pts: number[], minD: number): number[] {
  const out = [pts[0], pts[1], pts[2]];
  for (let i = 3; i < pts.length; i += 3) {
    const lx = out[out.length - 3], ly = out[out.length - 2];
    if (Math.hypot(pts[i] - lx, pts[i + 1] - ly) >= minD || i === pts.length - 3) out.push(pts[i], pts[i + 1], pts[i + 2]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reconnaissance de formes (on garde le stylet immobile à la fin du trait)
// ---------------------------------------------------------------------------

function rdp(pts: number[][], eps: number): number[][] {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  let md = 0, mi = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i][0], pts[i][1], ax, ay, bx, by);
    if (d > md) (md = d, mi = i);
  }
  if (md <= eps) return [pts[0], pts[pts.length - 1]];
  return [...rdp(pts.slice(0, mi + 1), eps).slice(0, -1), ...rdp(pts.slice(mi), eps)];
}

export function recognize(pts: number[]): { kind: ShapeKind; x1: number; y1: number; x2: number; y2: number } | null {
  const n = pts.length / 3;
  if (n < 6) return null;
  const P: number[][] = [];
  for (let i = 0; i < n; i++) P.push([pts[i * 3], pts[i * 3 + 1]]);
  let len = 0;
  for (let i = 1; i < n; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of P) (x0 = Math.min(x0, x), y0 = Math.min(y0, y), x1 = Math.max(x1, x), y1 = Math.max(y1, y));
  const w = x1 - x0, h = y1 - y0, diag = Math.hypot(w, h);
  if (diag < 16) return null;
  const [sx, sy] = P[0], [ex, ey] = P[n - 1];
  const chord = Math.hypot(ex - sx, ey - sy);
  if (chord / len > 0.92) return { kind: "line", x1: sx, y1: sy, x2: ex, y2: ey };
  if (chord > diag * 0.25) return null;
  // Forme fermée : on compte les coins.
  const simple = rdp(P, diag * 0.09);
  const corners = simple.length - 1;
  // Cercle / ellipse : distance normalisée au centre presque constante.
  const cx = x0 + w / 2, cy = y0 + h / 2;
  let dev = 0;
  for (const [x, y] of P) dev += Math.abs(Math.hypot((x - cx) / (w / 2 || 1), (y - cy) / (h / 2 || 1)) - 1);
  dev /= n;
  if (dev < 0.1 && corners >= 4) return { kind: "ellipse", x1: x0, y1: y0, x2: x1, y2: y1 };
  if (corners === 3) return { kind: "triangle", x1: x0, y1: y0, x2: x1, y2: y1 };
  if (corners === 4 || corners === 5) return { kind: "rect", x1: x0, y1: y0, x2: x1, y2: y1 };
  if (dev < 0.16) return { kind: "ellipse", x1: x0, y1: y0, x2: x1, y2: y1 };
  return null;
}
