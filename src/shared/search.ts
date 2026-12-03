/**
 * Recherche globale (Ctrl+K), en deux parties :
 *
 * 1. Le contenu de l'app : pages, apps et leurs onglets, modules, jeux, setups,
 *    actions rapides, thèmes, réglages, tâches, pense-bête, presse-papiers.
 *    L'index est construit à l'ouverture de la recherche (instantané).
 * 2. Les fichiers du PC, façon Everything : le cœur natif garde en mémoire
 *    le nom de chaque fichier (voir src-tauri/src/finder.rs).
 *
 * 3. « claude ta question » (ou « ? ta question ») : réponse courte de Claude
 *    juste sous la barre, et un bouton pour la réponse détaillée dans l'app.
 *
 * Clavier : ↑ ↓ pour choisir, Entrée pour ouvrir, Ctrl+Entrée pour montrer
 * un fichier dans son dossier, Échap pour fermer.
 */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { appShortcut, pretty } from "../core/shortcuts";
import { appModuleIds, getModule, installedApps, installedModules, openModule, ALL_APPS, ALL_MODULES, isAppInstalled, isModuleInstalled } from "../core/registry";
import { icon } from "../core/icons";
import { load, save } from "../core/storage";
import { allThemes, setCurrentTheme } from "../core/themes";
import { updateSettings } from "../core/settings";
import { esc, fmtBytes, toast } from "../core/ui";
import { getMoods, runMood } from "./moods";
import { allMeta, cachedGames, displayName, playGame, setupOf, SOURCE_LABEL } from "./games";
import { getTasks } from "./tasks";
import { requestOpen } from "../modules/sketch/store";
import { checkForUpdates } from "./updater";
import { askShort, claudeError, claudeKey, formatAnswer } from "./claude-ai";
import { askOnClaudeAi } from "../modules/claude-web";

interface Item {
  kind: string;
  label: string;
  hint?: string;
  /** Mots en plus pour trouver l'élément (synonymes, contenu). */
  keys?: string;
  icon: string;
  run: () => void;
  /** Ctrl+Entrée (fichiers : montrer dans le dossier). */
  alt?: () => void;
  /** Ne ferme pas la recherche (question à Claude). */
  keep?: boolean;
}

interface FoundFile { name: string; path: string; dir: boolean; size: number | null; modified: number | null }
interface FinderResult { results: FoundFile[]; total: number; indexed: number; building: boolean; took_ms: number }
interface ClipEntry { id: number; text: string }

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const fail = (e: unknown) => toast(String(e), true);
const openPath = (path: string) => invoke("launch_path", { path }).catch(fail);
const revealPath = (path: string) => invoke("reveal_path", { path }).catch(fail);
const ico = (id: string, fallback = "") => icon(id, 18, fallback ? `<span class="emoji">${esc(fallback)}</span>` : "");

