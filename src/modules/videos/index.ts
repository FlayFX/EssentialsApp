import type { EssentialsModule } from "../../core/types";
import { esc } from "../../core/ui";
import { type FileItem, renderFileGrid } from "../../shared/filegrid";
import {
  applyFilters, cachedMeta, DEFAULT_FILTERS, type Filters, filterBar, fmtDuration, loadMeta, monthGroup, plural, showAllFiles,
} from "../../shared/filelib";

/**
 * Vidéos : toutes les vidéos de tes dossiers en cartes (aperçu, durée,
 * date), avec filtres. Double-clic = lecture dans la visionneuse.
 */

interface Raw { name: string; path: string; size: number; modified: number }

const module: EssentialsModule = {
  id: "videos",
  name: "Vidéos",
  description: "Toutes tes vidéos en cartes avec aperçu et durée, triées par date, et lecture intégrée.",
  icon: "🎬",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["fichiers"],
  category: "médias",
  default: true,
  permissions: ["fs.recent", "fs.manage", "fs.search", "apps.launch"],

  full: (el, ctx) => {
    let filters: Filters = { ...DEFAULT_FILTERS, ...ctx.storage.get<Partial<Filters>>("filters", {}), kind: "video" };
    let all: FileItem[] = [];
    let seq = 0;
    let stopGrid = () => {};
    el.innerHTML = `<header class="page-header"><div><h1>Vidéos</h1><p class="vd-sub">Chargement…</p></div></header>
      <div class="vd-filters" style="margin-bottom:10px"></div>
      <section class="panel"><div class="vd-grid" style="outline:none;min-height:200px"></div></section>`;
    const grid = el.querySelector<HTMLElement>(".vd-grid")!;

    const draw = () => {
      const items = applyFilters(all, filters, { showAll: showAllFiles() });
      items.forEach((f) => (f.duration = cachedMeta(f.path)?.duration ?? f.duration));
      stopGrid();
      stopGrid = renderFileGrid(grid, ctx, items, "large", {
        variant: "cards",
        groupBy: filters.sort === "date" ? (f) => monthGroup(f.modified) : undefined,
        refresh: () => load(),
        empty: all.length ? "Aucune vidéo ne correspond à ces filtres." : "Aucune vidéo trouvée dans tes dossiers (Vidéos, Bureau, Téléchargements, Documents, OneDrive).",
      });
      el.querySelector<HTMLElement>(".vd-sub")!.textContent = `${plural(items.length, "vidéo")} · double-clic pour regarder`;
      const showAll = showAllFiles();
      filterBar(el.querySelector<HTMLElement>(".vd-filters")!, filters, { kinds: false, showAllToggle: true }, (f) => {
        filters = { ...f, kind: "video" };
        ctx.storage.set("filters", { date: filters.date, size: filters.size, sort: filters.sort });
        showAllFiles() !== showAll ? load() : draw();
      });
      // Durées lues dans les fichiers MP4 / MOV, ajoutées aux cartes déjà affichées.
      const my = ++seq;
      const index = new Map(items.map((f, i) => [f.path, i]));
      loadMeta(
        ctx.invoke,
        items.slice(0, 3000).filter((f) => /\.(mp4|m4v|mov|3gp)$/i.test(f.name)).map((f) => f.path),
        (list) => {
          for (const m of list) {
            const i = index.get(m.path);
            if (i === undefined || !m.duration) continue;
            items[i].duration = m.duration;
            const ico = grid.querySelector<HTMLElement>(`.fg-item[data-i="${i}"] .fg-ico`);
            if (ico && !ico.querySelector(".fg-dur")) ico.insertAdjacentHTML("beforeend", `<span class="fg-dur">${fmtDuration(m.duration)}</span>`);
          }
        },
        () => my === seq && el.isConnected,
      );
    };

    const load = async () => {
      const my = ++seq;
      const slow = setTimeout(() => my === seq && (grid.innerHTML = `<p class="sub fg-empty">Je rassemble tes vidéos…</p>`), 150);
      try {
        const list = await ctx.invoke<Raw[]>("media_library", { kind: "video", all: showAllFiles(), limit: 20000 });
        if (my !== seq) return;
        all = list.map((v) => ({ name: v.name, path: v.path, size: v.size, modified: v.modified }));
        draw();
      } catch (e) {
        if (my === seq) grid.innerHTML = `<p class="error">${esc(String(e))}</p>`;
      } finally {
        clearTimeout(slow);
      }
    };
    load();
    return () => {
      seq++;
      stopGrid();
    };
  },
};

export default module;
