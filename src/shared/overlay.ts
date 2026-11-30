/**
 * Configuration et rendu de l'overlay de jeu, partagés entre la page du
 * module (aperçu) et la fenêtre d'overlay (overlay.html).
 */

import { emitTo } from "@tauri-apps/api/event";
import type { ModuleContext } from "../core/types";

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

// ---------- Activation de l'overlay (partagée par « Viseur » et « Infos à l'écran ») ----------


const ACTIVE_KEY = "essentials.data.overlay.active";

export const isOverlayOn = () => localStorage.getItem(ACTIVE_KEY) === "true";

export function saveConfig(cfg: OverlayConfig) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  emitTo("overlay", EVENT_NAME, cfg).catch(() => {});
}

export async function setOverlay(ctx: ModuleContext, on: boolean) {
  try {
    await ctx.invoke(on ? "overlay_show" : "overlay_hide");
    localStorage.setItem(ACTIVE_KEY, String(on));
    window.dispatchEvent(new Event("overlay-changed"));
    if (on) setTimeout(() => emitTo("overlay", EVENT_NAME, loadConfig()).catch(() => {}), 500);
  } catch (e) {
    ctx.toast(String(e), true);
  }
}

/** Bouton « Activer / Désactiver l'overlay » qui reste synchronisé. */
export function overlayButton(btn: HTMLButtonElement, ctx: ModuleContext): () => void {
  const draw = () => {
    btn.textContent = isOverlayOn() ? "Désactiver l'overlay" : "Activer l'overlay";
    btn.classList.toggle("danger", isOverlayOn());
  };
  draw();
  btn.onclick = () => setOverlay(ctx, !isOverlayOn());
  window.addEventListener("overlay-changed", draw);
  return () => window.removeEventListener("overlay-changed", draw);
}

/** Construit un formulaire de réglages lié à une section de la config. */
export function settingsForm<K extends keyof OverlayConfig>(
  section: K,
  fields: (
    | { key: keyof OverlayConfig[K]; label: string; type: "range"; min: number; max: number; step?: number }
    | { key: keyof OverlayConfig[K]; label: string; type: "color" | "check" }
    | { key: keyof OverlayConfig[K]; label: string; type: "select"; options: [string, string][] }
  )[],
): string {
  const cfg = loadConfig()[section] as Record<string, unknown>;
  return fields
    .map((f) => {
      const k = String(f.key);
      const v = cfg[k];
      const attr = `data-sec="${section}" data-k="${k}"`;
      switch (f.type) {
        case "range":
          return `<label class="field"><span>${f.label} : <b data-v="${k}">${v}</b></span>
            <input type="range" ${attr} min="${f.min}" max="${f.max}" step="${f.step ?? 1}" value="${v}" /></label>`;
        case "color":
          return `<label class="field"><span>${f.label}</span><input type="color" ${attr} value="${v}" /></label>`;
        case "check":
          return `<label class="check"><input type="checkbox" ${attr} ${v ? "checked" : ""} /> ${f.label}</label>`;
        case "select":
          return `<label class="field"><span>${f.label}</span><select class="input" ${attr}>${f.options
            .map(([val, l]) => `<option value="${val}" ${val === v ? "selected" : ""}>${l}</option>`)
            .join("")}</select></label>`;
      }
    })
    .join("");
}

/** Enregistre et diffuse en direct les changements faits dans `root`. */
export function bindSettings(root: HTMLElement, onChange?: (cfg: OverlayConfig) => void) {
  root.addEventListener("input", (e) => {
    const input = e.target as HTMLInputElement;
    const sec = input.dataset.sec as keyof OverlayConfig | undefined;
    const k = input.dataset.k;
    if (!sec || !k) return;
    const cfg = loadConfig();
    const value = input.type === "checkbox" ? input.checked : input.type === "range" ? Number(input.value) : input.value;
    (cfg[sec] as Record<string, unknown>)[k] = value;
    const label = root.querySelector(`[data-v="${k}"]`);
    if (label) label.textContent = String(value);
    saveConfig(cfg);
    onChange?.(cfg);
  });
}
