/**
 * Grille de fichiers façon Explorateur Windows, partagée par l'app Fichiers
 * (Mes fichiers, Photos, Vidéos, Recherche) :
 * - tailles d'icônes (petites, moyennes, grandes), liste détaillée, mosaïque
 *   de photos (`tiles`) ou cartes vidéo (`cards`) ;
 * - groupes (« Aujourd'hui », « Hier », mois…) et affichage par morceaux pour
 *   les longues listes ; aperçus chargés seulement quand ils sont visibles ;
 * - visionneuse photo / vidéo intégrée (← → pour naviguer), lecture audio
 *   dans la barre du lecteur ;
 * - clic droit : ouvrir, emplacement, favoris, couper, copier, coller,
 *   renommer, extraire, corbeille, propriétés ; Ctrl+C / X / V, Suppr, F2 ;
 * - glisser un fichier vers une autre app (Discord, Bureau…) et déposer des
 *   fichiers dans le dossier ouvert.
 */

import { Channel, convertFileSrc } from "@tauri-apps/api/core";
import type { ModuleContext } from "../core/types";
import { esc, fmtBytes, fmtDate, modal } from "../core/ui";
import { playTracks } from "./audiobar";
import { type FileLike, extOf, fmtDuration, folderOf, isFavorite, kindOf, lazyLoader, nameOf, paginate, realPath, toggleFavorite } from "./filelib";

export interface FileItem extends FileLike {
  /** Durée en secondes (vidéos, musique), si connue. */
  duration?: number | null;
}
export type ViewSize = "small" | "medium" | "large" | "list";

export interface GridOptions {
  /** Dossier affiché (active Coller, Nouveau dossier et le dépôt de fichiers). */
  folder?: string;
  /** Ouvrir un dossier dans l'app plutôt que dans l'Explorateur. */
  openDir?: (path: string) => void;
  /** À rappeler après une action (corbeille, renommage, collage…). */
  refresh: () => void;
  /** Titre de groupe de chaque élément (les éléments doivent être triés en conséquence). */
  groupBy?: (f: FileItem) => string;
  /** Mosaïque de photos carrées (`tiles`) ou cartes vidéo 16:9 (`cards`). */
  variant?: "tiles" | "cards";
  /** Texte quand la liste est vide. */
  empty?: string;
}

const IMG = ["png", "jpg", "jpeg", "jfif", "gif", "webp", "bmp", "avif", "ico", "svg"];
const VID = ["mp4", "webm", "mov", "m4v", "ogv", "mkv"];
const ARCH = ["zip", "rar", "7z", "tar", "gz", "tgz", "xz", "bz2"];
const realExt = (f: FileItem) => extOf(nameOf(realPath(f)));
/** Image que la fenêtre sait afficher (pas les HEIC ni les RAW). */
export const isImage = (f: FileItem) => !f.dir && IMG.includes(realExt(f));
export const isVideo = (f: FileItem) => !f.dir && VID.includes(realExt(f));
export const isAudio = (f: FileItem) => !f.dir && kindOf(nameOf(realPath(f))) === "music";
const isArchive = (f: FileItem) => !f.dir && ARCH.includes(extOf(f.name));
const src = (f: FileItem) => esc(convertFileSrc(realPath(f)));

/** Couleur d'étiquette par type de fichier (comme les icônes de Windows). */
function typeColor(e: string): string {
  if (["pdf"].includes(e)) return "#e5484d";
  if (["doc", "docx", "odt", "rtf", "txt", "md"].includes(e)) return "#3e7bfa";
  if (["xls", "xlsx", "csv", "ods"].includes(e)) return "#1f9d55";
  if (["ppt", "pptx", "odp"].includes(e)) return "#e8692c";
  if (ARCH.includes(e)) return "#b07d2b";
  if (["mp3", "wav", "flac", "ogg", "m4a", "opus", "aac", "wma"].includes(e)) return "#9b5de5";
  if (["exe", "msi", "lnk", "bat"].includes(e)) return "#5b6475";
  if (VID.includes(e) || ["avi", "wmv"].includes(e)) return "#d6336c";
  if (["heic", "heif", "raw", "cr2", "nef", "arw", "dng", "tif", "tiff"].includes(e)) return "#0e9f9a";
  return "#6b7385";
}

