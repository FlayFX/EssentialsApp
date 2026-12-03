import type { EssentialsModule } from "../../core/types";
import { esc, fmtDate } from "../../core/ui";
import { icon } from "../../core/icons";
import { currentTrack, isPlaying, onPlayerChange, playTracks, togglePlay, updateTrack } from "../../shared/audiobar";
import { dragOut, showMenu } from "../../shared/filegrid";
import {
  applyFilters, cachedMeta, DEFAULT_FILTERS, type FileLike, type Filters, filterBar, fmtDuration, folderOf, isFavorite, loadMeta, paginate, plural,
  showAllFiles, toggleFavorite,
} from "../../shared/filelib";
import "./style.css";

/**
 * Musique : tous tes morceaux (titre et artiste lus dans les étiquettes),
 * lecture dans la barre du lecteur intégré.
 */

interface Song extends FileLike { title?: string | null; artist?: string | null; album?: string | null; duration?: number | null }
interface Raw { name: string; path: string; size: number; modified: number }

const stem = (n: string) => n.replace(/\.[^.]+$/, "");

/** Réglages du nettoyage de la liste (gardés d'une fois sur l'autre). */
interface Clean {
  /** Masquer les enregistrements, prises et exports datés. */
  recordings: boolean;
  /** Ne garder que la prise la plus récente d'une même série. */
  lastTake: boolean;
  /** Masquer les sons des jeux et des programmes. */
  games: boolean;
  /** Durée minimale en secondes (0 = tout). */
  minSec: number;
  /** Dossiers masqués (chemins). */
  folders: string[];
  /** Mots masqués dans les noms. */
  words: string[];
}
const CLEAN_DEFAULT: Clean = { recordings: true, lastTake: true, games: true, minSec: 5, folders: [], words: [] };

/** Date ou heure dans un nom : 2026-07-20, 20.07.2026, 21-45-46, 21h45, 20260720_214546… */
const STAMP = /(\d{4}[-_. ]\d{2}[-_. ]\d{2})|(\d{2}[-_. ]\d{2}[-_. ]\d{4})|(\d{1,2}[h:]\d{2})|(\d{2}-\d{2}-\d{2})|(\d{8}[-_ ]?\d{4,6})/;
/** Mots typiques des enregistrements et exports de logiciels de son. */
const REC_WORDS = /(?:^|[^a-z0-9])(tracking|take|prise|rec|recording|enregistrement|audio[ _-]?track|bounce|mixdown|untitled|sans[ _-]?titre|new recording|nouvel? enregistrement|voice ?memo|mémo vocal|freeze|render)(?=$|[^a-z])|^(rec|take|audio|track)[ _-]?\d+$/i;
/** Dossiers de jeux, de programmes et de sons d'interface. */
const GAME_DIRS = /[\\/](steamapps|steamlibrary|steam|riot games|epic games|xboxgames|windowsapps|ubisoft|ubisoft game launcher|gog games|ea games|origin games|battle\.net|program files( \(x86\))?|programdata|appdata|games?|jeux|sfx|fx|sounds?|sons|audio[ _-]?fx|soundfx|ui[ _-]?sounds?|voices?|media[ _-]?files)[\\/]/i;
const GAME_EXT = /\.(wem|bnk|bank|fsb|xwm|wav)$/i;

/** Nom sans la date / l'heure ni le numéro de prise, pour regrouper les prises d'une même série. */
const seriesKey = (name: string) =>
  stem(name).toLowerCase().replace(new RegExp(STAMP.source, "g"), "").replace(/[ _-]*(take|prise|rec)?[ _-]*\d+$/i, "").replace(/[\s_.-]+/g, " ").trim();

