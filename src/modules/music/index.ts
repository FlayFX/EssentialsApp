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
    let all: Song[] = [];
    let shown: Song[] = [];
    let text = "";
    let seq = 0;
    let stopPages = () => {};
    el.innerHTML = `<header class="page-header"><div><h1>Musique</h1><p class="mu-sub">Chargement…</p></div>
        <div class="header-actions"><button class="btn mu-playall">${icon("play", 14)} Tout écouter</button></div></header>
      <div class="mu-tools"><label class="fm-filter"><span class="sr-only">Chercher un morceau</span>${icon("search", 14)}<input type="search" placeholder="Titre, artiste, album…" /></label><div class="mu-filters"></div></div>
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
      shown = applyFilters(all.map(withMeta), filters, { showAll: showAllFiles() }).filter(
        (s) => !q || [s.name, s.title, s.artist, s.album].some((x) => x?.toLowerCase().includes(q)),
      );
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
      }, () => my === seq && el.isConnected);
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
      off();
      stopPages();
    };
  },
};

export default module;
