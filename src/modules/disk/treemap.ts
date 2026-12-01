/**
 * Dessin de la carte du disque sur un <canvas>, avec l'ombrage « coussin »
 * de WinDirStat (van Wijk & van de Wetering). La disposition est calculée
 * côté Rust (commande `disk_treemap`, 24 octets par rectangle).
 */

import { GREY, type RGB } from "./exts";

export const KIND_FILE = 0;
export const KIND_DIR = 1;
export const KIND_DIR_LEAF = 2;
export const KIND_REST = 3;

/** Réglages de WinDirStat : hauteur, facteur d'échelle, lumière ambiante. */
const HEIGHT = 0.38;
const SCALE = 0.91;
const AMBIENT = 0.15;
const LIGHT = (() => {
  const [x, y, z] = [-1, -1, 10];
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
})();
/** Pour qu'une surface plate garde à peu près la couleur d'origine. */
const NORM = 1.12 / (AMBIENT + (1 - AMBIENT) * LIGHT[2]);

export interface Recs {
  n: number;
  x: Float32Array;
  y: Float32Array;
  w: Float32Array;
  h: Float32Array;
  id: Uint32Array;
  ext: Uint16Array;
  depth: Uint8Array;
  kind: Uint8Array;
  /** Index du rectangle parent (-1 pour la racine). */
  parent: Int32Array;
}

export function parseRecs(buf: ArrayBuffer): Recs {
  const n = Math.floor(buf.byteLength / 24);
  const dv = new DataView(buf);
  const r: Recs = {
    n,
    x: new Float32Array(n),
    y: new Float32Array(n),
    w: new Float32Array(n),
    h: new Float32Array(n),
    id: new Uint32Array(n),
    ext: new Uint16Array(n),
    depth: new Uint8Array(n),
    kind: new Uint8Array(n),
    parent: new Int32Array(n),
  };
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    const o = i * 24;
    r.x[i] = dv.getFloat32(o, true);
    r.y[i] = dv.getFloat32(o + 4, true);
    r.w[i] = dv.getFloat32(o + 8, true);
    r.h[i] = dv.getFloat32(o + 12, true);
    r.id[i] = dv.getUint32(o + 16, true);
    r.ext[i] = dv.getUint16(o + 20, true);
    const d = dv.getUint8(o + 22);
    r.depth[i] = d;
    r.kind[i] = dv.getUint8(o + 23);
    stack.length = d;
    r.parent[i] = d > 0 ? (stack[d - 1] ?? -1) : -1;
    stack[d] = i;
  }
  return r;
}

export interface DrawOptions {
  colors: Map<number, RGB>;
  /** Extension mise en avant (les autres sont assombries). */
  highlight: number | null;
  /** Fond (couleur du thème). */
  bg: RGB;
}

