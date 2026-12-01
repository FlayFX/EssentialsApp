import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { type FileItem, renderFileGrid, sizePicker, type ViewSize } from "../../shared/filegrid";
import "./style.css";
import { applyFilters, DEFAULT_FILTERS, EXTS, type Filters, filterBar, type KindFilter, showAllFiles } from "../../shared/filelib";

/**
 * Recherche de fichiers façon Everything : tape quelques lettres, les
 * résultats tombent instantanément depuis l'index en mémoire (finder.rs).
 * Les fichiers techniques sont écartés par défaut (option `clean`).
 */

interface FoundFile { name: string; path: string; dir: boolean; size: number | null; modified: number | null }
interface FinderResult { results: FoundFile[]; total: number; indexed: number; building: boolean; took_ms: number }
interface FinderStatus { indexed: number; building: boolean; scanned: number; built_at: number; took_ms: number }

const folderOf = (p: string) => p.replace(/[\\/][^\\/]*$/, "");
const n = (x: number) => x.toLocaleString("fr-FR");

/** Pastille de type → morceau de requête pour l'index. */
const kindQuery = (k: KindFilter) => (k === "all" ? "" : k === "folder" ? "dossier:" : `ext:${EXTS[k].join(",")}`);
const KINDS: KindFilter[] = ["all", "photo", "video", "music", "document", "archive"];

