/**
 * Démo web : stockage des dessins en mémoire (remplace drawings.rs),
 * avec des dessins d'exemple générés au premier appel.
 */

import type { Drawing } from "../modules/sketch/model";
import { demoDrawings } from "../modules/sketch/seed";
import { thumbOf } from "../modules/sketch/store";

interface Entry { doc: string; name: string; pages: number; created: number; updated: number; thumb: string }
let db: Map<string, Entry> | null = null;

function store(): Map<string, Entry> {
  if (db) return db;
  db = new Map();
  for (const d of demoDrawings()) put(d);
  return db;
}

function put(d: Drawing) {
  db!.set(d.id, { doc: JSON.stringify(d), name: d.name, pages: d.pages.length, created: d.created, updated: d.updated, thumb: thumbOf(d) });
}

const valid = (id: unknown): string => {
  const s = String(id ?? "");
  if (!/^[a-z0-9-]{1,64}$/.test(s)) throw "Identifiant de dessin invalide";
  return s;
};

export const drawingsHandlers: Record<string, (a: Record<string, unknown>) => unknown> = {
  drawings_list: () =>
    [...store().entries()]
      .map(([id, e]) => ({ id, name: e.name, pages: e.pages, created: e.created, updated: e.updated, thumb: e.thumb }))
      .sort((a, b) => b.updated - a.updated),
  drawings_load: (a) => store().get(valid(a.id))?.doc ?? "",
  drawings_save: (a) => {
    const id = valid(a.id);
    const prev = store().get(id);
    const t = Date.now();
    store().set(id, {
      doc: String(a.doc), name: String(a.name || "Sans titre"), pages: Number(a.pages) || 1, created: prev?.created ?? t, updated: t,
      thumb: typeof a.thumb === "string" && a.thumb ? a.thumb : prev?.thumb ?? "",
    });
    return t;
  },
  drawings_rename: (a) => {
    const e = store().get(valid(a.id));
    if (!e) throw "Dessin introuvable";
    e.name = String(a.name);
    const d = JSON.parse(e.doc);
    d.name = e.name;
    e.doc = JSON.stringify(d);
    return null;
  },
  drawings_duplicate: (a) => {
    const e = store().get(valid(a.id));
    const nid = valid(a.newId);
    if (!e) throw "Dessin introuvable";
    const d = JSON.parse(e.doc);
    Object.assign(d, { id: nid, name: String(a.name) });
    const t = Date.now();
    store().set(nid, { ...e, doc: JSON.stringify(d), name: String(a.name), created: t, updated: t });
    return null;
  },
  drawings_delete: (a) => {
    store().delete(valid(a.id));
    return null;
  },
};
