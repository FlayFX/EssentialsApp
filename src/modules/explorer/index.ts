import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { icon } from "../../core/icons";
import { type FileItem, renderFileGrid, sizePicker, type ViewSize } from "../../shared/filegrid";
import { getCurrentWebview } from "@tauri-apps/api/webview";

interface Folder { id: string; label: string; path: string }

/** Accès rapide : Ce PC + les dossiers les plus utilisés. */
const QUICK: [string, string, string][] = [
  ["pc", "Ce PC", "pc"],
  ["downloads", "Téléchargements", "downloader"],
  ["documents", "Documents", "documents"],
  ["pictures", "Images", "pictures"],
  ["videos", "Vidéos", "videos"],
  ["desktop", "Bureau", "desk"],
  ["music", "Musique", "music"],
  ["home", "Dossier perso", "home"],
];

function quickHtml(folders: Folder[], max: number, current = ""): string {
  return `<div class="quick-files">${QUICK.slice(0, max).map(([id, label, ico]) => {
    if (id === "pc") return `<button class="quick-file" data-pc="1">${icon(ico, 18)}<span class="ellipsis">${label}</span></button>`;
    const f = folders.find((x) => x.id === id);
    return f ? `<button class="quick-file ${f.path === current ? "on" : ""}" data-folder="${esc(f.path)}" title="${esc(f.path)}">${icon(ico, 18)}<span class="ellipsis">${label}</span></button>` : "";
  }).join("")}</div>`;
}

const toItems = (list: { name: string; path: string; dir?: boolean; size?: number | null; modified?: number | null }[]): FileItem[] =>
  list.map((f) => ({ name: f.name, path: f.path, dir: f.dir, size: f.dir ? null : f.size, modified: f.modified }));

/**
 * Navigateur de fichiers : Récents ou un dossier, avec la grille façon
 * Explorateur. `compact` = version Accueil (moins de boutons).
 */
function browser(el: HTMLElement, ctx: ModuleContext, compact: boolean) {
  const key = compact ? "widget" : "full";
  let size = ctx.storage.get<ViewSize>(`size.${key}`, compact ? "small" : "medium");
  let folder: string | null = null;
  const history: (string | null)[] = [];
  let folders: Folder[] = [];
  let filter = "";

  el.innerHTML = `<div class="fm ${compact ? "compact" : ""}">
    <div class="fm-places"></div>
    <div class="fm-bar">
      <button class="icon-btn fm-back" title="Retour" aria-label="Retour">←</button>
      <div class="fm-path ellipsis"></div>
      ${compact ? "" : `<label class="fm-filter"><span class="sr-only">Filtrer</span>${icon("search", 14)}<input type="search" placeholder="Filtrer…" /></label>`}
      <span class="fm-sizes"></span>
    </div>
    <div class="fm-grid"></div>
  </div>`;
  const grid = el.querySelector<HTMLElement>(".fm-grid")!;

  const crumbs = () => {
    const path = el.querySelector<HTMLElement>(".fm-path")!;
    if (!folder) return (path.innerHTML = `<b>Récents</b>`);
    const parts = folder.split(/[\\/]/).filter(Boolean);
    const sep = folder.includes("\\") ? "\\" : "/";
    let acc = folder.startsWith("/") ? "" : "";
    path.innerHTML = `<button class="fm-crumb" data-go="">Récents</button>` + parts.map((p, i) => {
      acc = i === 0 ? (folder!.startsWith("/") ? `/${p}` : `${p}${sep}`) : `${acc.endsWith(sep) ? acc : acc + sep}${p}`;
      return `<span class="sub">›</span><button class="fm-crumb" data-go="${esc(acc)}">${esc(p)}</button>`;
    }).join("");
    path.querySelectorAll<HTMLElement>("[data-go]").forEach((b) => (b.onclick = () => go(b.dataset.go || null)));
  };

  const load = async () => {
    let items: FileItem[];
    try {
      items = folder
        ? toItems(await ctx.invoke("dir_list", { path: folder }))
        : toItems(await ctx.invoke("recent_files", { limit: compact ? 24 : 120 }));
    } catch (e) {
      grid.innerHTML = `<p class="sub">${esc(String(e))}</p>`;
      return;
    }
    if (filter) items = items.filter((f) => f.name.toLowerCase().includes(filter));
    renderFileGrid(grid, ctx, items, size, { folder: folder ?? undefined, openDir: go, refresh: load });
    crumbs();
    el.querySelector<HTMLElement>(".fm-back")!.toggleAttribute("disabled", !history.length);
    el.querySelector<HTMLElement>(".fm-places")!.innerHTML = quickHtml(folders, compact ? 4 : 8, folder ?? "");
    bindPlaces();
  };
  const go = (path: string | null) => {
    history.push(folder);
    folder = path;
    load();
  };
  const bindPlaces = () => {
    el.querySelectorAll<HTMLElement>("[data-folder]").forEach((b) => (b.onclick = () => go(b.dataset.folder!)));
    el.querySelector<HTMLElement>("[data-pc]")?.addEventListener("click", () => ctx.invoke("open_this_pc").catch((e) => ctx.toast(String(e), true)));
  };
  el.querySelector<HTMLElement>(".fm-back")!.onclick = () => {
    if (!history.length) return;
    folder = history.pop()!;
    load();
  };
  const drawSizes = () => {
    const box = el.querySelector<HTMLElement>(".fm-sizes")!;
    box.innerHTML = sizePicker(size);
    box.querySelectorAll<HTMLElement>("[data-size]").forEach((b) => {
      b.onclick = () => {
        size = b.dataset.size as ViewSize;
        ctx.storage.set(`size.${key}`, size);
        drawSizes();
        load();
      };
    });
  };
  drawSizes();
  const f = el.querySelector<HTMLInputElement>(".fm-filter input");
  if (f) f.oninput = () => ((filter = f.value.trim().toLowerCase()), load());

  // Fichiers déposés depuis l'Explorateur dans le dossier ouvert : copiés ici.
  let unDrop: (() => void) | null = null;
  try {
    getCurrentWebview()
      .onDragDropEvent((e) => {
        if (e.payload.type !== "drop" || !folder || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const { x, y } = e.payload.position;
        const scale = window.devicePixelRatio || 1;
        if (x / scale < r.left || x / scale > r.right || y / scale < r.top || y / scale > r.bottom) return;
        ctx.invoke<string[]>("files_paste", { sources: e.payload.paths, dest: folder, cut: false })
          .then((d) => (ctx.toast(`${d.length} élément(s) copié(s) ici`), load()))
          .catch((err) => ctx.toast(String(err), true));
      })
      .then((u) => (unDrop = u))
      .catch(() => {});
  } catch {
    /* démo web */
  }

  ctx.invoke<Folder[]>("user_folders").then((f) => ((folders = f), load())).catch(() => load());
  return () => unDrop?.();
}

const module: EssentialsModule = {
  id: "explorer",
  name: "Mes fichiers",
  description: "Tes fichiers récents et tes dossiers en grille, avec aperçus, visionneuse photo / vidéo, clic droit (copier, coller, extraire, corbeille…) et glisser-déposer.",
  icon: "📁",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["fichiers"],
  category: "fichiers",
  permissions: ["fs.recent", "fs.manage", "fs.search", "apps.launch"],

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