const FOLDER_SVG = `<svg viewBox="0 0 48 40" aria-hidden="true"><path d="M2 6a4 4 0 0 1 4-4h12l4 5h20a4 4 0 0 1 4 4v23a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="#f2b84b"/><path d="M2 13h44v21a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="#f7cb6b"/></svg>`;
const fileSvg = (e: string) => `<svg viewBox="0 0 40 48" aria-hidden="true"><path d="M4 2h22l10 10v32a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="var(--chip)" stroke="var(--border)"/><path d="M26 2v10h10" fill="none" stroke="var(--border)"/>${e ? `<rect x="2" y="28" width="${Math.min(36, 8 + e.length * 7)}" height="12" rx="3" fill="${typeColor(e)}"/><text x="${4 + 2}" y="37.5" font-size="8.5" font-family="var(--mono)" font-weight="700" fill="#fff">${esc(e.slice(0, 4).toUpperCase())}</text>` : ""}</svg>`;
const FALLBACK = `this.replaceWith(Object.assign(document.createElement('span'),{className:'fg-fallback'}))`;

function thumb(f: FileItem): string {
  if (f.dir) return `<span class="fg-ico">${FOLDER_SVG}</span>`;
  const lnk = f.target ? `<span class="fg-lnk" aria-hidden="true">↗</span>` : "";
  // Les aperçus ne se chargent qu'en approchant de l'écran (voir lazyLoader).
  if (isImage(f)) return `<span class="fg-ico fg-media"><img data-src="${src(f)}" alt="" decoding="async" draggable="false" onerror="${FALLBACK}" />${lnk}</span>`;
  if (isVideo(f))
    return `<span class="fg-ico fg-media"><video data-vsrc="${src(f)}#t=1" muted playsinline preload="none" onerror="${FALLBACK}"></video><span class="fg-play" aria-hidden="true">▶</span>${f.duration ? `<span class="fg-dur">${fmtDuration(f.duration)}</span>` : ""}${lnk}</span>`;
  return `<span class="fg-ico">${fileSvg(realExt(f))}${lnk}</span>`;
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
  if (!media.length) return;
  let i = Math.max(0, media.indexOf(items[start]));
  const wrap = document.createElement("div");
  wrap.className = "viewer";
  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-label", "Visionneuse");
  document.body.appendChild(wrap);
  const draw = () => {
    const f = media[i];
    const fav = isFavorite(f.path);
    const info = [f.modified ? fmtDate(f.modified) : "", f.size != null ? fmtBytes(f.size) : ""].filter(Boolean).join(" · ");
    wrap.innerHTML = `<div class="viewer-top"><span class="ellipsis">${esc(f.name)}</span><span class="sub">${i + 1} / ${media.length}${info ? ` · ${info}` : ""}</span><span class="grow"></span>
        <button class="chip" data-v="fav" aria-pressed="${fav}">${fav ? "★ Favori" : "☆ Favori"}</button>
        <button class="chip" data-v="open">Ouvrir avec…</button><button class="chip" data-v="reveal">Emplacement</button><button class="icon-btn" data-v="close" aria-label="Fermer">×</button></div>
      <div class="viewer-stage">${isVideo(f) ? `<video src="${src(f)}" controls autoplay></video>` : `<img src="${src(f)}" alt="${esc(f.name)}" />`}</div>
      ${media.length > 1 ? `<button class="viewer-nav prev" data-v="prev" aria-label="Précédent">‹</button><button class="viewer-nav next" data-v="next" aria-label="Suivant">›</button>` : ""}`;
    wrap.querySelectorAll<HTMLElement>("[data-v]").forEach((b) => (b.onclick = () => act(b.dataset.v!)));
    // Format que la fenêtre ne sait pas lire (codec, MKV…) : on propose l'app par défaut.
    const m = wrap.querySelector<HTMLVideoElement | HTMLImageElement>(".viewer-stage video, .viewer-stage img");
    if (m)
      m.onerror = () => {
        const stage = wrap.querySelector<HTMLElement>(".viewer-stage")!;
        stage.innerHTML = `<div class="viewer-fail"><p>Ce fichier ne s'affiche pas ici.</p><button class="btn" data-v="open">Ouvrir avec l'app par défaut</button></div>`;
        stage.querySelector<HTMLElement>("[data-v]")!.onclick = () => act("open");
      };
    // Précharge la photo suivante pour un défilement fluide.
    const next = media[(i + 1) % media.length];
    if (next && next !== f && isImage(next)) new Image().src = convertFileSrc(realPath(next));
  };
  const act = (a: string) => {
    const f = media[i];
    if (a === "close") return close();
    if (a === "prev") (i = (i - 1 + media.length) % media.length), draw();
    if (a === "next") (i = (i + 1) % media.length), draw();
    if (a === "fav") (toggleFavorite(f), draw());
    if (a === "open") ctx.invoke("launch_path", { path: realPath(f) }).catch((e) => ctx.toast(String(e), true));
    if (a === "reveal") ctx.invoke("reveal_path", { path: realPath(f) }).catch((e) => ctx.toast(String(e), true));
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
    wrap.querySelectorAll("video").forEach((v) => v.pause());
    wrap.remove();
  };
  wrap.addEventListener("mousedown", (e) => (e.target as HTMLElement).classList.contains("viewer-stage") && close());
  window.addEventListener("keydown", onKey, true);
  draw();
}

