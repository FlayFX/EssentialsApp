import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, fmtBytes, fmtDate } from "../../core/ui";

/**
 * Recherche de fichiers façon Everything : tape quelques lettres, les
 * résultats tombent instantanément depuis l'index en mémoire (finder.rs).
 */

interface FoundFile { name: string; path: string; dir: boolean; size: number | null; modified: number | null }
interface FinderResult { results: FoundFile[]; total: number; indexed: number; building: boolean; took_ms: number }
interface FinderStatus { indexed: number; building: boolean; scanned: number; built_at: number; took_ms: number }

const FILTERS: [string, string][] = [
  ["", "Tout"],
  ["dossier:", "Dossiers"],
  ["ext:pdf,doc,docx,odt,txt,md,xls,xlsx,ppt,pptx", "Documents"],
  ["ext:png,jpg,jpeg,gif,webp,bmp,heic,raw", "Images"],
  ["ext:mp4,mkv,mov,avi,webm", "Vidéos"],
  ["ext:mp3,wav,flac,ogg,m4a", "Audio"],
  ["ext:exe,msi,lnk", "Programmes"],
];

const folderOf = (f: FoundFile) => f.path.slice(0, Math.max(0, f.path.length - f.name.length - 1));
const n = (x: number) => x.toLocaleString("fr-FR");

function search(el: HTMLElement, ctx: ModuleContext, full: boolean) {
  const key = full ? "full" : "widget";
  let filter = ctx.storage.get<string>(`filter.${key}`, "");
  let seq = 0;
  let timer = 0;
  el.innerHTML = `<div class="fs ${full ? "full" : ""}">
    <label class="fs-input">
      <svg class="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M21 21l-5-5"/></svg>
      <span class="sr-only">Nom du fichier</span>
      <input type="search" placeholder="Nom de fichier, ext:pdf, dossier\\sous-dossier…" autocomplete="off" spellcheck="false" />
    </label>
    ${full ? `<div class="chips fs-filters">${FILTERS.map(([f, l]) => `<button class="chip ${f === filter ? "active" : ""}" data-f="${esc(f)}">${l}</button>`).join("")}</div>` : ""}
    <div class="fs-status sub"></div>
    <div class="fs-results"></div>
  </div>`;
  const input = el.querySelector<HTMLInputElement>("input")!;
  const status = el.querySelector<HTMLElement>(".fs-status")!;
  const box = el.querySelector<HTMLElement>(".fs-results")!;
  input.value = ctx.storage.get<string>(`q.${key}`, "");

  const open = (p: string) => ctx.invoke("launch_path", { path: p }).catch((e) => ctx.toast(String(e), true));
  const reveal = (p: string) => ctx.invoke("reveal_path", { path: p }).catch((e) => ctx.toast(String(e), true));

  const showStatus = async () => {
    const s = await ctx.invoke<FinderStatus>("finder_status").catch(() => null);
    if (!s) return (status.textContent = "Index indisponible.");
    status.innerHTML = s.building && !s.indexed
      ? `Indexation en cours… ${n(s.scanned)} éléments vus. La première fois peut prendre une minute.`
      : `Index de ${n(s.indexed)} fichiers et dossiers${s.building ? " (mise à jour…)" : ""}.${full ? ` <button class="chip" id="reindex">Réindexer</button>` : ""}`;
    el.querySelector<HTMLElement>("#reindex")?.addEventListener("click", () => ctx.invoke("finder_reindex").then(showStatus));
  };

  const run = () => {
    clearTimeout(timer);
    const q = input.value.trim();
    ctx.storage.set(`q.${key}`, input.value);
    if (!q && !filter) {
      box.innerHTML = full ? `<p class="sub">Tape un nom : les résultats s'affichent à chaque lettre. Astuces : <code>ext:pdf</code>, <code>dossier:</code>, <code>projets\\</code> pour chercher dans un chemin.</p>` : "";
      showStatus();
      return;
    }
    const my = ++seq;
    timer = window.setTimeout(async () => {
      const r = await ctx.invoke<FinderResult>("finder_search", { query: `${filter} ${q}`.trim(), limit: full ? 300 : 6 }).catch(() => null);
      if (my !== seq || !r) return;
      status.textContent = r.building && !r.indexed
        ? "Indexation en cours, les résultats arrivent…"
        : `${n(r.total)} résultat(s) en ${r.took_ms} ms · index de ${n(r.indexed)} éléments`;
      box.innerHTML = full
        ? `<div class="scroll"><table class="table fs-table"><thead><tr><th>Nom</th><th>Dossier</th><th>Taille</th><th>Modifié</th><th></th></tr></thead><tbody>${r.results
            .map((f, i) => `<tr data-i="${i}" title="Double-clic pour ouvrir"><td class="fs-name">${f.dir ? "📁" : "📄"} ${esc(f.name)}</td><td class="sub ellipsis fs-dir">${esc(folderOf(f))}</td>
              <td class="sub">${f.size !== null ? fmtBytes(f.size) : ""}</td><td class="sub">${f.modified ? fmtDate(f.modified) : ""}</td>
              <td><button class="chip" data-reveal="${i}">Dossier</button></td></tr>`)
            .join("")}</tbody></table></div>`
        : r.results.map((f, i) => `<div class="file-row" data-i="${i}" title="${esc(f.path)}"><span>${f.dir ? "📁" : "📄"}</span><span class="grow ellipsis">${esc(f.name)}</span><span class="sub ellipsis fs-dir">${esc(folderOf(f))}</span></div>`).join("") || `<p class="sub">Aucun fichier.</p>`;
      box.querySelectorAll<HTMLElement>("[data-i]").forEach((row) => {
        const f = r.results[Number(row.dataset.i)];
        if (full) row.ondblclick = () => open(f.path);
        else row.onclick = () => open(f.path);
      });
      box.querySelectorAll<HTMLElement>("[data-reveal]").forEach((b) => (b.onclick = () => reveal(r.results[Number(b.dataset.reveal)].path)));
    }, 60);
  };

  input.oninput = run;
  el.querySelectorAll<HTMLElement>("[data-f]").forEach((b) => {
    b.onclick = () => {
      filter = b.dataset.f!;
      ctx.storage.set(`filter.${key}`, filter);
      el.querySelectorAll("[data-f]").forEach((x) => x.classList.toggle("active", x === b));
      run();
    };
  });
  run();
  if (full) input.focus();
  // Pendant la première indexation, on rafraîchit l'état régulièrement.
  const t = setInterval(() => (input.value.trim() || filter ? run() : showStatus()), 4000);
  return () => clearInterval(t);
}

const module: EssentialsModule = {
  id: "file-search",
  name: "Recherche de fichiers",
  description: "Trouve n'importe quel fichier du PC en tapant quelques lettres, instantanément, comme Everything.",
  icon: "🔎",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["fichiers"],
  category: "fichiers",
  default: true,
  permissions: ["fs.search", "apps.launch"],
  full: (el, ctx) => {
    el.innerHTML = `<div class="page-header"><div><h1>Recherche de fichiers</h1><p>Tous les fichiers de tes disques, indexés en mémoire : les résultats arrivent pendant que tu tapes.</p></div></div><section class="panel fs-host"></section>`;
    return search(el.querySelector<HTMLElement>(".fs-host")!, ctx, true);
  },
  widgets: {
    medium: (el, ctx) => search(el, ctx, false),
    large: (el, ctx) => search(el, ctx, false),
  },
};

export default module;