/** Actions rapides : ce qu'on tape le plus souvent dans une barre de recherche. */
function actions(navigate: (r: string) => void): Item[] {
  const a = (label: string, keys: string, iconId: string, run: () => void, hint = ""): Item => ({ kind: "Action", label, keys, hint, icon: ico(iconId), run });
  const goTab = (app: string, tab: string) => () => navigate(isAppInstalled(app) ? `app:${app}:${tab}` : "library");
  return [
    a("Nettoyer le PC", "nettoyage fichiers temporaires corbeille cache place espace", "systeme", goTab("systeme", "cleaner")),
    a("Mettre à jour les pilotes", "drivers pilote carte graphique", "systeme", goTab("systeme", "drivers")),
    a("Programmes au démarrage", "startup démarrage lent plan alimentation performances", "systeme", goTab("systeme", "startup-power")),
    a("Faire une capture d'écran", "screenshot capture zone impr écran", "captures", () => invoke("screenshot_region", {}).catch(fail), "Zone ou écran entier"),
    a("Garder un clip (dernières secondes)", "clip replay enregistrement", "recorder", () => invoke("clip_save").catch(fail), "Le replay doit être actif"),
    a("Ouvrir Ce PC", "explorateur disque c: ordinateur", "pc", () => invoke("open_this_pc").catch(fail)),
    a("Bibliothèque de jeux", "jeux games steam epic xbox riot gog ubisoft playnite", "jeux", () => openModule("games")),
    a("Nouveau setup libre", "mood scénario créer setup travail chill", "bolt", () => openModule("moods")),
    a("Nouveau dessin", "dessin paint dessiner brouillon croquis schéma tableau stylet tablette", "dessin", () => (requestOpen("new"), openModule("sketch"))),
    a("Mes dessins", "dessin paint dessins brouillons croquis tableau noir", "dessin", () => (requestOpen("home"), openModule("sketch"))),
    a("Récupérer les nouveautés (git pull)", "mise à jour update pull code nouveautés", "downloader", () => import("../pages/settings").then((m) => m.pullUpdates())),
    a("Vérifier les mises à jour", "update version nouvelle mise à jour", "downloader", () => checkForUpdates(true)),
    a("Réindexer les fichiers", "everything index recherche fichiers", "search", () => invoke("finder_reindex").then(() => toast("Indexation relancée")).catch(fail)),
  ];
}

/** Réglages accessibles directement depuis la recherche. */
function settings(): Item[] {
  const s = (label: string, keys: string, fn: Parameters<typeof updateSettings>[0]): Item => ({
    kind: "Réglage", label, keys, icon: ico("customize"), run: () => (updateSettings(fn), toast(`${label} : appliqué`)),
  });
  return [
    s("Barre flottante en haut", "navigation menu position", (x) => (x.nav.position = "float")),
    s("Barre à gauche", "navigation menu position sidebar", (x) => (x.nav.position = "left")),
    s("Barre en haut", "navigation menu position", (x) => (x.nav.position = "top")),
    s("Interface plus grande", "taille zoom texte police", (x) => (x.fontScale = Math.min(1.4, +(x.fontScale + 0.1).toFixed(2)))),
    s("Interface plus petite", "taille zoom texte police", (x) => (x.fontScale = Math.max(0.8, +(x.fontScale - 0.1).toFixed(2)))),
    s("Couper les animations", "animation mouvement", (x) => (x.animations = false)),
  ];
}

