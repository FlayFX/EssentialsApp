import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, fmtBytes } from "../../core/ui";
import { icon } from "../../core/icons";
import { type FileItem, renderFileGrid, sizePicker, type ViewSize } from "../../shared/filegrid";
import {
  applyFilters, countKinds, dayGroup, DEFAULT_FILTERS, favorites, type Filters, filterBar, isJunk, onFavoritesChanged, plural, showAllFiles,
} from "../../shared/filelib";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import "./style.css";

interface Folder { id: string; label: string; path: string }
interface Disk { name: string; mount: string; total: number; available: number }
interface Raw { name: string; path: string; dir?: boolean; size?: number | null; modified?: number | null; hidden?: boolean; target?: string | null }

const RECENT = "::recent";
const FAVS = "::favs";

/** Dossiers proposés en accès rapide. */
const QUICK: [string, string, string][] = [
  ["desktop", "Bureau", "desk"],
  ["downloads", "Téléchargements", "downloader"],
  ["documents", "Documents", "documents"],
  ["pictures", "Images", "pictures"],
  ["videos", "Vidéos", "videos"],
  ["music", "Musique", "music"],
  ["home", "Dossier perso", "home"],
];

const toItems = (list: Raw[]): FileItem[] =>
  list.map((f) => ({ name: f.name, path: f.path, dir: f.dir, size: f.dir ? null : f.size, modified: f.modified, hidden: f.hidden, target: f.target }));

const STAR = `<svg class="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.3L12 17.5 6.5 20.4l1-6.3L3 9.7l6.2-.9z"/></svg>`;
const DRIVE = `<svg class="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 14h18v5H3zM5 14l2.5-9h9L19 14M17 16.5h.01"/></svg>`;

/**
 * Navigateur de fichiers : Récents (médias et fichiers utiles), Favoris ou
 * un dossier, avec filtres et grille façon Explorateur.
 * `compact` = version Accueil (moins de boutons, pas de filtres).
 */
