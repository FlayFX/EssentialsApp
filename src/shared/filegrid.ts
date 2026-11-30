/**
 * Grille de fichiers façon Explorateur Windows, partagée par « Mes fichiers »
 * (Accueil et vue complète) :
 * - tailles d'icônes (petites, moyennes, grandes) ou liste détaillée ;
 * - aperçu des photos et vidéos, visionneuse intégrée (← → pour naviguer) ;
 * - clic droit : ouvrir, emplacement, couper, copier, coller, renommer,
 *   extraire, corbeille, propriétés ; raccourcis Ctrl+C / X / V, Suppr, F2 ;
 * - glisser un fichier vers une autre app (Discord, Bureau…) et déposer des
 *   fichiers dans le dossier ouvert.
 */

import { Channel, convertFileSrc } from "@tauri-apps/api/core";
import type { ModuleContext } from "../core/types";
import { esc, fmtBytes, fmtDate, modal } from "../core/ui";

export interface FileItem { name: string; path: string; dir?: boolean; size?: number | null; modified?: number | null }
export type ViewSize = "small" | "medium" | "large" | "list";

export interface GridOptions {
  /** Dossier affiché (active Coller, Nouveau dossier et le dépôt de fichiers). */
  folder?: string;
  /** Ouvrir un dossier dans l'app plutôt que dans l'Explorateur. */
  openDir?: (path: string) => void;
  /** À rappeler après une action (corbeille, renommage, collage…). */
  refresh: () => void;
}

const IMG = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "ico", "svg"];
const VID = ["mp4", "webm", "mov", "m4v", "ogv"];
const ARCH = ["zip", "rar", "7z", "tar", "gz", "tgz", "xz", "bz2"];
const ext = (n: string) => (n.includes(".") ? n.split(".").pop()!.toLowerCase() : "");
export const isImage = (f: FileItem) => !f.dir && IMG.includes(ext(f.name));
export const isVideo = (f: FileItem) => !f.dir && VID.includes(ext(f.name));
const isArchive = (f: FileItem) => !f.dir && ARCH.includes(ext(f.name));
const folderOf = (p: string) => p.replace(/[\\/][^\\/]*$/, "");

/** Couleur d'étiquette par type de fichier (comme les icônes de Windows). */
function typeColor(e: string): string {
  if (["pdf"].includes(e)) return "#e5484d";
  if (["doc", "docx", "odt", "rtf", "txt", "md"].includes(e)) return "#3e7bfa";
  if (["xls", "xlsx", "csv", "ods"].includes(e)) return "#1f9d55";
  if (["ppt", "pptx", "odp"].includes(e)) return "#e8692c";
  if (ARCH.includes(e)) return "#b07d2b";
  if (["mp3", "wav", "flac", "ogg", "m4a"].includes(e)) return "#9b5de5";
  if (["exe", "msi", "lnk", "bat"].includes(e)) return "#5b6475";
  if (VID.includes(e) || ["mkv", "avi"].includes(e)) return "#d6336c";
  return "#6b7385";
}

const FOLDER_SVG = `<svg viewBox="0 0 48 40" aria-hidden="true"><path d="M2 6a4 4 0 0 1 4-4h12l4 5h20a4 4 0 0 1 4 4v23a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="#f2b84b"/><path d="M2 13h44v21a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="#f7cb6b"/></svg>`;
const fileSvg = (e: string) => `<svg viewBox="0 0 40 48" aria-hidden="true"><path d="M4 2h22l10 10v32a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="var(--chip)" stroke="var(--border)"/><path d="M26 2v10h10" fill="none" stroke="var(--border)"/>${e ? `<rect x="2" y="28" width="${Math.min(36, 8 + e.length * 7)}" height="12" rx="3" fill="${typeColor(e)}"/><text x="${4 + 2}" y="37.5" font-size="8.5" font-family="var(--mono)" font-weight="700" fill="#fff">${esc(e.slice(0, 4).toUpperCase())}</text>` : ""}</svg>`;

