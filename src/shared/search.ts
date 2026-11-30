/**
 * Recherche globale (Ctrl+K) : pages, apps, modules, setups, dossiers et
 * fichiers récents. Elle vit dans la barre de navigation et ouvre une liste
 * de résultats qu'on parcourt au clavier (↑ ↓ Entrée Échap).
 */

import { invoke } from "@tauri-apps/api/core";
import { installedApps, installedModules, openModule } from "../core/registry";
import { icon } from "../core/icons";
import { esc, toast } from "../core/ui";
import { getMoods, runMood } from "./moods";

interface Result {
  kind: string;
  label: string;
  hint?: string;
  icon: string;
  run: () => void;
}

interface Folder { id: string; label: string; path: string }
interface FileEntry { name: string; path: string; modified: number }

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

let folders: Folder[] = [];
let recent: FileEntry[] = [];
let filesLoadedAt = 0;

/** Dossiers et fichiers récents, rechargés au plus toutes les 30 s. */
async function loadFiles() {
  if (Date.now() - filesLoadedAt < 30_000) return;
  filesLoadedAt = Date.now();
  try {
    [folders, recent] = await Promise.all([
      invoke<Folder[]>("user_folders"),
      invoke<FileEntry[]>("recent_files", { limit: 60 }),
    ]);
  } catch {
    /* hors de l'app (démo) ou dossier inaccessible : la recherche marche sans */
  }
}

const openPath = (path: string) => invoke("launch_path", { path }).catch((e) => toast(String(e), true));

function allResults(navigate: (r: string) => void): Result[] {
  const out: Result[] = [
    { kind: "Page", label: "Accueil", icon: icon("home", 18), run: () => navigate("home") },
    { kind: "Page", label: "Bureau", icon: icon("desk", 18), run: () => navigate("desk") },
    { kind: "Page", label: "Bibliothèque", hint: "installer des apps et des modules", icon: icon("library", 18), run: () => navigate("library") },
    { kind: "Page", label: "Thèmes", icon: icon("themes", 18), run: () => navigate("themes") },
    { kind: "Page", label: "Personnaliser", hint: "barre, couleurs, taille", icon: icon("customize", 18), run: () => navigate("customize") },
  ];
  for (const m of getMoods()) {
    out.push({ kind: "Setup", label: `Lancer « ${m.name} »`, hint: m.hotkey ?? "", icon: icon("mood-auto", 18), run: () => runMood(m) });
  }
  for (const a of installedApps()) {
    out.push({ kind: "App", label: a.name, hint: a.description, icon: icon(a.id, 18, esc(a.icon)), run: () => navigate(`app:${a.id}`) });
  }
  for (const m of installedModules()) {
    if (!m.full) continue;
    out.push({ kind: "Module", label: m.name, hint: m.description, icon: `<span class="emoji">${esc(m.icon)}</span>`, run: () => openModule(m.id) });
  }
  for (const f of folders) {
    out.push({ kind: "Dossier", label: f.label, hint: f.path, icon: icon("fichiers", 18), run: () => openPath(f.path) });
  }
  for (const f of recent) {
    out.push({ kind: "Fichier", label: f.name, hint: f.path, icon: icon("documents", 18), run: () => openPath(f.path) });
  }
  return out;
}

function search(q: string, navigate: (r: string) => void): Result[] {
  const all = allResults(navigate);
  const n = norm(q.trim());
  if (!n) return all.filter((r) => r.kind === "Setup" || r.kind === "Page").slice(0, 8);
  const score = (r: Result) => {
    const l = norm(r.label);
    if (l.startsWith(n)) return 0;
    if (l.split(/[\s«»'-]+/).some((w) => w.startsWith(n))) return 1;
    if (l.includes(n)) return 2;
    if (r.hint && norm(r.hint).includes(n)) return 3;
    return 9;
  };
  return all
    .map((r) => [score(r), r] as const)
    .filter(([s]) => s < 9)
    .sort((a, b) => a[0] - b[0])
    .slice(0, 12)
    .map(([, r]) => r);
}

/** Branche la recherche sur un champ ; renvoie de quoi la débrancher. */
export function attachSearch(input: HTMLInputElement, navigate: (r: string) => void): () => void {
  const panel = document.createElement("div");
  panel.className = "search-panel";
  panel.hidden = true;
  panel.setAttribute("role", "listbox");
  document.body.appendChild(panel);

  let results: Result[] = [];
  let sel = 0;

  const place = () => {
    const r = input.closest(".nav-search")!.getBoundingClientRect();
    const w = Math.max(r.width, 420);
    panel.style.top = `${r.bottom + 8}px`;
    panel.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
    panel.style.width = `${Math.min(w, window.innerWidth - 16)}px`;
  };

  const draw = () => {
    results = search(input.value, navigate);
    sel = Math.min(sel, Math.max(0, results.length - 1));
    panel.innerHTML = results.length
      ? results
          .map((r, i) => `<button type="button" role="option" class="search-row ${i === sel ? "sel" : ""}" data-i="${i}" aria-selected="${i === sel}">
            <span class="search-ico">${r.icon}</span>
            <span class="grow"><span class="search-label ellipsis">${esc(r.label)}</span>${r.hint ? `<span class="search-hint ellipsis">${esc(r.hint)}</span>` : ""}</span>
            <span class="search-kind">${esc(r.kind)}</span></button>`)
          .join("")
      : `<p class="search-empty">Rien trouvé pour « ${esc(input.value)} ».</p>`;
    panel.querySelectorAll<HTMLElement>("[data-i]").forEach((b) => {
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => pick(Number(b.dataset.i));
    });
    place();
  };

  const open = () => {
    loadFiles().then(() => !panel.hidden && draw());
    panel.hidden = false;
    draw();
  };
  const close = () => (panel.hidden = true);
  const pick = (i: number) => {
    const r = results[i];
    if (!r) return;
    close();
    input.value = "";
    input.blur();
    r.run();
  };

  input.addEventListener("focus", open);
  input.addEventListener("blur", () => setTimeout(close, 120));
  input.addEventListener("input", () => ((sel = 0), draw()));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") (sel = Math.min(sel + 1, results.length - 1)), draw(), e.preventDefault();
    else if (e.key === "ArrowUp") (sel = Math.max(sel - 1, 0)), draw(), e.preventDefault();
    else if (e.key === "Enter") pick(sel), e.preventDefault();
    else if (e.key === "Escape") close(), input.blur();
  });
  const onKey = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      input.focus();
      input.select();
    }
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("resize", () => !panel.hidden && place());

  return () => {
    window.removeEventListener("keydown", onKey);
    panel.remove();
  };
}
