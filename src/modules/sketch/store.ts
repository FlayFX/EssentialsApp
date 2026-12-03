/**
 * Dessin : enregistrement des documents par le cœur natif (drawings.rs),
 * miniatures, et ce qu'il faut ouvrir à la prochaine vue complète.
 */

import type { ModuleContext } from "../../core/types";
import { newDrawing, newPage, uid, type Drawing, type Page } from "./model";
import { renderPage } from "./render";

export interface DrawingMeta { id: string; name: string; pages: number; created: number; updated: number; thumb: string }

/** Identifiant du brouillon de l'Accueil. */
export const SCRATCH_ID = "brouillon";

/** À ouvrir quand la vue complète s'affiche : un dessin, « new » ou « home ». */
let pendingOpen: string | null = null;
export const requestOpen = (what: string) => (pendingOpen = what);
export function takePending(): string | null {
  const p = pendingOpen;
  pendingOpen = null;
  return p;
}

export const newId = () => `d-${uid()}`;

export function thumbOf(d: Drawing): string {
  const page = d.pages[0];
  try {
    return renderPage(page, { maxW: 480, maxH: 360, pad: 40 }).toDataURL("image/png");
  } catch {
    return "";
  }
}

/** Remet d'aplomb un document lu sur le disque (champs manquants, pages vides). */
export function sanitize(raw: unknown, id: string): Drawing | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Partial<Drawing>;
  const pages: Page[] = Array.isArray(d.pages)
    ? d.pages.filter((p) => p && Array.isArray(p.items)).map((p) => ({ ...p, id: String(p.id || uid()), bg: p.bg || "grid", items: p.items.filter((i) => i && typeof i === "object" && "type" in i) }))
    : [];
  return {
    v: 1,
    id,
    name: typeof d.name === "string" && d.name.trim() ? d.name : "Sans titre",
    created: Number(d.created) || Date.now(),
    updated: Number(d.updated) || Date.now(),
    pages: pages.length ? pages : [newPage()],
  };
}

const chains = new Map<string, Promise<unknown>>();

export function drawingStore(ctx: ModuleContext) {
  return {
    list: () => ctx.invoke<DrawingMeta[]>("drawings_list"),
    async load(id: string): Promise<Drawing | null> {
      const raw = await ctx.invoke<string>("drawings_load", { id });
      if (!raw) return null;
      return sanitize(JSON.parse(raw), id);
    },
    /** Enregistrements d'un même dessin mis en file (jamais deux écritures en même temps). */
    save(d: Drawing, withThumb = true): Promise<void> {
      const prev = chains.get(d.id) ?? Promise.resolve();
      const next = prev.catch(() => {}).then(async () => {
        d.updated = Date.now();
        const thumb = withThumb ? thumbOf(d) : null;
        await ctx.invoke("drawings_save", { id: d.id, name: d.name, pages: d.pages.length, doc: JSON.stringify(d), thumb });
        window.dispatchEvent(new CustomEvent("sketch-saved", { detail: d.id }));
      });
      chains.set(d.id, next);
      return next;
    },
    async create(name = "Sans titre"): Promise<Drawing> {
      const d = newDrawing(name);
      d.id = newId();
      await this.save(d);
      return d;
    },
    rename: (id: string, name: string) => ctx.invoke("drawings_rename", { id, name }).then(() => window.dispatchEvent(new CustomEvent("sketch-saved", { detail: id }))),
    duplicate: (id: string, name: string) => ctx.invoke("drawings_duplicate", { id, newId: newId(), name }).then(() => window.dispatchEvent(new CustomEvent("sketch-saved", { detail: id }))),
    remove: (id: string) => ctx.invoke("drawings_delete", { id }).then(() => window.dispatchEvent(new CustomEvent("sketch-saved", { detail: id }))),
  };
}
export type DrawingStore = ReturnType<typeof drawingStore>;

/** « il y a 3 min », « hier », « 12 mars ». */
export function ago(ms: number): string {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  if (s < 172800) return "hier";
  return new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}