type Why = "rec" | "take" | "game" | "short" | "folder" | "word";
function hiddenWhy(s: Song, c: Clean, latest: Map<string, number>): Why | null {
  const name = stem(s.name);
  const path = s.path;
  if (c.folders.some((f) => path.toLowerCase().startsWith(f.toLowerCase()))) return "folder";
  if (c.words.some((w) => w && name.toLowerCase().includes(w.toLowerCase()))) return "word";
  const isRec = STAMP.test(name) || REC_WORDS.test(name);
  if (c.recordings && isRec) return "rec";
  if (c.lastTake && isRec && latest.get(seriesKey(s.name)) !== (s.modified ?? 0)) return "take";
  if (c.games && (GAME_DIRS.test(path) || (GAME_EXT.test(path) && /[\\/](data|assets|content|resources)[\\/]/i.test(path)))) return "game";
  if (c.minSec > 0 && s.duration != null && s.duration < c.minSec) return "short";
  return null;
}
const WHY_LABEL: Record<Why, [string, string]> = {
  rec: ["enregistrement", "enregistrements"], take: ["ancienne prise", "anciennes prises"], game: ["son de jeu", "sons de jeux"],
  short: ["son trop court", "sons trop courts"], folder: ["dans un dossier masqué", "dans des dossiers masqués"], word: ["avec un mot masqué", "avec un mot masqué"],
};
const withMeta = (s: Song): Song => {
  const m = cachedMeta(s.path);
  return m ? { ...s, title: m.title, artist: m.artist, album: m.album, duration: m.duration } : s;
};