function search(el: HTMLElement, ctx: ModuleContext, full: boolean) {
  const key = full ? "full" : "widget";
  let filters: Filters = { ...DEFAULT_FILTERS, sort: "name", ...ctx.storage.get<Partial<Filters>>(`filters.${key}`, {}) };
  if (!full) filters = { ...DEFAULT_FILTERS, sort: "name" };
  let size = ctx.storage.get<ViewSize>("size", "list");
  let seq = 0;
  let timer = 0;
  let stopGrid = () => {};
  let last: FinderResult | null = null;
  el.innerHTML = `<div class="fs ${full ? "full" : ""}">
    <div class="fs-top">
      <label class="fs-input">
        <svg class="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M21 21l-5-5"/></svg>
        <span class="sr-only">Nom du fichier</span>
        <input type="search" placeholder="Nom de fichier, ext:pdf, dossier\\sous-dossier…" autocomplete="off" spellcheck="false" />
      </label>
      ${full ? `<span class="fm-sizes"></span>` : ""}
    </div>
    ${full ? `<div class="fs-filters"></div>` : ""}
    <div class="fs-status sub"></div>
    <div class="fs-results"></div>
  </div>`;
  const input = el.querySelector<HTMLInputElement>("input")!;
  const status = el.querySelector<HTMLElement>(".fs-status")!;
  const box = el.querySelector<HTMLElement>(".fs-results")!;
  input.value = ctx.storage.get<string>(`q.${key}`, "");

  const open = (p: string) => ctx.invoke("launch_path", { path: p }).catch((e) => ctx.toast(String(e), true));

  const showStatus = async () => {
    const s = await ctx.invoke<FinderStatus>("finder_status").catch(() => null);
    if (!s) return (status.textContent = "Index indisponible.");
    status.innerHTML = s.building && !s.indexed
      ? `Indexation en cours… ${n(s.scanned)} éléments vus. La première fois peut prendre une minute.`
      : `Index de ${n(s.indexed)} fichiers et dossiers${s.building ? " (mise à jour…)" : ""}.${full ? ` <button class="chip" id="reindex">Réindexer</button>` : ""}`;
    el.querySelector<HTMLElement>("#reindex")?.addEventListener("click", () => ctx.invoke("finder_reindex").then(showStatus));
  };

  /** Affiche les résultats avec les filtres de date, de taille et le tri (sans relancer la recherche). */
  const show = () => {
    if (!last) return;
    const r = last;
    const items: FileItem[] = applyFilters(
      r.results.map((f) => ({ name: f.name, path: f.path, dir: f.dir, size: f.size, modified: f.modified })),
      { ...filters, kind: "all" },
      { showAll: showAllFiles() },
    );
    status.textContent = r.building && !r.indexed
      ? "Indexation en cours, les résultats arrivent…"
      : `${n(r.total)} résultat(s) en ${r.took_ms} ms${items.length < r.results.length ? ` · ${n(items.length)} affiché(s) avec ces filtres` : ""} · index de ${n(r.indexed)} éléments`;
    if (full) {
      stopGrid();
      stopGrid = renderFileGrid(box, ctx, items, size, { refresh: run, empty: "Aucun fichier ne correspond." });
    } else {
      box.innerHTML = items.slice(0, 6).map((f, i) => `<div class="file-row" data-i="${i}" title="${esc(f.path)}"><span>${f.dir ? "📁" : "📄"}</span><span class="grow ellipsis">${esc(f.name)}</span><span class="sub ellipsis fs-dir">${esc(folderOf(f.path))}</span></div>`).join("") || `<p class="sub">Aucun fichier.</p>`;
      box.querySelectorAll<HTMLElement>("[data-i]").forEach((row) => (row.onclick = () => open(items[Number(row.dataset.i)].path)));
    }
  };

  function run() {
    clearTimeout(timer);
    const q = input.value.trim();
    ctx.storage.set(`q.${key}`, input.value);
    if (!q && filters.kind === "all") {
      last = null;
      stopGrid();
      box.innerHTML = full
        ? `<p class="sub">Tape un nom : les résultats s'affichent à chaque lettre. Astuces : <code>ext:pdf</code>, <code>dossier:</code>, <code>projets\\</code> pour chercher dans un chemin. Les fichiers techniques (programmes, AppData, .dll…) sont masqués, sauf si tu coches « Afficher tous les fichiers ».</p>`
        : "";
      showStatus();
      return;
    }
    const my = ++seq;
    timer = window.setTimeout(async () => {
      const query = `${kindQuery(filters.kind)} ${q}`.trim();
      const r = await ctx.invoke<FinderResult>("finder_search", { query, limit: full ? 600 : 12, clean: !showAllFiles() }).catch(() => null);
      if (my !== seq || !r) return;
      last = r;
      show();
    }, 60);
  }

  const drawBar = () => {
    if (!full) return;
    const bar = el.querySelector<HTMLElement>(".fs-filters")!;
    const showAll = showAllFiles();
    const change = (f: Filters) => {
      const rerun = f.kind !== filters.kind || showAllFiles() !== showAll;
      filters = f;
      ctx.storage.set(`filters.${key}`, filters);
      drawBar();
      rerun ? run() : show();
    };
    filterBar(bar, filters, { kinds: KINDS, showAllToggle: true }, change);
    // Pastille « Dossiers » en plus des types communs.
    bar.querySelector(".flb-kinds")?.insertAdjacentHTML("beforeend", `<button class="chip ${filters.kind === "folder" ? "active" : ""}" data-folder-chip aria-pressed="${filters.kind === "folder"}">Dossiers</button>`);
    bar.querySelector<HTMLElement>("[data-folder-chip]")!.onclick = () => change({ ...filters, kind: "folder" });
    const sizes = el.querySelector<HTMLElement>(".fm-sizes")!;
    sizes.innerHTML = sizePicker(size);
    sizes.querySelectorAll<HTMLElement>("[data-size]").forEach((b) => {
      b.onclick = () => {
        size = b.dataset.size as ViewSize;
        ctx.storage.set("size", size);
        drawBar();
        show();
      };
    });
  };

  input.oninput = run;
  drawBar();
  run();
  if (full) input.focus();
  // Pendant la première indexation, on rafraîchit l'état régulièrement.
  const t = setInterval(() => {
    if (last && !last.building) return;
    input.value.trim() || filters.kind !== "all" ? run() : showStatus();
  }, 4000);
  return () => {
    clearInterval(t);
    stopGrid();
    seq++;
  };
}

const module: EssentialsModule = {
  id: "file-search",
  name: "Recherche de fichiers",
  description: "Trouve n'importe quel fichier du PC en tapant quelques lettres, instantanément, comme Everything.",
  icon: "🔎",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["fichiers"],
  category: "fichiers",
  default: true,
  permissions: ["fs.search", "fs.manage", "apps.launch"],
  full: (el, ctx) => {
    el.innerHTML = `<div class="page-header"><div><h1>Recherche de fichiers</h1><p>Tous les fichiers de tes disques, indexés en mémoire : les résultats arrivent pendant que tu tapes. Clic droit pour copier, ouvrir l'emplacement, ajouter aux favoris…</p></div></div><section class="panel fs-host"></section>`;
    return search(el.querySelector<HTMLElement>(".fs-host")!, ctx, true);
  },
  widgets: {
    medium: (el, ctx) => search(el, ctx, false),
    large: (el, ctx) => search(el, ctx, false),
  },
};

export default module;