function thumb(f: FileItem): string {
  if (f.dir) return `<span class="fg-ico">${FOLDER_SVG}</span>`;
  if (isImage(f)) return `<span class="fg-ico fg-media"><img src="${esc(convertFileSrc(f.path))}" alt="" loading="lazy" draggable="false" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'fg-fallback'}))" /></span>`;
  if (isVideo(f)) return `<span class="fg-ico fg-media"><video src="${esc(convertFileSrc(f.path))}#t=1" preload="metadata" muted playsinline></video><span class="fg-play" aria-hidden="true">▶</span></span>`;
  return `<span class="fg-ico">${fileSvg(ext(f.name))}</span>`;
}

// ---------- Presse-papiers de fichiers ----------

let clip: { paths: string[]; cut: boolean } | null = null;

async function copyFiles(ctx: ModuleContext, paths: string[], cut: boolean) {
  clip = { paths, cut };
  await ctx.invoke("clipboard_set_files", { paths, cut }).catch(() => {});
  ctx.toast(`${paths.length} élément(s) ${cut ? "coupé(s)" : "copié(s)"}`);
}

async function paste(ctx: ModuleContext, dest: string, refresh: () => void) {
  // Fichiers copiés dans l'Explorateur d'abord, sinon ceux copiés dans l'app.
  const sys = await ctx.invoke<{ paths: string[]; cut: boolean }>("clipboard_get_files").catch(() => null);
  const src = sys?.paths.length ? sys : clip;
  if (!src?.paths.length) return ctx.toast("Rien à coller.", true);
  try {
    const done = await ctx.invoke<string[]>("files_paste", { sources: src.paths, dest, cut: src.cut });
    if (src.cut) clip = null;
    ctx.toast(`${done.length} élément(s) collé(s)`);
    refresh();
  } catch (e) {
    ctx.toast(String(e), true);
  }
}

// ---------- Visionneuse photo / vidéo ----------

export function openViewer(items: FileItem[], start: number, ctx: ModuleContext) {
  const media = items.filter((f) => isImage(f) || isVideo(f));
  let i = Math.max(0, media.indexOf(items[start]));
  const wrap = document.createElement("div");
  wrap.className = "viewer";
  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-label", "Visionneuse");
  document.body.appendChild(wrap);
  const draw = () => {
    const f = media[i];
    wrap.innerHTML = `<div class="viewer-top"><span class="ellipsis">${esc(f.name)}</span><span class="sub">${i + 1} / ${media.length}</span><span class="grow"></span>
        <button class="chip" data-v="open">Ouvrir avec…</button><button class="chip" data-v="reveal">Emplacement</button><button class="icon-btn" data-v="close" aria-label="Fermer">×</button></div>
      <div class="viewer-stage">${isVideo(f) ? `<video src="${esc(convertFileSrc(f.path))}" controls autoplay></video>` : `<img src="${esc(convertFileSrc(f.path))}" alt="${esc(f.name)}" />`}</div>
      ${media.length > 1 ? `<button class="viewer-nav prev" data-v="prev" aria-label="Précédent">‹</button><button class="viewer-nav next" data-v="next" aria-label="Suivant">›</button>` : ""}`;
    wrap.querySelectorAll<HTMLElement>("[data-v]").forEach((b) => (b.onclick = () => act(b.dataset.v!)));
  };
  const act = (a: string) => {
    const f = media[i];
    if (a === "close") return close();
    if (a === "prev") (i = (i - 1 + media.length) % media.length), draw();
    if (a === "next") (i = (i + 1) % media.length), draw();
    if (a === "open") ctx.invoke("launch_path", { path: f.path }).catch((e) => ctx.toast(String(e), true));
    if (a === "reveal") ctx.invoke("reveal_path", { path: f.path }).catch((e) => ctx.toast(String(e), true));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") act("prev");
    else if (e.key === "ArrowRight") act("next");
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    wrap.remove();
  };
  wrap.addEventListener("mousedown", (e) => (e.target as HTMLElement).classList.contains("viewer-stage") && close());
  window.addEventListener("keydown", onKey, true);
  draw();
}