/** Lit un fichier audio de la liste dans la barre du lecteur (la suite enchaîne). */
export function playAudio(items: FileItem[], f: FileItem) {
  const list = items.filter(isAudio);
  playTracks(list.map((x) => ({ path: realPath(x), name: x.name })), list.indexOf(f));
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
  m.style.left = `${Math.max(8, Math.min(x, window.innerWidth - r.width - 8))}px`;
  m.style.top = `${Math.max(8, Math.min(y, window.innerHeight - r.height - 8))}px`;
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

export async function dragOut(ctx: ModuleContext, paths: string[]) {
  try {
    const onEvent = new Channel<unknown>();
    await ctx.invoke("plugin:drag|start_drag", { item: paths, image: dragImage(paths.length), onEvent });
  } catch {
    /* démo web ou système sans glisser natif */
  }
}

// ---------- La grille ----------

const CHUNK = 240;

function itemHtml(f: FileItem, i: number, size: ViewSize, variant?: "tiles" | "cards"): string {
  const star = isFavorite(f.path) ? `<span class="fg-star" title="Favori" aria-label="Favori">★</span>` : "";
  const title = esc(f.target ? `${f.path}\n→ ${f.target}` : f.path);
  if (variant === "tiles") return `<div class="fg-item" role="option" data-i="${i}" title="${esc(f.name)}">${thumb(f)}${star}</div>`;
  if (variant === "cards")
    return `<div class="fg-item" role="option" data-i="${i}" title="${title}">${thumb(f)}${star}<span class="fg-name ellipsis">${esc(f.name.replace(/\.[^.]+$/, ""))}</span>
      <span class="fg-meta">${[f.modified ? fmtDate(f.modified) : "", f.size != null ? fmtBytes(f.size) : ""].filter(Boolean).join(" · ")}</span></div>`;
  if (size === "list")
    return `<div class="fg-item" role="option" data-i="${i}" title="${title}">${thumb(f)}<span class="fg-name ellipsis">${star}${esc(f.name)}</span>
      <span class="fg-meta ellipsis">${esc(folderOf(f.path))}</span><span class="fg-meta">${f.size != null ? fmtBytes(f.size) : ""}</span><span class="fg-meta">${f.modified ? fmtDate(f.modified) : ""}</span></div>`;
  return `<div class="fg-item" role="option" data-i="${i}" title="${title}">${thumb(f)}${star}<span class="fg-name">${esc(f.target ? f.name.replace(/\.lnk$/i, "") : f.name)}</span></div>`;
}

type Host = HTMLElement & { _fgCleanup?: () => void };

/**
 * Affiche `items` dans `el`. Renvoie une fonction de nettoyage (observateurs
 * des aperçus et de la pagination) ; elle est aussi appelée au rendu suivant.
 */
export function renderFileGrid(el: HTMLElement, ctx: ModuleContext, items: FileItem[], size: ViewSize, opts: GridOptions): () => void {
  const selected = new Set<number>();
  let anchor = -1;
  el.classList.add("fg-host");
  el.tabIndex = 0;
  (el as Host)._fgCleanup?.();
  const lazy = lazyLoader();
  let stopPages = () => {};

  const sel = () => [...selected].map((i) => items[i]);
  const mark = () =>
    el.querySelectorAll<HTMLElement>(".fg-item").forEach((n) => {
      const on = selected.has(Number(n.dataset.i));
      n.classList.toggle("sel", on);
      n.setAttribute("aria-selected", String(on));
    });

  if (!items.length) {
    el.innerHTML = `<p class="sub fg-empty">${esc(opts.empty ?? (opts.folder ? "Ce dossier est vide." : "Aucun fichier."))}</p>`;
  } else {
    el.innerHTML = `<div class="fg ${opts.variant ? `fg-${opts.variant}` : `fg-${size}`}" role="listbox" aria-multiselectable="true"></div>`;
    const box = el.firstElementChild as HTMLElement;
    let lastGroup: string | null = null;
    // Les longues listes s'affichent par morceaux, au fil du défilement.
    stopPages = paginate(box, items.length, CHUNK, (from, to) => {
      let html = "";
      for (let i = from; i < to; i++) {
        if (opts.groupBy) {
          const g = opts.groupBy(items[i]);
          if (g !== lastGroup) {
            let n = 0;
            for (let k = i; k < items.length && opts.groupBy(items[k]) === g; k++) n++;
            html += `<div class="fg-group" role="presentation"><b>${esc(g)}</b><span class="sub">${n.toLocaleString("fr-FR")}</span></div>`;
            lastGroup = g;
          }
        }
        html += itemHtml(items[i], i, size, opts.variant);
      }
      box.insertAdjacentHTML("beforeend", html);
      lazy.watch(box);
      mark();
    });
  }
  const cleanup = () => (lazy.disconnect(), stopPages());
  (el as Host)._fgCleanup = cleanup;

  const open = (f: FileItem, i: number) => {
    if (f.dir && opts.openDir) return opts.openDir(f.path);
    if (isImage(f) || isVideo(f)) return openViewer(items, i, ctx);
    if (isAudio(f)) return playAudio(items, f);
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
      ctx.toast("Extrait dans " + nameOf(dest));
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
  const fav = (f: FileItem, i: number) => {
    ctx.toast(toggleFavorite(f) ? "Ajouté aux favoris" : "Retiré des favoris");
    const n = el.querySelector<HTMLElement>(`.fg-item[data-i="${i}"]`);
    if (n) n.outerHTML = itemHtml(f, i, size, opts.variant);
    lazy.watch(el);
    mark();
  };

  const itemMenu = (x: number, y: number, i: number) => {
    if (!selected.has(i)) (selected.clear(), selected.add(i), mark());
    const list = sel();
    const f = items[i];
    const one = list.length === 1;
    const parent = folderOf(f.path);
    const media = isImage(f) || isVideo(f) || isAudio(f);
    const entries: MenuEntry[] = [
      [f.dir ? "Ouvrir" : isImage(f) || isVideo(f) ? "Aperçu" : isAudio(f) ? "Écouter" : "Ouvrir", () => open(f, i), "Entrée"],
      ...(media ? [["Ouvrir avec l'app par défaut", () => ctx.invoke("launch_path", { path: realPath(f) }).catch((e) => ctx.toast(String(e), true))] as MenuEntry] : []),
      ...(opts.openDir && parent !== opts.folder ? [["Afficher dans son dossier", () => opts.openDir!(parent)] as MenuEntry] : []),
      ["Ouvrir l'emplacement", () => ctx.invoke("reveal_path", { path: f.path }).catch((e) => ctx.toast(String(e), true))],
      ...(one ? [[isFavorite(f.path) ? "Retirer des favoris" : "Ajouter aux favoris", () => fav(f, i)] as MenuEntry] : []),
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
      ["Ouvrir dans l'Explorateur", () => ctx.invoke("launch_path", { path: opts.folder }).catch((e) => ctx.toast(String(e), true))],
    ]);
  };

  // Souris : sélection (Ctrl, Maj), double-clic, clic droit, glisser vers l'extérieur.
  let down: { x: number; y: number; i: number } | null = null;
  el.onmousedown = (e) => {
    const n = (e.target as HTMLElement).closest<HTMLElement>(".fg-item");
    if (!n) {
      if (e.button === 0) (selected.clear(), mark());
      return;
    }
    const i = Number(n.dataset.i);
    if (e.button === 0) {
      if (e.shiftKey && anchor >= 0) {
        selected.clear();
        for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) selected.add(k);
      } else if (e.ctrlKey || e.metaKey) selected.has(i) ? selected.delete(i) : selected.add(i);
      else if (!selected.has(i)) (selected.clear(), selected.add(i));
      if (!e.shiftKey) anchor = i;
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
  return cleanup;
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
