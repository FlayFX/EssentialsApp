import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, fmtDate, pageHeader } from "../../core/ui";
import { icon } from "../../core/icons";

interface Folder { id: string; label: string; path: string }
interface FileEntry { name: string; path: string; modified: number; size: number }

const FOLDER_ICONS: Record<string, string> = {
  home: "🏠", desktop: "🖥️", documents: "📄", downloads: "⬇️", pictures: "🖼️", music: "🎵", videos: "🎬",
};

function fileIcon(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "bmp"].includes(ext)) return "🖼️";
  if (["mp4", "mkv", "avi", "mov"].includes(ext)) return "🎬";
  if (["mp3", "wav", "flac", "ogg"].includes(ext)) return "🎵";
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "🗜️";
  if (["pdf"].includes(ext)) return "📕";
  if (["doc", "docx", "odt", "txt", "md"].includes(ext)) return "📝";
  if (["xls", "xlsx", "csv"].includes(ext)) return "📊";
  return "📄";
}

const open = (ctx: ModuleContext, path: string) =>
  ctx.invoke("launch_path", { path }).catch((e) => ctx.toast(String(e), true));

function foldersHtml(folders: Folder[]): string {
  return `<div class="folder-grid">${folders
    .map((f) => `<button class="folder" data-path="${esc(f.path)}" title="${esc(f.path)}"><span>${FOLDER_ICONS[f.id] ?? "📁"}</span>${esc(f.label)}</button>`)
    .join("")}</div>`;
}

function recentHtml(files: FileEntry[]): string {
  if (!files.length) return `<p class="muted">Aucun fichier récent trouvé.</p>`;
  return `<div class="file-list">${files
    .map((f) => `<div class="file-row" data-path="${esc(f.path)}" title="${esc(f.path)}">
      <span>${fileIcon(f.path.replace(/\.lnk$/i, ""))}</span><span class="grow ellipsis">${esc(f.name)}</span><span class="sub">${fmtDate(f.modified)}</span></div>`)
    .join("")}</div>`;
}

function bindOpen(el: HTMLElement, ctx: ModuleContext) {
  el.querySelectorAll<HTMLElement>("[data-path]").forEach((b) => (b.onclick = () => open(ctx, b.dataset.path!)));
}

/** Accès rapide : Ce PC + les dossiers les plus utilisés. */
const QUICK: [string, string, string][] = [
  ["pc", "Ce PC", ""],
  ["downloads", "Téléchargements", "downloader"],
  ["documents", "Documents", "documents"],
  ["pictures", "Images", "pictures"],
];

function quickHtml(folders: Folder[]): string {
  return `<div class="quick-files">${QUICK.map(([id, label, ico]) => {
    if (id === "pc") return `<button class="quick-file" data-pc="1">${icon("pc", 18)}<span class="ellipsis">${label}</span></button>`;
    const f = folders.find((x) => x.id === id);
    return f ? `<button class="quick-file" data-path="${esc(f.path)}" title="${esc(f.path)}">${icon(ico, 18)}<span class="ellipsis">${label}</span></button>` : "";
  }).join("")}</div>`;
}

async function quickWidget(el: HTMLElement, ctx: ModuleContext, recentCount: number) {
  const [folders, files] = await Promise.all([
    ctx.invoke<Folder[]>("user_folders"),
    recentCount ? ctx.invoke<FileEntry[]>("recent_files", { limit: recentCount }) : Promise.resolve([] as FileEntry[]),
  ]);
  el.innerHTML = quickHtml(folders) + (recentCount ? `<div class="quick-recent-title">Récents</div>${recentHtml(files)}` : "");
  bindOpen(el, ctx);
  el.querySelector<HTMLElement>("[data-pc]")?.addEventListener("click", () => ctx.invoke("open_this_pc").catch((e) => ctx.toast(String(e), true)));
}

const module: EssentialsModule = {
  id: "explorer",
  name: "Mes fichiers",
  description: "Ce PC, Téléchargements, Documents et tes fichiers récents, à portée de clic.",
  icon: "📁",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["fichiers"],
  category: "fichiers",
  permissions: ["fs.recent", "apps.launch"],

  full: async (el, ctx) => {
    const [folders, files] = await Promise.all([
      ctx.invoke<Folder[]>("user_folders"),
      ctx.invoke<FileEntry[]>("recent_files", { limit: 100 }),
    ]);
    el.innerHTML =
      pageHeader("Mes fichiers", "Accès rapide à tes dossiers et fichiers récents") +
      `<section class="panel"><h2>Accès rapide</h2>${quickHtml(folders)}</section><section class="panel"><h2>Dossiers</h2>${foldersHtml(folders)}</section>
      <section class="panel"><div class="row"><h2>Fichiers récents</h2>
        <input class="input search" id="q" placeholder="Rechercher…" /></div><div id="recent">${recentHtml(files)}</div></section>`;
    bindOpen(el, ctx);
    el.querySelector<HTMLElement>("[data-pc]")?.addEventListener("click", () => ctx.invoke("open_this_pc").catch((e) => ctx.toast(String(e), true)));
    const q = el.querySelector<HTMLInputElement>("#q")!;
    q.oninput = () => {
      const s = q.value.toLowerCase();
      const box = el.querySelector<HTMLElement>("#recent")!;
      box.innerHTML = recentHtml(files.filter((f) => f.name.toLowerCase().includes(s)));
      bindOpen(box, ctx);
    };
  },

  widgets: {
    small: (el, ctx) => quickWidget(el, ctx, 0),
    medium: (el, ctx) => quickWidget(el, ctx, 3),
    large: (el, ctx) => quickWidget(el, ctx, 8),
  },
};

export default module;
