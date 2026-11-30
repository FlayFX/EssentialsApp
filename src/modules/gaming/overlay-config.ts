/**
 * Configuration et rendu de l'overlay de jeu, partagés entre la page du
 * module (aperçu) et la fenêtre d'overlay (overlay.html).
 */

export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface OverlayConfig {
  crosshair: {
    enabled: boolean;
    style: "cross" | "cross-dot" | "dot" | "circle" | "t";
    color: string;
    size: number;
    thickness: number;
    gap: number;
    opacity: number;
    outline: boolean;
    offsetX: number;
    offsetY: number;
  };
  stats: {
    enabled: boolean;
    corner: Corner;
    color: string;
    background: boolean;
    fontSize: number;
    clock: boolean;
    cpu: boolean;
    ram: boolean;
  };
}

export const DEFAULT_CONFIG: OverlayConfig = {
  crosshair: {
    enabled: true,
    style: "cross",
    color: "#00ff88",
    size: 10,
    thickness: 2,
    gap: 4,
    opacity: 1,
    outline: true,
    offsetX: 0,
    offsetY: 0,
  },
  stats: {
    enabled: false,
    corner: "top-right",
    color: "#ffffff",
    background: true,
    fontSize: 14,
    clock: true,
    cpu: true,
    ram: true,
  },
};

/** Même clé que `ctx.storage` du module « gaming ». */
export const STORAGE_KEY = "essentials.module.gaming.config";
export const EVENT_NAME = "overlay-config";

export function loadConfig(): OverlayConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_CONFIG);
    const c = JSON.parse(raw) as Partial<OverlayConfig>;
    return {
      crosshair: { ...DEFAULT_CONFIG.crosshair, ...c.crosshair },
      stats: { ...DEFAULT_CONFIG.stats, ...c.stats },
    };
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

/** SVG du viseur, centré sur (0,0). */
export function crosshairSvg(c: OverlayConfig["crosshair"]): string {
  const s = c.size;
  const t = c.thickness;
  const g = c.gap;
  const box = (s + g + t) * 2 + 4;
  const lines: string[] = [];
  const bar = (x: number, y: number, w: number, h: number) =>
    lines.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" />`);

  if (c.style === "cross" || c.style === "cross-dot" || c.style === "t") {
    if (c.style !== "t") bar(-t / 2, -g - s, t, s); // haut
    bar(-t / 2, g, t, s); // bas
    bar(-g - s, -t / 2, s, t); // gauche
    bar(g, -t / 2, s, t); // droite
  }
  if (c.style === "dot" || c.style === "cross-dot") {
    lines.push(`<circle cx="0" cy="0" r="${Math.max(1, t)}" />`);
  }
  const circle =
    c.style === "circle"
      ? `<circle cx="0" cy="0" r="${s}" fill="none" stroke="${c.color}" stroke-width="${t}" />`
      : "";
  const outline = c.outline
    ? `<g fill="none" stroke="#000" stroke-width="${t + 2}" opacity="0.6">${lines.join("")}</g>`
    : "";
  const outlineCircle =
    c.outline && c.style === "circle"
      ? `<circle cx="0" cy="0" r="${s}" fill="none" stroke="#000" stroke-width="${t + 2}" opacity="0.6" />`
      : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${box}" height="${box}" viewBox="${-box / 2} ${-box / 2} ${box} ${box}" style="opacity:${c.opacity}">
    ${outline}${outlineCircle}<g fill="${c.color}">${lines.join("")}</g>${circle}</svg>`;
}