export class TreemapView {
  recs: Recs | null = null;
  /** Pixel → index du rectangle feuille qui le couvre. */
  private owner = new Int32Array(0);
  private W = 0;
  private H = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private overlay: HTMLCanvasElement,
  ) {}

  get width() {
    return this.W;
  }
  get height() {
    return this.H;
  }

  setSize(w: number, h: number) {
    this.W = Math.max(1, Math.floor(w));
    this.H = Math.max(1, Math.floor(h));
    for (const c of [this.canvas, this.overlay]) {
      c.width = this.W;
      c.height = this.H;
    }
  }

  setRecs(recs: Recs | null) {
    this.recs = recs;
  }

  draw(opt: DrawOptions, labels?: Map<number, string>) {
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    const { W, H } = this;
    const img = ctx.createImageData(W, H);
    const px = new Uint32Array(img.data.buffer);
    const bg = (255 << 24) | (opt.bg[2] << 16) | (opt.bg[1] << 8) | opt.bg[0];
    px.fill(bg);
    if (this.owner.length !== W * H) this.owner = new Int32Array(W * H);
    this.owner.fill(-1);
    const r = this.recs;
    if (!r || !r.n) {
      ctx.putImageData(img, 0, 0);
      return;
    }
    // Surfaces : 4 coefficients par rectangle (x², y², x, y).
    const surf = new Float64Array(r.n * 4);
    const [lx, ly, lz] = LIGHT;
    const owner = this.owner;
    for (let i = 0; i < r.n; i++) {
      const p = r.parent[i];
      const o = i * 4;
      if (p >= 0) {
        surf[o] = surf[p * 4];
        surf[o + 1] = surf[p * 4 + 1];
        surf[o + 2] = surf[p * 4 + 2];
        surf[o + 3] = surf[p * 4 + 3];
      }
      const d = r.depth[i];
      const x = r.x[i];
      const y = r.y[i];
      const w = r.w[i];
      const h = r.h[i];
      if (d > 0 && w > 0 && h > 0) {
        const h4 = 4 * HEIGHT * Math.pow(SCALE, d);
        const wf = h4 / w;
        surf[o + 2] += wf * (2 * x + w);
        surf[o] -= wf;
        const hf = h4 / h;
        surf[o + 3] += hf * (2 * y + h);
        surf[o + 1] -= hf;
      }
      const kind = r.kind[i];
      if (kind === KIND_DIR) continue;
      // Feuille : on la peint pixel par pixel.
      const x0 = Math.max(0, Math.round(x));
      const y0 = Math.max(0, Math.round(y));
      const x1 = Math.min(W, Math.round(x + w));
      const y1 = Math.min(H, Math.round(y + h));
      if (x1 <= x0 || y1 <= y0) continue;
      let col = kind === KIND_FILE ? (opt.colors.get(r.ext[i]) ?? GREY) : GREY;
      let dim = 1;
      if (opt.highlight !== null && (kind !== KIND_FILE || r.ext[i] !== opt.highlight)) dim = 0.22;
      else if (opt.highlight !== null) col = col.map((c) => Math.min(255, c * 1.12)) as RGB;
      const cr = col[0] * dim;
      const cg = col[1] * dim;
      const cb = col[2] * dim;
      const s0 = surf[o];
      const s1 = surf[o + 1];
      const s2 = surf[o + 2];
      const s3 = surf[o + 3];
      for (let iy = y0; iy < y1; iy++) {
        const ny = -(2 * s1 * (iy + 0.5) + s3);
        const row = iy * W;
        for (let ix = x0; ix < x1; ix++) {
          const nx = -(2 * s0 * (ix + 0.5) + s2);
          let cosa = (nx * lx + ny * ly + lz) / Math.sqrt(nx * nx + ny * ny + 1);
          if (cosa > 1) cosa = 1;
          if (cosa < 0) cosa = 0;
          const k = (AMBIENT + (1 - AMBIENT) * cosa) * NORM;
          let red = cr * k;
          let green = cg * k;
          let blue = cb * k;
          if (red > 255) red = 255;
          if (green > 255) green = 255;
          if (blue > 255) blue = 255;
          px[row + ix] = (255 << 24) | (blue << 16) | (green << 8) | red;
          owner[row + ix] = i;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    // Bordures des dossiers des deux premiers niveaux, pour lire la structure.
    ctx.save();
    for (let i = 0; i < r.n; i++) {
      const d = r.depth[i];
      if (d < 1 || d > 2 || (r.kind[i] !== KIND_DIR && r.kind[i] !== KIND_DIR_LEAF)) continue;
      if (r.w[i] < 4 || r.h[i] < 4) continue;
      ctx.strokeStyle = d === 1 ? "rgba(0,0,0,0.55)" : "rgba(0,0,0,0.28)";
      ctx.lineWidth = d === 1 ? 1.5 : 1;
      ctx.strokeRect(Math.round(r.x[i]) + 0.5, Math.round(r.y[i]) + 0.5, Math.round(r.w[i]) - 1, Math.round(r.h[i]) - 1);
    }
    // Noms des grands dossiers du premier niveau.
    if (labels) {
      const dpr = window.devicePixelRatio || 1;
      ctx.font = `600 ${Math.round(11.5 * dpr)}px ${getComputedStyle(this.canvas).fontFamily || "sans-serif"}`;
      ctx.textBaseline = "top";
      for (let i = 0; i < r.n; i++) {
        if (r.depth[i] !== 1) continue;
        const name = labels.get(r.id[i]);
        if (!name || r.w[i] < 70 * dpr || r.h[i] < 24 * dpr) continue;
        const pad = 5 * dpr;
        let text = name;
        const maxW = r.w[i] - pad * 2;
        while (text.length > 1 && ctx.measureText(text).width > maxW) text = text.slice(0, -2) + "…";
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = "rgba(0,0,0,0.55)";
        ctx.beginPath();
        ctx.roundRect(r.x[i] + pad - 3 * dpr, r.y[i] + pad - 2 * dpr, tw + 6 * dpr, 16 * dpr, 4 * dpr);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.fillText(text, r.x[i] + pad, r.y[i] + pad);
      }
    }
    ctx.restore();
  }

  /** Index du rectangle feuille sous le pixel (x, y), -1 si aucun. */
  hit(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= this.W || iy >= this.H) return -1;
    return this.owner[iy * this.W + ix] ?? -1;
  }

  /** Remonte jusqu'au rectangle de profondeur `depth`. */
  ancestorAt(i: number, depth: number): number {
    const r = this.recs;
    if (!r) return -1;
    while (i >= 0 && r.depth[i] > depth) i = r.parent[i];
    return i;
  }

  /** Premier rectangle dont l'id est dans `ids` (du plus profond au moins profond). */
  findAny(ids: number[]): number {
    const r = this.recs;
    if (!r) return -1;
    const pos = new Map<number, number>();
    for (let i = 0; i < r.n; i++) if (r.kind[i] !== KIND_REST && !pos.has(r.id[i])) pos.set(r.id[i], i);
    for (let k = ids.length - 1; k >= 0; k--) {
      const i = pos.get(ids[k]);
      if (i !== undefined) return i;
    }
    return -1;
  }

  /** Contour de sélection / survol par-dessus la carte. */
  mark(selected: number, hover: number, accent: string) {
    const ctx = this.overlay.getContext("2d");
    const r = this.recs;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.W, this.H);
    if (!r) return;
    const dpr = window.devicePixelRatio || 1;
    const box = (i: number, color: string, width: number, shade: boolean) => {
      const x = Math.round(r.x[i]);
      const y = Math.round(r.y[i]);
      const w = Math.max(3, Math.round(r.w[i]));
      const h = Math.max(3, Math.round(r.h[i]));
      if (shade) {
        ctx.fillStyle = "rgba(255,255,255,0.10)";
        ctx.fillRect(x, y, w, h);
      }
      ctx.lineWidth = width;
      ctx.strokeStyle = "rgba(0,0,0,0.7)";
      ctx.strokeRect(x + width / 2, y + width / 2, w - width, h - width);
      ctx.strokeStyle = color;
      ctx.strokeRect(x + width * 1.5, y + width * 1.5, w - width * 3, h - width * 3);
    };
    if (hover >= 0 && hover !== selected) box(hover, "rgba(255,255,255,0.85)", 1 * dpr, true);
    if (selected >= 0) box(selected, accent, 2 * dpr, false);
  }
}