const module: EssentialsModule = {
  id: "music",
  name: "Musique",
  description: "Tous tes morceaux avec titre, artiste et durée, et un lecteur intégré pour les écouter sans quitter l'app.",
  icon: "🎵",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["fichiers"],
  category: "médias",
  default: true,
  permissions: ["fs.recent", "fs.manage", "fs.search", "apps.launch"],

  full: (el, ctx) => {
    let filters: Filters = { ...DEFAULT_FILTERS, ...ctx.storage.get<Partial<Filters>>("filters", {}), kind: "music" };
    let clean: Clean = { ...CLEAN_DEFAULT, ...ctx.storage.get<Partial<Clean>>("clean", {}) };
    const saveClean = () => ctx.storage.set("clean", clean);
    let hiddenCount: Partial<Record<Why, number>> = {};
    let redrawTimer = 0;
    let all: Song[] = [];
    let shown: Song[] = [];
    let text = "";
    let seq = 0;
    let stopPages = () => {};
    el.innerHTML = `<header class="page-header"><div><h1>Musique</h1><p class="mu-sub">Chargement…</p></div>
        <div class="header-actions"><button class="btn mu-playall">${icon("play", 14)} Tout écouter</button></div></header>
      <div class="mu-tools"><label class="fm-filter"><span class="sr-only">Chercher un morceau</span>${icon("search", 14)}<input type="search" placeholder="Titre, artiste, album…" /></label><div class="mu-filters"></div></div>
      <section class="mu-clean" aria-label="Nettoyer la liste"></section>
      <section class="panel mu-panel"><div class="mu-head" aria-hidden="true"><span></span><span>Titre</span><span>Artiste</span><span>Album</span><span>Durée</span><span>Ajouté</span></div><div class="mu-list" role="list"></div></section>`;
    const list = el.querySelector<HTMLElement>(".mu-list")!;

    const rowHtml = (s: Song, i: number) => `<div class="mu-row" role="listitem" data-i="${i}" title="${esc(s.path)}">
        <button class="mu-btn" data-play="${i}" aria-label="Écouter">${icon("play", 14)}</button>
        <span class="mu-title ellipsis">${isFavorite(s.path) ? `<span class="fg-star" style="position:static">★</span> ` : ""}${esc(s.title || stem(s.name))}</span>
        <span class="mu-artist ellipsis sub">${esc(s.artist || "")}</span>
        <span class="mu-album ellipsis sub">${esc(s.album || folderOf(s.path).split(/[\\/]/).pop() || "")}</span>
        <span class="mu-dur sub">${fmtDuration(s.duration)}</span>
        <span class="mu-date sub">${s.modified ? fmtDate(s.modified) : ""}</span></div>`;

    const highlight = () => {
      const t = currentTrack();
      list.querySelectorAll<HTMLElement>(".mu-row").forEach((r) => {
        const s = shown[Number(r.dataset.i)];
        const on = !!t && !!s && t.path === s.path;
        r.classList.toggle("on", on);
        r.querySelector(".mu-btn")!.innerHTML = icon(on && isPlaying() ? "pause" : "play", 14);
      });
    };
    const play = (i: number) => {
      const t = currentTrack();
      if (t && t.path === shown[i]?.path) return togglePlay();
      playTracks(shown.map((s) => ({ path: s.path, name: s.name, title: s.title, artist: s.artist })), i);
    };

    const draw = () => {
      const my = ++seq;
      const q = text.toLowerCase();
      const base = applyFilters(all.map(withMeta), filters, { showAll: showAllFiles() });
      // Prise la plus récente de chaque série (« Chanson 21-45-46 », « Chanson 21-44-04 »…).
      const latest = new Map<string, number>();
      for (const s of base) {
        const k = seriesKey(s.name);
        latest.set(k, Math.max(latest.get(k) ?? 0, s.modified ?? 0));
      }
      hiddenCount = {};
      shown = base.filter((s) => {
        const why = hiddenWhy(s, clean, latest);
        if (why) hiddenCount[why] = (hiddenCount[why] ?? 0) + 1;
        return !why;
      }).filter((s) => !q || [s.name, s.title, s.artist, s.album].some((x) => x?.toLowerCase().includes(q)));
      drawClean();
      if (filters.sort === "name") shown.sort((a, b) => (a.title || stem(a.name)).localeCompare(b.title || stem(b.name), "fr", { numeric: true, sensitivity: "base" }));
      stopPages();
      list.innerHTML = shown.length ? "" : `<p class="sub fg-empty">${all.length ? "Aucun morceau ne correspond." : "Aucune musique trouvée dans tes dossiers (Musique, Téléchargements, Bureau, Documents, OneDrive)."}</p>`;
      if (shown.length) stopPages = paginate(list, shown.length, 200, (a, b) => {
        list.insertAdjacentHTML("beforeend", shown.slice(a, b).map((s, k) => rowHtml(s, a + k)).join(""));
        highlight();
      });
      el.querySelector<HTMLElement>(".mu-sub")!.textContent = `${plural(shown.length, "morceau", "morceaux")} · clic pour écouter`;
      const showAll = showAllFiles();
      filterBar(el.querySelector<HTMLElement>(".mu-filters")!, filters, { kinds: false, showAllToggle: true }, (f) => {
        filters = { ...f, kind: "music" };
        ctx.storage.set("filters", { date: filters.date, size: filters.size, sort: filters.sort });
        showAllFiles() !== showAll ? load() : draw();
      });
      // Étiquettes lues par lots, puis lignes mises à jour.
      const index = new Map(shown.map((s, i) => [s.path, i]));
      loadMeta(ctx.invoke, shown.slice(0, 4000).filter((s) => !cachedMeta(s.path)).map((s) => s.path), (metas) => {
        for (const m of metas) {
          const i = index.get(m.path);
          if (i === undefined) continue;
          Object.assign(shown[i], { title: m.title, artist: m.artist, album: m.album, duration: m.duration });
          updateTrack(m.path, { title: m.title, artist: m.artist });
          const row = list.querySelector<HTMLElement>(`.mu-row[data-i="${i}"]`);
          if (row) row.outerHTML = rowHtml(shown[i], i);
        }
        highlight();
        if (clean.minSec > 0 && metas.some((m) => m.duration != null && m.duration < clean.minSec)) {
          clearTimeout(redrawTimer);
          redrawTimer = window.setTimeout(() => el.isConnected && draw(), 700);
        }
      }, () => my === seq && el.isConnected);
    };

    /** Panneau « Nettoyer la liste » : interrupteurs, durée minimale, dossiers et mots masqués. */
    const drawClean = () => {
      const box = el.querySelector<HTMLElement>(".mu-clean")!;
      const total = Object.values(hiddenCount).reduce((a, b) => a + (b ?? 0), 0);
      const parts = (Object.entries(hiddenCount) as [Why, number][]).filter(([, n]) => n).map(([w, n]) => `${n} ${n > 1 ? WHY_LABEL[w][1] : WHY_LABEL[w][0]}`);
      const chip = (key: "recordings" | "lastTake" | "games", label: string, hint: string) =>
        `<button class="mu-chip ${clean[key] ? "on" : ""}" data-clean="${key}" aria-pressed="${clean[key]}" title="${esc(hint)}"><span class="mu-dot" aria-hidden="true"></span>${label}</button>`;
      box.innerHTML = `<div class="mu-clean-row">
          <span class="mu-clean-title">${icon("filter", 15, "")} Nettoyer la liste</span>
          ${chip("recordings", "Masquer les enregistrements", "Noms avec une date ou une heure, TRACKING, Take, Recording, Bounce, Untitled…")}
          ${clean.recordings ? "" : chip("lastTake", "Seulement la dernière prise", "Pour une même série d'enregistrements, garde la plus récente")}
          ${chip("games", "Masquer les sons de jeux", "Fichiers dans les dossiers de Steam, Riot, Epic, Xbox, des programmes, sfx, sounds…")}
          <label class="mu-min">Durée mini
            <select class="input small" data-min aria-label="Durée minimale d'un morceau">${[[0, "Toutes"], [5, "5 s"], [15, "15 s"], [30, "30 s"], [60, "1 min"], [120, "2 min"]]
              .map(([v, l]) => `<option value="${v}" ${clean.minSec === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          <button class="mu-chip ghost" data-more aria-expanded="false">Dossiers et mots masqués${clean.folders.length + clean.words.length ? ` · ${clean.folders.length + clean.words.length}` : ""}</button>
        </div>
        <div class="mu-clean-more" hidden>
          <div class="mu-tags">${clean.folders.map((f, i) => `<span class="mu-tag" title="${esc(f)}">${icon("fichiers", 13, "")}<span class="ellipsis">${esc(f.split(/[\\/]/).filter(Boolean).slice(-2).join("\\"))}</span><button data-unfolder="${i}" aria-label="Ne plus masquer ce dossier">×</button></span>`).join("")}
            ${clean.words.map((w, i) => `<span class="mu-tag">« ${esc(w)} »<button data-unword="${i}" aria-label="Ne plus masquer ce mot">×</button></span>`).join("")}
            ${clean.folders.length + clean.words.length ? "" : `<span class="sub">Aucun. Clic droit sur un son › « Masquer ce dossier », ou ajoute un mot ci-dessous.</span>`}</div>
          <form class="mu-word"><label class="sr-only" for="mu-word">Mot à masquer</label><input id="mu-word" class="input small" placeholder="Masquer les noms qui contiennent… (ex. Paragraphe)" maxlength="40" /><button class="btn small">Ajouter</button></form>
        </div>
        <p class="mu-hidden sub">${total ? `${total} masqué${total > 1 ? "s" : ""} : ${esc(parts.join(", "))}. <button class="linklike" data-showall>Tout afficher</button>` : "Rien n'est masqué."}</p>`;
      const more = box.querySelector<HTMLElement>(".mu-clean-more")!;
      const moreBtn = box.querySelector<HTMLElement>("[data-more]")!;
      if (box.dataset.open === "1") (more.hidden = false), moreBtn.setAttribute("aria-expanded", "true");
      moreBtn.onclick = () => {
        more.hidden = !more.hidden;
        box.dataset.open = more.hidden ? "0" : "1";
        moreBtn.setAttribute("aria-expanded", String(!more.hidden));
      };
      box.querySelectorAll<HTMLElement>("[data-clean]").forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.clean as "recordings" | "lastTake" | "games";
          clean = { ...clean, [k]: !clean[k] };
          saveClean();
          draw();
        };
      });
      box.querySelector<HTMLSelectElement>("[data-min]")!.onchange = (e) => {
        clean = { ...clean, minSec: Number((e.target as HTMLSelectElement).value) };
        saveClean();
        draw();
      };
      box.querySelectorAll<HTMLElement>("[data-unfolder]").forEach((b) => (b.onclick = () => ((clean = { ...clean, folders: clean.folders.filter((_, i) => i !== Number(b.dataset.unfolder)) }), saveClean(), draw())));
      box.querySelectorAll<HTMLElement>("[data-unword]").forEach((b) => (b.onclick = () => ((clean = { ...clean, words: clean.words.filter((_, i) => i !== Number(b.dataset.unword)) }), saveClean(), draw())));
      box.querySelector<HTMLFormElement>(".mu-word")!.onsubmit = (e) => {
        e.preventDefault();
        const w = box.querySelector<HTMLInputElement>("#mu-word")!.value.trim();
        if (w && !clean.words.includes(w)) ((clean = { ...clean, words: [...clean.words, w] }), saveClean(), draw());
      };
      box.querySelector<HTMLElement>("[data-showall]")?.addEventListener("click", () => {
        clean = { ...clean, recordings: false, lastTake: false, games: false, minSec: 0, folders: [], words: [] };
        saveClean();
        draw();
      });
    };

    const load = async () => {
      const my = ++seq;
      try {
        const raw = await ctx.invoke<Raw[]>("media_library", { kind: "music", all: showAllFiles(), limit: 20000 });
        if (my !== seq) return;
        all = raw.map((r) => ({ name: r.name, path: r.path, size: r.size, modified: r.modified }));
        draw();
      } catch (e) {
        if (my === seq) list.innerHTML = `<p class="error">${esc(String(e))}</p>`;
      }
    };

    list.onclick = (e) => {
      const r = (e.target as HTMLElement).closest<HTMLElement>(".mu-row");
      if (r) play(Number(r.dataset.i));
    };
    list.oncontextmenu = (e) => {
      const r = (e.target as HTMLElement).closest<HTMLElement>(".mu-row");
      if (!r) return;
      e.preventDefault();
      const i = Number(r.dataset.i);
      const s = shown[i];
      showMenu(e.clientX, e.clientY, [
        ["Écouter", () => play(i), "Entrée"],
        ["Ouvrir avec l'app par défaut", () => ctx.invoke("launch_path", { path: s.path }).catch((x) => ctx.toast(String(x), true))],
        ["Ouvrir l'emplacement", () => ctx.invoke("reveal_path", { path: s.path }).catch((x) => ctx.toast(String(x), true))],
        ["Masquer ce dossier", () => {
          const dir = folderOf(s.path);
          if (!clean.folders.includes(dir)) clean = { ...clean, folders: [...clean.folders, dir] };
          saveClean();
          ctx.toast("Dossier masqué de la liste");
          draw();
        }],
        ["Masquer les noms comme celui-ci", () => {
          const w = seriesKey(s.name).split(" ").filter((x) => x.length > 2).slice(0, 2).join(" ") || stem(s.name);
          if (!clean.words.includes(w)) clean = { ...clean, words: [...clean.words, w] };
          saveClean();
          ctx.toast(`Les noms contenant « ${w} » sont masqués`);
          draw();
        }],
        [isFavorite(s.path) ? "Retirer des favoris" : "Ajouter aux favoris", () => (ctx.toast(toggleFavorite(s) ? "Ajouté aux favoris" : "Retiré des favoris"), (r.outerHTML = rowHtml(s, i)), highlight())],
        "-",
        ["Copier", () => ctx.invoke("clipboard_set_files", { paths: [s.path], cut: false }).then(() => ctx.toast("Copié")).catch((x) => ctx.toast(String(x), true)), "Ctrl+C"],
        ["Copier le chemin", () => navigator.clipboard.writeText(s.path).then(() => ctx.toast("Chemin copié"))],
        "-",
        ["Supprimer", () => ctx.invoke("files_trash", { paths: [s.path] }).then(() => (ctx.toast("Mis à la corbeille"), load())).catch((x) => ctx.toast(String(x), true)), "Suppr"],
      ]);
    };
    // Glisser un morceau vers une autre app.
    let down: { x: number; y: number; i: number } | null = null;
    list.onmousedown = (e) => {
      const r = (e.target as HTMLElement).closest<HTMLElement>(".mu-row");
      down = r && e.button === 0 ? { x: e.clientX, y: e.clientY, i: Number(r.dataset.i) } : null;
    };
    list.onmousemove = (e) => {
      if (!down || !(e.buttons & 1)) return (down = null);
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) {
        dragOut(ctx, [shown[down.i].path]);
        down = null;
      }
    };
    const input = el.querySelector<HTMLInputElement>(".mu-tools input")!;
    input.oninput = () => ((text = input.value.trim()), draw());
    el.querySelector<HTMLElement>(".mu-playall")!.onclick = () => shown.length && play(0);
    const off = onPlayerChange(highlight);
    load();
    return () => {
      seq++;
      clearTimeout(redrawTimer);
      off();
      stopPages();
    };
  },
};

export default module;