/** Tout ce qui se trouve dans l'app, à plat, pour une recherche instantanée. */
function appIndex(navigate: (r: string) => void, clips: ClipEntry[]): Item[] {
  const out: Item[] = [
    { kind: "Page", label: "Accueil", keys: "home", icon: ico("home"), run: () => navigate("home") },
    { kind: "Page", label: "Bureau", keys: "desk hud", icon: ico("desk"), run: () => navigate("desk") },
    { kind: "Page", label: "Bibliothèque", hint: "Installer des apps et des modules", keys: "store installer ajouter", icon: ico("library"), run: () => navigate("library") },
    { kind: "Page", label: "Thèmes", keys: "couleurs apparence", icon: ico("themes"), run: () => navigate("themes") },
    { kind: "Page", label: "Personnaliser", hint: "Barre, taille, couleurs, fonds", keys: "apparence look style", icon: ico("customize"), run: () => navigate("customize") },
    { kind: "Page", label: "Paramètres", hint: "Personnaliser › Système : mises à jour, démarrage, raccourcis, comptes", keys: "réglages options settings raccourcis", icon: ico("settings"), run: () => navigate("settings") },
    { kind: "Action", label: "Afficher l'Accueil sur le Bureau Windows", hint: "L'app transparente posée sur le fond d'écran", keys: "bureau windows transparent fond d'écran widgets desktop", icon: ico("desk"), run: () => (save("layer.enabled", true), invoke("desktop_layer_show").then(() => toast("Ton Accueil est sur le Bureau Windows")).catch(fail)) },
  ];
  // Jeux de la bibliothèque (avec leur setup s'ils en ont un).
  const meta = allMeta();
  const linked = new Set<string>();
  for (const g of cachedGames()) {
    const x = meta[g.id] ?? {};
    if (x.hidden) continue;
    const setup = setupOf(g, x);
    if (setup) linked.add(setup.id);
    out.push({ kind: "Jeu", label: `Lancer ${displayName(g, x)}`, hint: `${SOURCE_LABEL[g.source] ?? g.source}${setup ? " · avec son setup" : ""}`, keys: `jeu game jouer play ${g.name} ${g.source}`, icon: ico("jeux"), run: () => playGame(g) });
  }
  for (const m of getMoods().filter((x) => !linked.has(x.id))) {
    out.push({ kind: "Setup", label: `Lancer ${m.name}`, hint: m.steps.length ? `${m.steps.length} étape${m.steps.length > 1 ? "s" : ""}` : "", keys: `setup mood ${m.name}`, icon: ico("bolt"), run: () => runMood(m) });
  }
  out.push(...actions(navigate));
  for (const a of installedApps()) {
    out.push({ kind: "App", label: a.name, hint: a.description, icon: ico(a.id, a.icon), run: () => navigate(`app:${a.id}`) });
    // Chaque onglet de l'app : « Performance › Nettoyeur ».
    for (const id of appModuleIds(a.id)) {
      const m = getModule(id);
      if (m?.full) out.push({ kind: "Onglet", label: `${a.name} › ${m.name}`, hint: m.description, keys: m.name, icon: ico(a.id, a.icon), run: () => navigate(`app:${a.id}:${m.id}`) });
    }
  }
  for (const m of installedModules()) {
    if (m.full && !installedApps().some((a) => appModuleIds(a.id).includes(m.id))) {
      out.push({ kind: "Module", label: m.name, hint: m.description, icon: `<span class="emoji">${esc(m.icon)}</span>`, run: () => openModule(m.id) });
    }
  }
  // Ce qui n'est pas installé : on propose de l'installer.
  for (const a of ALL_APPS.filter((x) => !isAppInstalled(x.id))) {
    out.push({ kind: "À installer", label: a.name, hint: a.description, icon: ico(a.id, a.icon), run: () => navigate("library") });
  }
  for (const m of ALL_MODULES.filter((x) => !isModuleInstalled(x.id) && !x.apps?.length)) {
    out.push({ kind: "À installer", label: m.name, hint: m.description, icon: `<span class="emoji">${esc(m.icon)}</span>`, run: () => navigate("library") });
  }
  for (const t of allThemes()) {
    out.push({ kind: "Thème", label: `Thème ${t.name}`, hint: t.description, keys: `theme ${t.mode === "dark" ? "sombre noir" : "clair blanc"}`, icon: ico("themes"), run: () => setCurrentTheme(t.id) });
  }
  out.push(...settings());
  for (const t of getTasks().filter((x) => !x.done)) {
    out.push({ kind: "Tâche", label: t.text, hint: t.date ?? "", keys: "tâche todo", icon: ico("organisation"), run: () => navigate(isAppInstalled("organisation") ? "app:organisation:tasks" : "library") });
  }
  const note = load<string>("module.notes.text", "");
  for (const line of note.split("\n").map((l) => l.trim()).filter(Boolean)) {
    out.push({ kind: "Pense-bête", label: line, keys: "note post-it", icon: `<span class="emoji">🗒️</span>`, run: () => openModule("notes") });
  }
  for (const c of clips.slice(0, 50)) {
    const text = c.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    out.push({ kind: "Copié", label: text.slice(0, 120), keys: "presse-papiers clipboard", icon: `<span class="emoji">📋</span>`, run: () => invoke("clipboard_copy", { id: c.id }).then(() => toast("Recopié dans le presse-papiers")).catch(fail) });
  }
  return out;
}