function browser(el: HTMLElement, ctx: ModuleContext, compact: boolean) {
  const key = compact ? "widget" : "full";
  let size = ctx.storage.get<ViewSize>(`size.${key}`, compact ? "small" : "medium");
  let filters: Filters = { ...DEFAULT_FILTERS, ...ctx.storage.get<Partial<Filters>>(`filters.${key}`, {}) };
  let place = RECENT;
  const history: string[] = [];
  let folders: Folder[] = [];
  let disks: Disk[] = [];
  let raw: FileItem[] = [];
  let text = "";
  let seq = 0;
  let stopGrid = () => {};

  el.innerHTML = compact
    ? `<div class="fm compact">
        <div class="fm-places"></div>
        <div class="fm-bar"><button class="icon-btn fm-back" title="Retour" aria-label="Retour">←</button><div class="fm-path ellipsis"></div><span class="fm-sizes"></span></div>
        <div class="fm-grid"></div>
      </div>`
    : `<div class="fx">
        <nav class="fx-side" aria-label="Emplacements"></nav>
        <div class="fx-main fm">
          <div class="fm-bar">
            <button class="icon-btn fm-back" title="Retour (Alt+←)" aria-label="Retour">←</button>
            <button class="icon-btn fm-up" title="Dossier parent" aria-label="Dossier parent">↑</button>
            <div class="fm-path ellipsis"></div>
            <label class="fm-filter"><span class="sr-only">Filtrer par nom</span>${icon("search", 14)}<input type="search" placeholder="Filtrer…" /></label>
            <button class="icon-btn fm-refresh" title="Actualiser (F5)" aria-label="Actualiser">↻</button>
            <span class="fm-sizes"></span>
          </div>
          <div class="fx-filters"></div>
          <div class="fx-info sub" aria-live="polite"></div>
          <div class="fm-grid"></div>
        </div>
      </div>`;
  const grid = el.querySelector<HTMLElement>(".fm-grid")!;
  const isDir = () => place !== RECENT && place !== FAVS;

  // ---------- Emplacements ----------
  const placeBtn = (target: string, label: string, ico: string, extra = "") =>
    `<button class="fx-place ${place === target ? "on" : ""}" data-place="${esc(target)}" title="${esc(target.startsWith("::") ? label : target)}">${ico}<span class="ellipsis">${esc(label)}</span>${extra}</button>`;

  const drawPlaces = () => {
    if (compact) {
      const box = el.querySelector<HTMLElement>(".fm-places")!;
      box.innerHTML = `<div class="quick-files">${placeBtn(RECENT, "Récents", icon("recent", 18))}${QUICK.slice(0, 3)
        .map(([id, label, ico]) => {
          const f = folders.find((x) => x.id === id);
          return f ? placeBtn(f.path, label, icon(ico, 18)) : "";
        })
        .join("")}</div>`;
      box.querySelectorAll<HTMLElement>(".fx-place").forEach((b) => b.classList.add("quick-file"));
    } else {
      const side = el.querySelector<HTMLElement>(".fx-side")!;
      const favs = favorites();
      side.innerHTML = `${placeBtn(RECENT, "Récents", icon("recent", 18))}${placeBtn(FAVS, "Favoris", STAR, favs.length ? `<span class="fx-count">${favs.length}</span>` : "")}
        <div class="fx-title">Dossiers</div>
        ${QUICK.map(([id, label, ico]) => {
          const f = folders.find((x) => x.id === id);
          return f ? placeBtn(f.path, label, icon(ico, 18)) : "";
        }).join("")}
        ${disks.length ? `<div class="fx-title">Disques</div>${disks
          .map((d) => {
            const used = d.total ? Math.round(((d.total - d.available) / d.total) * 100) : 0;
            const label = `${d.name && d.name !== d.mount ? `${d.name} ` : ""}(${d.mount.replace(/\\$/, "")})`;
            return placeBtn(d.mount, label, DRIVE, `<span class="fx-disk" title="${fmtBytes(d.available)} libres sur ${fmtBytes(d.total)}"><span style="width:${used}%"></span></span>`);
          })
          .join("")}` : ""}
        <button class="fx-place fx-pc" data-pc="1" title="Ouvrir « Ce PC » dans l'Explorateur">${icon("pc", 18)}<span>Ce PC</span></button>`;
    }
    el.querySelectorAll<HTMLElement>("[data-place]").forEach((b) => (b.onclick = () => go(b.dataset.place!)));
    el.querySelector<HTMLElement>("[data-pc]")?.addEventListener("click", () => ctx.invoke("open_this_pc").catch((e) => ctx.toast(String(e), true)));
  };

  const crumbs = () => {
    const path = el.querySelector<HTMLElement>(".fm-path")!;
    if (place === RECENT) return (path.innerHTML = `<b class="fm-here">Récents</b>`);
    if (place === FAVS) return (path.innerHTML = `<b class="fm-here">Favoris</b>`);
    const parts = place.split(/[\\/]/).filter(Boolean);
    const sep = place.includes("\\") ? "\\" : "/";
    let acc = "";
    path.innerHTML = parts
      .map((p, i) => {
        acc = i === 0 ? (place.startsWith("/") ? `/${p}` : `${p}${sep}`) : `${acc.endsWith(sep) ? acc : acc + sep}${p}`;
        return `${i ? `<span class="sub">›</span>` : ""}<button class="fm-crumb" data-go="${esc(acc)}">${esc(p)}</button>`;
      })
      .join("");
    path.querySelectorAll<HTMLElement>("[data-go]").forEach((b) => (b.onclick = () => go(b.dataset.go!)));
    path.scrollLeft = path.scrollWidth;
  };

  // ---------- Données ----------
  const fetchPlace = async (force = false): Promise<FileItem[]> => {
    const all = showAllFiles();
    if (place === RECENT) return toItems(await ctx.invoke<Raw[]>("media_library", { all, limit: compact ? 80 : 4000, force }));
    if (place === FAVS) return favorites().map((f) => ({ name: f.name, path: f.path, dir: f.dir }));
    return toItems(await ctx.invoke<Raw[]>("dir_list", { path: place, hidden: all }));
  };

  const load = async (force = false) => {
    const my = ++seq;
    const slow = setTimeout(() => {
      if (my === seq) grid.innerHTML = `<p class="sub fg-empty">${place === RECENT ? "Je cherche tes photos, vidéos, musiques et documents… La première fois peut prendre quelques secondes." : "Chargement…"}</p>`;
    }, 150);
    try {
      const items = await fetchPlace(force);
      if (my !== seq) return;
      raw = items;
      draw();
    } catch (e) {
      if (my === seq) grid.innerHTML = `<p class="sub fg-empty">${esc(String(e))}</p>`;
    } finally {
      clearTimeout(slow);
    }
  };

  /** Applique filtres et tri sans relire le disque. */
  const draw = () => {
    const showAll = showAllFiles();
    let items = applyFilters(raw, compact ? { ...DEFAULT_FILTERS, sort: place === RECENT ? "date" : "name" } : filters, { showAll, keepFolders: isDir() });
    if (text) items = items.filter((f) => f.name.toLowerCase().includes(text));
    const grouped = !compact && place === RECENT && filters.sort === "date";
    stopGrid();
    stopGrid = renderFileGrid(grid, ctx, items, size, {
      folder: isDir() ? place : undefined,
      openDir: go,
      refresh: () => load(),
      groupBy: grouped ? (f) => dayGroup(f.modified) : undefined,
      empty: place === FAVS
        ? "Aucun favori pour l'instant. Clic droit sur un fichier ou un dossier → « Ajouter aux favoris »."
        : raw.length
          ? "Rien ne correspond à ces filtres."
          : isDir() ? "Ce dossier est vide." : "Aucun fichier récent.",
    });
    if (!compact) {
      filterBar(el.querySelector<HTMLElement>(".fx-filters")!, filters, { counts: countKinds(raw, showAll), showAllToggle: true }, (f) => {
        const reload = showAllFiles() !== showAll;
        filters = f;
        ctx.storage.set(`filters.${key}`, filters);
        reload ? load() : draw();
      });
      const hidden = showAll ? 0 : raw.filter((f) => isJunk(f)).length;
      const files = items.filter((f) => !f.dir).length;
      const dirs = items.length - files;
      el.querySelector<HTMLElement>(".fx-info")!.textContent = [
        dirs ? plural(dirs, "dossier") : "",
        files || !dirs ? plural(files, "fichier") : "",
        hidden ? `${plural(hidden, "fichier technique masqué", "fichiers techniques masqués")}` : "",
      ].filter(Boolean).join(" · ");
      el.querySelector<HTMLElement>(".fm-up")!.toggleAttribute("disabled", !isDir() || !parentOf(place));
    }
    crumbs();
    el.querySelector<HTMLElement>(".fm-back")!.toggleAttribute("disabled", !history.length);
  };

  const parentOf = (p: string) => {
    const t = p.replace(/[\\/]+$/, "");
    const i = Math.max(t.lastIndexOf("\\"), t.lastIndexOf("/"));
    if (i < 0) return null;
    const up = t.slice(0, i);
    return up.length === 2 && up[1] === ":" ? up + "\\" : up || "/";
  };

  const go = (target: string) => {
    if (target === place) return;
    history.push(place);
    place = target;
    drawPlaces();
    load();
    grid.scrollTop = 0;
  };
  const back = () => {
    if (!history.length) return;
    place = history.pop()!;
    drawPlaces();
    load();
  };
  el.querySelector<HTMLElement>(".fm-back")!.onclick = back;
  el.querySelector<HTMLElement>(".fm-up")?.addEventListener("click", () => {
    const up = isDir() ? parentOf(place) : null;
    if (up) go(up);
  });
  el.querySelector<HTMLElement>(".fm-refresh")?.addEventListener("click", () => load(true));
  el.addEventListener("keydown", (e) => {
    const typing = (e.target as HTMLElement).closest("input, textarea, select");
    if ((e.altKey && e.key === "ArrowLeft") || (e.key === "Backspace" && !typing)) (e.preventDefault(), back());
  });

  const drawSizes = () => {
    const box = el.querySelector<HTMLElement>(".fm-sizes")!;
    box.innerHTML = sizePicker(size);
    box.querySelectorAll<HTMLElement>("[data-size]").forEach((b) => {
      b.onclick = () => {
        size = b.dataset.size as ViewSize;
        ctx.storage.set(`size.${key}`, size);
        drawSizes();
        draw();
      };
    });
  };
  drawSizes();
  const f = el.querySelector<HTMLInputElement>(".fm-filter input");
  if (f) f.oninput = () => ((text = f.value.trim().toLowerCase()), draw());

  // Fichiers déposés depuis l'Explorateur dans le dossier ouvert : copiés ici.
  let unDrop: (() => void) | null = null;
  try {
    getCurrentWebview()
      .onDragDropEvent((e) => {
        if (e.payload.type !== "drop" || !isDir() || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const { x, y } = e.payload.position;
        const scale = window.devicePixelRatio || 1;
        if (x / scale < r.left || x / scale > r.right || y / scale < r.top || y / scale > r.bottom) return;
        ctx.invoke<string[]>("files_paste", { sources: e.payload.paths, dest: place, cut: false })
          .then((d) => (ctx.toast(`${d.length} élément(s) copié(s) ici`), load()))
          .catch((err) => ctx.toast(String(err), true));
      })
      .then((u) => (unDrop = u))
      .catch(() => {});
  } catch {
    /* démo web */
  }

  const offFav = onFavoritesChanged(() => {
    drawPlaces();
    if (place === FAVS) load();
  });

  drawPlaces();
  load();
  ctx.invoke<Folder[]>("user_folders").then((list) => ((folders = list), drawPlaces())).catch(() => {});
  if (!compact) ctx.invoke<Disk[]>("list_disks").then((list) => ((disks = list), drawPlaces())).catch(() => {});
  return () => {
    seq++;
    unDrop?.();
    offFav();
    stopGrid();
  };
}

const module: EssentialsModule = {
  id: "explorer",
  name: "Mes fichiers",
  description: "Tes photos, vidéos, musiques et documents récents, tes favoris et tes dossiers, avec filtres, aperçus, visionneuse, clic droit et glisser-déposer. Les fichiers techniques sont masqués.",
  icon: "📁",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["fichiers"],
  category: "fichiers",
  permissions: ["fs.recent", "fs.manage", "fs.search", "apps.launch", "system.info"],

  full: (el, ctx) => {
    el.innerHTML = `<div class="page-header"><div><h1>Mes fichiers</h1><p>Double-clic pour ouvrir, clic droit pour plus d'options, glisse un fichier vers une autre app.</p></div></div><section class="panel fm-host"></section>`;
    return browser(el.querySelector<HTMLElement>(".fm-host")!, ctx, false);
  },

  widgets: {
    medium: (el, ctx) => browser(el, ctx, true),
    large: (el, ctx) => browser(el, ctx, true),
  },
};

export default module;
