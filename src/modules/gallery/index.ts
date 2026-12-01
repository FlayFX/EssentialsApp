import { convertFileSrc } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every } from "../../core/ui";
import { type FileItem, openViewer, renderFileGrid } from "../../shared/filegrid";
import { applyFilters, DEFAULT_FILTERS, type DateFilter, filterBar, type Filters, monthGroup, nameOf, plural, showAllFiles } from "../../shared/filelib";
import "./style.css";

/**
 * Photos : toutes les photos de tes dossiers (Images, Bureau, Téléchargements,
 * OneDrive…) sur une frise par mois, comme Google Photos. On peut aussi
 * choisir un seul dossier. Diaporama et mosaïque pour l'Accueil.
 */

interface Photo { name: string; path: string; modified: number; size: number }

type Zoom = "s" | "m" | "l";
const ZOOM: Record<Zoom, [string, string]> = { s: ["110px", "Petites"], m: ["160px", "Moyennes"], l: ["240px", "Grandes"] };

async function photos(ctx: ModuleContext, limit = 20000): Promise<FileItem[]> {
  const dir = ctx.storage.get<string | null>("folder", null);
  const list = dir
    ? await ctx.invoke<Photo[]>("list_images", { dir, limit })
    : await ctx.invoke<Photo[]>("media_library", { kind: "photo", all: showAllFiles(), limit });
  return list.map((p) => ({ name: p.name, path: p.path, size: p.size, modified: p.modified }));
}

function slideshow(el: HTMLElement, ctx: ModuleContext, list: FileItem[], ms: number) {
  if (!list.length) {
    el.innerHTML = `<p class="muted">Aucune photo trouvée.</p>`;
    return;
  }
  el.innerHTML = `<div class="slide"><img alt="" /></div>`;
  const img = el.querySelector("img")!;
  let i = Math.floor(Math.random() * list.length);
  el.querySelector<HTMLElement>(".slide")!.onclick = () => openViewer(list, i, ctx);
  return every(ms, () => {
    i = (i + 1) % list.length;
    img.src = convertFileSrc(list[i].path);
  });
}

const module: EssentialsModule = {
  id: "gallery",
  name: "Photos",
  description: "Toutes tes photos sur une frise par mois, avec visionneuse et filtres. Diaporama et mosaïque pour ton accueil.",
  icon: "🖼️",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["fichiers"],
  category: "médias",
  permissions: ["fs.images", "fs.recent", "fs.manage", "fs.search", "apps.launch"],

  full: (el, ctx) => {
    let zoom = ctx.storage.get<Zoom>("zoom", "m");
    let date = ctx.storage.get<DateFilter>("date", "all");
    let all: FileItem[] = [];
    let seq = 0;
    let stopGrid = () => {};
    el.innerHTML = `<header class="page-header"><div><h1>Photos</h1><p class="ph-sub">Chargement…</p></div>
        <div class="header-actions ph-actions">
          <label class="flb-select"><span class="sr-only">Source</span><select class="ph-src" aria-label="Source des photos"></select></label>
          <div class="fg-sizes ph-zoom" role="group" aria-label="Taille des photos">${(Object.keys(ZOOM) as Zoom[])
            .map((z) => `<button class="fg-size ${z === zoom ? "on" : ""}" data-zoom="${z}" title="${ZOOM[z][1]}" aria-label="${ZOOM[z][1]}" aria-pressed="${z === zoom}"><span class="ph-z ph-z-${z}"></span></button>`)
            .join("")}</div>
        </div></header>
      <div class="ph-filters"></div>
      <section class="panel ph-host"><div class="ph-grid"></div></section>`;
    const grid = el.querySelector<HTMLElement>(".ph-grid")!;
    const sub = el.querySelector<HTMLElement>(".ph-sub")!;

    const drawSource = () => {
      const dir = ctx.storage.get<string | null>("folder", null);
      const s = el.querySelector<HTMLSelectElement>(".ph-src")!;
      s.innerHTML = `<option value="">Toutes mes photos</option>${dir ? `<option value="dir" selected>Dossier : ${esc(nameOf(dir))}</option>` : ""}<option value="pick">Choisir un dossier…</option>`;
      s.onchange = async () => {
        if (s.value === "pick") {
          const p = await open({ directory: true }).catch(() => null);
          if (typeof p === "string") ctx.storage.set("folder", p);
        } else if (!s.value) ctx.storage.set("folder", null);
        drawSource();
        load();
      };
    };

    const draw = () => {
      const f: Filters = { ...DEFAULT_FILTERS, date };
      const items = applyFilters(all, f, { showAll: showAllFiles() });
      grid.style.setProperty("--tile", ZOOM[zoom][0]);
      stopGrid();
      stopGrid = renderFileGrid(grid, ctx, items, "large", {
        variant: "tiles",
        groupBy: (x) => monthGroup(x.modified),
        refresh: () => load(true),
        empty: all.length ? "Aucune photo pour cette période." : "Aucune photo trouvée dans tes dossiers (Images, Bureau, Téléchargements, Documents, OneDrive).",
      });
      sub.textContent = `${plural(items.length, "photo")} · double-clic pour voir en grand, clic droit pour plus d'options`;
      filterBar(el.querySelector<HTMLElement>(".ph-filters")!, f, { kinds: false, noSize: true, noSort: true, showAllToggle: true }, (nf) => {
        date = nf.date;
        ctx.storage.set("date", date);
        load();
      });
    };

    const load = async (force = false) => {
      const my = ++seq;
      const slow = setTimeout(() => my === seq && (grid.innerHTML = `<p class="sub fg-empty">Je rassemble tes photos… La première fois peut prendre quelques secondes.</p>`), 150);
      try {
        if (force) await ctx.invoke("media_library", { kind: "photo", limit: 1, force: true }).catch(() => {});
        const list = await photos(ctx);
        if (my !== seq) return;
        all = list;
        draw();
      } catch (e) {
        if (my === seq) grid.innerHTML = `<p class="error">${esc(String(e))}</p>`;
      } finally {
        clearTimeout(slow);
      }
    };

    el.querySelectorAll<HTMLElement>("[data-zoom]").forEach((b) => {
      b.onclick = () => {
        zoom = b.dataset.zoom as Zoom;
        ctx.storage.set("zoom", zoom);
        el.querySelectorAll<HTMLElement>("[data-zoom]").forEach((x) => (x.classList.toggle("on", x === b), x.setAttribute("aria-pressed", String(x === b))));
        grid.style.setProperty("--tile", ZOOM[zoom][0]);
      };
    });
    drawSource();
    load();
    return () => {
      seq++;
      stopGrid();
    };
  },

  widgets: {
    small: async (el, ctx) => slideshow(el, ctx, (await photos(ctx, 100)).filter((p) => (p.size ?? 0) > 16 * 1024), 15000),
    medium: async (el, ctx) => slideshow(el, ctx, (await photos(ctx, 200)).filter((p) => (p.size ?? 0) > 16 * 1024), 8000),
    large: async (el, ctx) => {
      const list = await photos(ctx, 24);
      el.innerHTML = `<div class="ph-widget"></div>`;
      return renderFileGrid(el.firstElementChild as HTMLElement, ctx, list, "small", { variant: "tiles", refresh: () => {}, empty: "Aucune photo trouvée." });
    },
  },
};

export default module;