function score(item: Item, words: string[]): number {
  const label = norm(item.label);
  const all = `${label} ${norm(item.keys ?? "")} ${norm(item.hint ?? "")}`;
  if (!words.every((w) => all.includes(w))) return -1;
  const first = words[0];
  if (label === first) return 0;
  if (label.startsWith(first)) return 1;
  if (label.split(/[\s›«»'’-]+/).some((p) => p.startsWith(first))) return 2;
  if (label.includes(first)) return 3;
  return 4;
}

/** Préférence : pages, jeux, setups et actions avant les éléments plus « lointains ». */
const KIND_RANK: Record<string, number> = { Page: 0, Jeu: 0, Setup: 0, Action: 1, App: 1, Onglet: 2, Module: 2, Réglage: 3, Thème: 3, Tâche: 4, "Pense-bête": 4, Copié: 5, "À installer": 6 };

function searchApp(index: Item[], q: string): Item[] {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return index.filter((i) => i.kind === "Setup" || i.kind === "Page").slice(0, 8);
  return index
    .map((i) => [score(i, words), i] as const)
    .filter(([s]) => s >= 0)
    .sort((a, b) => a[0] - b[0] || (KIND_RANK[a[1].kind] ?? 9) - (KIND_RANK[b[1].kind] ?? 9))
    .slice(0, 8)
    .map(([, i]) => i);
}

const fileItem = (f: FoundFile): Item => {
  const folder = f.path.slice(0, Math.max(0, f.path.length - f.name.length - 1));
  return {
    kind: f.dir ? "Dossier" : f.size !== null ? fmtBytes(f.size) : "Fichier",
    label: f.name,
    hint: folder,
    icon: ico(f.dir ? "fichiers" : "documents"),
    run: () => openPath(f.path),
    alt: () => revealPath(f.path),
  };
};

let openPalette: () => void = () => {};
/** Ouvre la recherche au centre de l'écran (raccourci, barre, événement natif). */
export const openSearch = () => openPalette();

/**
 * Recherche façon FX Console : une barre flottante au centre de l'écran,
 * fond assombri, résultats juste en dessous. Le champ de la barre de
 * navigation ne fait que l'ouvrir.
 */
export function attachSearch(
  trigger: HTMLInputElement | null,
  navigate: (r: string) => void,
  opts: { standalone?: boolean; onClose?: () => void } = {},
): () => void {
  const wrap = document.createElement("div");
  wrap.className = `palette-backdrop${opts.standalone ? " standalone" : ""}`;
  wrap.hidden = true;
  wrap.innerHTML = `<div class="palette" role="dialog" aria-label="Recherche">
      <label class="palette-input">
        <svg class="ico" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M21 21l-5-5"/></svg>
        <span class="sr-only">Rechercher</span>
        <input type="text" placeholder="Rechercher une app, un jeu, un setup, un fichier…" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="palette-results" />
        <kbd>Échap</kbd>
      </label>
      <div class="claude-answer" hidden></div>
      <div class="palette-results" id="palette-results" role="listbox"></div>
    </div>`;
  document.body.appendChild(wrap);
  const input = wrap.querySelector<HTMLInputElement>("input")!;
  const panel = wrap.querySelector<HTMLElement>(".palette-results")!;

  const answerBox = wrap.querySelector<HTMLElement>(".claude-answer")!;

  // Le champ de la barre de navigation sert seulement à ouvrir la recherche.
  if (trigger) {
    trigger.readOnly = true;
    trigger.addEventListener("focus", () => (trigger.blur(), openPalette()));
    trigger.addEventListener("mousedown", (e) => (e.preventDefault(), openPalette()));
  }
  const showKey = () => {
    const k = trigger?.parentElement?.querySelector("kbd");
    if (k) k.textContent = pretty(appShortcut("search")).replace(/ \+ /g, " ");
  };
  showKey();
  window.addEventListener("shortcuts-changed", showKey);

  let index: Item[] = [];
  let appHits: Item[] = [];
  let files: FinderResult | null = null;
  let sel = 0;
  let seq = 0;
  let fileTimer = 0;

  // ---- Claude dans la recherche ----
  let claudeAbort: AbortController | null = null;
  let asked = "";
  const claudeQuery = () => /^(?:claude\b|\?)\s*(.*)$/i.exec(input.value.trim())?.[1]?.trim() ?? null;

  const drawAnswer = (q: string, html: string, busy: boolean) => {
    answerBox.hidden = false;
    answerBox.innerHTML = `<div class="claude-q"><span class="claude-mark">${ico("claude", "✳️")}</span><span class="ellipsis">${esc(q)}</span>${busy ? `<span class="claude-dots" aria-label="Claude écrit"><i></i><i></i><i></i></span>` : ""}</div>
      <div class="claude-text">${html || `<span class="muted">Claude réfléchit…</span>`}</div>
      <div class="claude-actions">${busy ? `<button class="chip" data-stop>Arrêter</button>` : ""}<span class="grow"></span>
        <button class="btn small" data-detail>Continuer dans Claude ↗</button></div>`;
    answerBox.querySelector<HTMLElement>("[data-stop]")?.addEventListener("click", () => claudeAbort?.abort());
    answerBox.querySelector<HTMLElement>("[data-detail]")!.onclick = () => openDetailed(q);
  };
  // Réponse détaillée : dans Claude (claude.ai, ton compte et ton historique).
  const openDetailed = (q: string) => {
    claudeAbort?.abort();
    askOnClaudeAi(q);
    close();
    navigate("app:claude:claude-web");
  };
  const ask = async (q: string) => {
    if (!claudeKey()) return openDetailed(q);
    claudeAbort?.abort();
    const ctl = (claudeAbort = new AbortController());
    asked = q;
    drawAnswer(q, "", true);
    try {
      const text = await askShort(q, (t) => !ctl.signal.aborted && drawAnswer(q, formatAnswer(t), true), ctl.signal);
      if (!ctl.signal.aborted || text) drawAnswer(q, formatAnswer(text), false);
    } catch (e) {
      if (ctl.signal.aborted) {
        if (asked === q && !answerBox.hidden) drawAnswer(q, answerBox.querySelector(".claude-text")?.innerHTML ?? "", false);
      } else drawAnswer(q, `<span class="error">${esc(claudeError(e))}</span>`, false);
    }
  };
  const claudeRow = (): Item | null => {
    const q = claudeQuery();
    if (q === null) return null;
    if (!q) return { kind: "Claude", label: "Pose ta question à Claude…", hint: "Tape ta question après « claude », puis Entrée", icon: ico("claude", "✳️"), keep: true, run: () => input.focus() };
    if (!claudeKey()) return { kind: "Claude", label: `Demander à Claude : ${q}`, hint: "Ouvre Claude avec ton compte (et ton historique)", icon: ico("claude", "✳️"), run: () => openDetailed(q), alt: () => openDetailed(q) };
    return { kind: "Claude", label: `Demander à Claude : ${q}`, hint: "Entrée : réponse courte ici · Ctrl+Entrée : réponse détaillée dans l'app", icon: ico("claude", "✳️"), keep: true, run: () => ask(q), alt: () => openDetailed(q) };
  };

  const rows = () => [...appHits, ...(files?.results.map(fileItem) ?? [])];

  const rowHtml = (r: Item, i: number) => `<button type="button" role="option" class="search-row ${i === sel ? "sel" : ""}" data-i="${i}" aria-selected="${i === sel}">
      <span class="search-ico">${r.icon}</span>
      <span class="grow"><span class="search-label ellipsis">${esc(r.label)}</span>${r.hint ? `<span class="search-hint ellipsis">${esc(r.hint)}</span>` : ""}</span>
      <span class="search-kind">${esc(r.kind)}</span></button>`;

  const draw = () => {
    const all = rows();
    sel = Math.min(sel, Math.max(0, all.length - 1));
    const q = input.value.trim();
    const fileRows = files?.results.map(fileItem) ?? [];
    const status = files
      ? files.building && !files.indexed
        ? "Indexation des fichiers en cours…"
        : `${files.total.toLocaleString("fr-FR")} fichier(s) · index de ${files.indexed.toLocaleString("fr-FR")} éléments${files.building ? " (mise à jour…)" : ""} · ${files.took_ms} ms`
      : "";
    panel.innerHTML =
      (appHits.length ? `<div class="search-section">${q ? "Dans l'app" : "Suggestions"}</div>${appHits.map((r, i) => rowHtml(r, i)).join("")}` : "") +
      (q && fileRows.length ? `<div class="search-section">Sur le PC</div>${fileRows.map((r, i) => rowHtml(r, appHits.length + i)).join("")}` : "") +
      (!all.length && q ? `<p class="search-empty">Rien trouvé pour « ${esc(q)} ».</p>` : "") +
      `<div class="search-foot"><span>${esc(status || "Apps, jeux, setups, actions, réglages, fichiers du PC… et « claude ta question »")}</span><span><kbd>↑↓</kbd> <kbd>Entrée</kbd> ouvrir · <kbd>Ctrl+Entrée</kbd> dossier · <kbd>ext:pdf</kbd></span></div>`;
    panel.querySelectorAll<HTMLElement>("[data-i]").forEach((b) => {
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = (e) => pick(Number(b.dataset.i), e.ctrlKey);
    });
    panel.querySelector(".search-row.sel")?.scrollIntoView({ block: "nearest" });
  };

  const searchFiles = () => {
    clearTimeout(fileTimer);
    const q = input.value.trim();
    if (q.length < 2) {
      files = null;
      return;
    }
    const my = ++seq;
    fileTimer = window.setTimeout(async () => {
      try {
        const r = await invoke<FinderResult>("finder_search", { query: q, limit: 30 });
        if (my === seq && !wrap.hidden) ((files = r), draw());
      } catch {
        /* démo web ou index indisponible */
      }
    }, 90);
  };

  const update = () => {
    const c = claudeRow();
    appHits = c ? [c, ...searchApp(index, input.value.replace(/^\?\s*/, "")).slice(0, 5)] : searchApp(index, input.value);
    sel = 0;
    draw();
    searchFiles();
  };

  openPalette = async () => {
    if (!wrap.hidden) return input.select();
    wrap.hidden = false;
    document.body.classList.add("palette-open");
    input.value = "";
    files = null;
    claudeAbort?.abort();
    answerBox.hidden = true;
    answerBox.innerHTML = "";
    input.focus();
    index = appIndex(navigate, []);
    update();
    // Le presse-papiers arrive juste après (appel natif) sans bloquer l'ouverture.
    const clips = await invoke<ClipEntry[]>("clipboard_history").catch(() => [] as ClipEntry[]);
    if (!wrap.hidden && clips.length) ((index = appIndex(navigate, clips)), update());
  };
  function close() {
    wrap.hidden = true;
    document.body.classList.remove("palette-open");
    opts.onClose?.();
  }
  const pick = (i: number, alt = false) => {
    const r = rows()[i];
    if (!r) return;
    if (r.keep && !alt) return r.run();
    close();
    (alt && r.alt ? r.alt : r.run)();
  };

  wrap.addEventListener("mousedown", (e) => e.target === wrap && close());
  input.addEventListener("input", update);
  input.addEventListener("keydown", (e) => {
    const n = rows().length;
    if (e.key === "ArrowDown") (sel = Math.min(sel + 1, n - 1)), draw(), e.preventDefault();
    else if (e.key === "ArrowUp") (sel = Math.max(sel - 1, 0)), draw(), e.preventDefault();
    else if (e.key === "Enter") pick(sel, e.ctrlKey || e.metaKey), e.preventDefault();
    else if (e.key === "Escape") {
      e.preventDefault();
      // Échap : arrête d'abord Claude s'il écrit, sinon ferme.
      if (claudeAbort && !claudeAbort.signal.aborted && !answerBox.hidden && answerBox.querySelector("[data-stop]")) claudeAbort.abort();
      else close();
    }
  });
  // Raccourci global (Alt+Espace par défaut) : le cœur natif met l'app devant puis demande la recherche.
  const un = listen("open-search", () => openPalette());
  return () => {
    wrap.remove();
    un.then((f) => f());
  };
}