// ---------- Menu clic droit ----------

/** Entrée de menu : [texte, action, raccourci], « - » (séparateur) ou « #Titre » (section). */
export type MenuEntry = [label: string, run: () => void, key?: string] | "-" | `#${string}`;

export function showMenu(x: number, y: number, entries: MenuEntry[]) {
  document.querySelector(".ctx-menu")?.remove();
  const m = document.createElement("div");
  m.className = "ctx-menu";
  m.setAttribute("role", "menu");
  m.innerHTML = entries
    .map((e, i) => (e === "-" ? `<div class="ctx-sep"></div>` : typeof e === "string" ? `<div class="ctx-title">${esc(e.slice(1))}</div>` : `<button role="menuitem" data-i="${i}"><span>${esc(e[0])}</span>${e[2] ? `<kbd>${esc(e[2])}</kbd>` : ""}</button>`))
    .join("");
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.min(x, window.innerWidth - r.width - 8)}px`;
  m.style.top = `${Math.min(y, window.innerHeight - r.height - 8)}px`;
  const close = () => (m.remove(), window.removeEventListener("mousedown", out, true), window.removeEventListener("keydown", esc_, true));
  const out = (e: MouseEvent) => !m.contains(e.target as Node) && close();
  const esc_ = (e: KeyboardEvent) => e.key === "Escape" && close();
  m.querySelectorAll<HTMLElement>("[data-i]").forEach((b) => {
    b.onclick = () => {
      close();
      (entries[Number(b.dataset.i)] as [string, () => void])[1]();
    };
  });
  setTimeout(() => (window.addEventListener("mousedown", out, true), window.addEventListener("keydown", esc_, true)));
  (m.querySelector("button") as HTMLElement | null)?.focus();
}

// ---------- Glisser vers une autre app ----------

/** Petite image PNG affichée sous la souris pendant le glisser. */
function dragImage(count: number): string {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f2b84b";
  g.beginPath();
  g.roundRect(8, 14, 48, 38, 6);
  g.fill();
  if (count > 1) {
    g.fillStyle = "#ff8a3d";
    g.beginPath();
    g.arc(50, 16, 12, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#fff";
    g.font = "bold 13px sans-serif";
    g.textAlign = "center";
    g.fillText(String(count), 50, 21);
  }
  return c.toDataURL("image/png");
}

async function dragOut(ctx: ModuleContext, paths: string[]) {
  try {
    const onEvent = new Channel<unknown>();
    await ctx.invoke("plugin:drag|start_drag", { item: paths, image: dragImage(paths.length), onEvent });
  } catch {
    /* démo web ou système sans glisser natif */
  }
}

// ---------- La grille ----------

export function renderFileGrid(el: HTMLElement, ctx: ModuleContext, items: FileItem[], size: ViewSize, opts: GridOptions) {
  const selected = new Set<number>();
  el.classList.add("fg-host");
  el.tabIndex = 0;
  el.innerHTML = items.length
    ? `<div class="fg fg-${size}" role="listbox" aria-multiselectable="true">${items
        .map((f, i) => size === "list"
          ? `<div class="fg-item" role="option" data-i="${i}" title="${esc(f.path)}">${thumb(f)}<span class="fg-name ellipsis">${esc(f.name)}</span>
              <span class="fg-meta ellipsis">${esc(folderOf(f.path))}</span><span class="fg-meta">${f.size != null ? fmtBytes(f.size) : ""}</span><span class="fg-meta">${f.modified ? fmtDate(f.modified) : ""}</span></div>`
          : `<div class="fg-item" role="option" data-i="${i}" title="${esc(f.path)}">${thumb(f)}<span class="fg-name">${esc(f.name)}</span></div>`)
        .join("")}</div>`
    : `<p class="sub fg-empty">${opts.folder ? "Ce dossier est vide." : "Aucun fichier."}</p>`;

  const sel = () => [...selected].map((i) => items[i]);
  const mark = () => el.querySelectorAll<HTMLElement>(".fg-item").forEach((n) => n.classList.toggle("sel", selected.has(Number(n.dataset.i))));
  const open = (f: FileItem, i: number) => {
    if (f.dir && opts.openDir) return opts.openDir(f.path);
    if (isImage(f) || isVideo(f)) return openViewer(items, i, ctx);
    ctx.invoke("launch_path", { path: f.path }).catch((e) => ctx.toast(String(e), true));
  };
  const trash = async (list: FileItem[]) => {
    if (!list.length) return;
    try {
      await ctx.invoke("files_trash", { paths: list.map((f) => f.path) });
      ctx.toast(`${list.length} élément(s) mis à la corbeille`);
      opts.refresh();
    } catch (e) {
      ctx.toast(String(e), true);
    }
  };
  const rename = (f: FileItem) => {
    const { el: body, close } = modal("Renommer", `<label class="field"><span>Nouveau nom</span><input class="input" id="nn" value="${esc(f.name)}" /></label>
      <div class="row"><span class="grow"></span><button class="btn" id="ok">Renommer</button></div>`);
    const input = body.querySelector<HTMLInputElement>("#nn")!;
    input.focus();
    input.setSelectionRange(0, f.dir || !f.name.includes(".") ? f.name.length : f.name.lastIndexOf("."));
    const go = () =>
      ctx.invoke("file_rename", { path: f.path, name: input.value }).then(() => (close(), opts.refresh())).catch((e) => ctx.toast(String(e), true));
    body.querySelector<HTMLElement>("#ok")!.onclick = go;
    input.onkeydown = (e) => e.key === "Enter" && go();
  };
  const extract = async (f: FileItem) => {
    ctx.toast(`Extraction de ${f.name}…`);
    try {
      const dest = await ctx.invoke<string>("archive_extract", { path: f.path });
      ctx.toast("Extrait dans " + dest.split(/[\\/]/).pop());
      opts.refresh();
    } catch (e) {
      ctx.toast(String(e), true);
    }
  };
  const newFolder = async () => {
    if (!opts.folder) return;
    try {
      await ctx.invoke("folder_create", { dir: opts.folder });
      opts.refresh();
    } catch (e) {
      ctx.toast(String(e), true);
    }
  };

  const itemMenu = (x: number, y: number, i: number) => {
    if (!selected.has(i)) (selected.clear(), selected.add(i), mark());
    const list = sel();
    const f = items[i];
    const one = list.length === 1;
    const entries: MenuEntry[] = [
      [f.dir ? "Ouvrir" : isImage(f) || isVideo(f) ? "Aperçu" : "Ouvrir", () => open(f, i), "Entrée"],
      ...(!f.dir && (isImage(f) || isVideo(f)) ? [["Ouvrir avec l'app par défaut", () => ctx.invoke("launch_path", { path: f.path })] as MenuEntry] : []),
      ["Ouvrir l'emplacement", () => ctx.invoke("reveal_path", { path: f.path }).catch((e) => ctx.toast(String(e), true))],
      "-",
      ["Couper", () => copyFiles(ctx, list.map((x) => x.path), true), "Ctrl+X"],
      ["Copier", () => copyFiles(ctx, list.map((x) => x.path), false), "Ctrl+C"],
      ...(opts.folder ? [["Coller", () => paste(ctx, opts.folder!, opts.refresh), "Ctrl+V"] as MenuEntry] : []),
      ["Copier le chemin", () => navigator.clipboard.writeText(list.map((x) => x.path).join("\n")).then(() => ctx.toast("Chemin copié"))],
      ...(one && isArchive(f) ? ["-", ["Extraire ici", () => extract(f)]] as MenuEntry[] : []),
      "-",
      ...(one ? [["Renommer", () => rename(f), "F2"] as MenuEntry] : []),
      ["Supprimer", () => trash(list), "Suppr"],
      "-",
      ...(one ? [["Propriétés", () => ctx.invoke("file_properties", { path: f.path }).catch((e) => ctx.toast(String(e), true))] as MenuEntry] : []),
    ];
    showMenu(x, y, entries.filter((e, k, a) => !(e === "-" && (k === 0 || a[k - 1] === "-" || k === a.length - 1))));
  };
  const backgroundMenu = (x: number, y: number) => {
    if (!opts.folder) return;
    showMenu(x, y, [
      ["Coller", () => paste(ctx, opts.folder!, opts.refresh), "Ctrl+V"],
      ["Nouveau dossier", newFolder],
      "-",
      ["Actualiser", opts.refresh, "F5"],
      ["Ouvrir dans l'Explorateur", () => ctx.invoke("launch_path", { path: opts.folder })],
    ]);
  };

  // Souris : sélection, double-clic, clic droit, glisser vers l'extérieur.
  let down: { x: number; y: number; i: number } | null = null;
  el.onmousedown = (e) => {
    const n = (e.target as HTMLElement).closest<HTMLElement>(".fg-item");
    if (!n) {
      if (e.button === 0) (selected.clear(), mark());
      return;
    }
    const i = Number(n.dataset.i);
    if (e.button === 0) {
      if (e.ctrlKey || e.metaKey) selected.has(i) ? selected.delete(i) : selected.add(i);
      else if (!selected.has(i)) (selected.clear(), selected.add(i));
      mark();
      down = { x: e.clientX, y: e.clientY, i };
    }
  };
  el.onmousemove = (e) => {
    if (!down || !(e.buttons & 1)) return (down = null);
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) {
      down = null;
      dragOut(ctx, sel().map((f) => f.path));
    }
  };
  el.onmouseup = () => (down = null);
  el.ondblclick = (e) => {
    const n = (e.target as HTMLElement).closest<HTMLElement>(".fg-item");
    if (n) open(items[Number(n.dataset.i)], Number(n.dataset.i));
  };
  el.oncontextmenu = (e) => {
    e.preventDefault();
    const n = (e.target as HTMLElement).closest<HTMLElement>(".fg-item");
    if (n) itemMenu(e.clientX, e.clientY, Number(n.dataset.i));
    else backgroundMenu(e.clientX, e.clientY);
  };
  // Clavier (quand la grille a le focus).
  el.onkeydown = (e) => {
    const list = sel();
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "c" && list.length) copyFiles(ctx, list.map((f) => f.path), false);
    else if ((e.ctrlKey || e.metaKey) && k === "x" && list.length) copyFiles(ctx, list.map((f) => f.path), true);
    else if ((e.ctrlKey || e.metaKey) && k === "v" && opts.folder) paste(ctx, opts.folder, opts.refresh);
    else if ((e.ctrlKey || e.metaKey) && k === "a") (items.forEach((_, i) => selected.add(i)), mark());
    else if (e.key === "Delete" && list.length) trash(list);
    else if (e.key === "F2" && list.length === 1) rename(list[0]);
    else if (e.key === "F5") opts.refresh();
    else if (e.key === "Enter" && list.length === 1) open(list[0], items.indexOf(list[0]));
    else return;
    e.preventDefault();
  };
  // Les vidéos montrent leur image à 1 s sans se lancer.
  el.querySelectorAll<HTMLVideoElement>("video").forEach((v) => (v.onerror = () => v.replaceWith(Object.assign(document.createElement("span"), { className: "fg-fallback" }))));
}

/** Boutons de taille d'affichage (petit, moyen, grand, liste). */
export function sizePicker(current: ViewSize): string {
  const b = (s: ViewSize, label: string, d: string) =>
    `<button class="fg-size ${s === current ? "on" : ""}" data-size="${s}" title="${label}" aria-label="${label}" aria-pressed="${s === current}"><svg class="ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg></button>`;
  return `<div class="fg-sizes" role="group" aria-label="Taille des icônes">
    ${b("small", "Petites icônes", "M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z")}
    ${b("medium", "Icônes moyennes", "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z")}
    ${b("large", "Grandes icônes", "M4 4h16v16H4z")}
    ${b("list", "Liste détaillée", "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01")}
  </div>`;
}
