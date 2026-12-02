/**
 * Bibliothèque de jeux, façon Playnite : filtres à gauche, jaquettes au
 * centre, fiche du jeu à droite. Les setups y sont intégrés : un jeu peut
 * avoir son setup (Discord sur le 2e écran, la musique, le volume…), lancé
 * avec « Jouer ». Les jeux avec setup ont un contour, au choix.
 */

import { open } from "@tauri-apps/plugin-dialog";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, modal } from "../../core/ui";
import { icon } from "../../core/icons";
import { showMenu } from "../../shared/filegrid";
import { STEP_INFO, stepTitle } from "../../shared/moods";
import { editor } from "../moods/index";
import {
  addManualGame, allMeta, CAROUSEL_SOURCES, cachedGames, chooseCarouselGames, createSetupFor, displayName, fillImage, fmtPlaytime, fmtWhen,
  generatedCover, getPrefs, hasCache, hueOf, knownArt, lookupArt, onGamesChanged, OUTLINES, outlineFor, outlinePreview, playGame,
  refreshGames, removeManualGame, reorderCarousel, setMeta, setPrefs, setupOf, SOURCE_LABEL, SOURCES, toggleCarousel, unlinkSetup,
  type Game, type GameMeta, type OutlineId,
} from "../../shared/games";

type Filter = "all" | "fav" | "setup" | "recent" | "carousel" | "hidden" | `src:${string}`;

const COLLECTIONS: [Filter, string, string][] = [
  ["all", "Tous les jeux", "grid"],
  ["fav", "Favoris", "star"],
  ["setup", "Avec setup", "bolt"],
  ["recent", "Récents", "recent"],
  ["carousel", "Carrousel de l'Accueil", "carousel"],
];

const SORTS: [ReturnType<typeof getPrefs>["sort"], string][] = [
  ["name", "Nom"], ["played", "Dernière partie"], ["added", "Ajouté récemment"], ["time", "Temps de jeu"],
];

const CHUNK = 96;

const isFsPath = (p: string) => /^([a-z]:[\\/]|\\\\|\/|%[a-z]+%)/i.test(p);
const lastPlayed = (g: Game, m: GameMeta) => m.lastPlayed ?? (g.last_used ? g.last_used * 1000 : 0);

function full(el: HTMLElement, ctx: ModuleContext) {
  let games = cachedGames();
  let meta = allMeta();
  let loading = !hasCache();
  let q = "";
  let selected: string | null = ctx.storage.get<string | null>("selected", null);
  let stopEditor: (() => void) | void;
  let io: IntersectionObserver | null = null;
  let shown: Game[] = [];
  let shownSig = "";
  let rendered = 0;
  let disposed = false;

  const prefs = () => getPrefs();
  const m = (g: Game) => meta[g.id] ?? {};
  const byId = (id: string | null) => (id ? games.find((g) => g.id === id) : undefined);

  // ---------- Filtres ----------

  const inFilter = (g: Game, f: Filter): boolean => {
    const x = m(g);
    if (f === "hidden") return !!x.hidden;
    if (x.hidden) return false;
    switch (f) {
      case "fav": return !!x.favorite;
      case "setup": return !!setupOf(g, x);
      case "recent": return lastPlayed(g, x) > 0;
      case "carousel": return !!x.inCarousel;
      case "all": return true;
      default: return g.source === f.slice(4);
    }
  };

  const list = (): Game[] => {
    const p = prefs();
    const f = p.filter as Filter;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = games.filter((g) => inFilter(g, f) && (!words.length || words.every((w) => displayName(g, m(g)).toLowerCase().includes(w))));
    const name = (g: Game) => displayName(g, m(g));
    if (f === "carousel") return out.sort((a, b) => (m(a).carouselOrder ?? 999) - (m(b).carouselOrder ?? 999));
    if (f === "recent") return out.sort((a, b) => lastPlayed(b, m(b)) - lastPlayed(a, m(a)));
    switch (p.sort) {
      case "played": return out.sort((a, b) => lastPlayed(b, m(b)) - lastPlayed(a, m(a)) || name(a).localeCompare(name(b), "fr"));
      case "added": return out.sort((a, b) => (m(b).addedAt ?? 0) - (m(a).addedAt ?? 0) || name(a).localeCompare(name(b), "fr"));
      case "time": return out.sort((a, b) => (m(b).playMinutes ?? 0) - (m(a).playMinutes ?? 0) || name(a).localeCompare(name(b), "fr"));
      default: return out.sort((a, b) => name(a).localeCompare(name(b), "fr", { sensitivity: "base" }));
    }
  };

  const filterTitle = (f: Filter) =>
    COLLECTIONS.find(([id]) => id === f)?.[1] ?? (f === "hidden" ? "Jeux masqués" : SOURCE_LABEL[f.slice(4)] ?? f.slice(4));

  // ---------- Squelette de la page ----------

  const shell = () => {
    el.classList.add("gl-host");
    const p = prefs();
    el.innerHTML = `<div class="gl">
      <aside class="gl-rail" aria-label="Filtres de la bibliothèque"></aside>
      <section class="gl-main" aria-label="Jeux">
        <div class="gl-bar">
          <label class="gl-search">${icon("search", 16)}<span class="sr-only">Rechercher un jeu</span>
            <input type="search" id="gl-q" placeholder="Rechercher un jeu…" autocomplete="off" value="${esc(q)}" /></label>
          <label class="gl-sort"><span class="sr-only">Trier par</span>
            <select class="input small" id="gl-sort">${SORTS.map(([v, l]) => `<option value="${v}" ${p.sort === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          <div class="gl-seg" role="group" aria-label="Affichage">
            <button class="gl-seg-btn ${p.view === "grid" ? "on" : ""}" data-view="grid" aria-pressed="${p.view === "grid"}" title="Jaquettes" aria-label="Jaquettes">${icon("grid", 17)}</button>
            <button class="gl-seg-btn ${p.view === "list" ? "on" : ""}" data-view="list" aria-pressed="${p.view === "list"}" title="Liste détaillée" aria-label="Liste détaillée">${icon("list", 17)}</button>
          </div>
          <label class="gl-size" ${p.view === "list" ? "hidden" : ""}><span class="sr-only">Taille des jaquettes</span>
            <span class="gl-size-ico small" aria-hidden="true"></span>
            <input type="range" id="gl-size" min="120" max="260" step="4" value="${p.size}" />
            <span class="gl-size-ico" aria-hidden="true"></span></label>
          <span class="grow"></span>
          <button class="gl-icon-btn" id="gl-refresh" title="Chercher à nouveau les jeux installés" aria-label="Chercher à nouveau les jeux installés">${icon("refresh", 18)}</button>
          <button class="gl-icon-btn" id="gl-settings" title="Réglages des jeux" aria-label="Réglages des jeux">${icon("settings", 18)}</button>
          <button class="btn small" id="gl-add" title="Ajouter un jeu" aria-label="Ajouter un jeu">${icon("plus", 16)}<span class="gl-add-label">Ajouter un jeu</span></button>
        </div>
        <div class="gl-headline"></div>
        <div class="gl-scroll"><div class="gl-items"></div><div class="gl-sentinel" aria-hidden="true"></div></div>
      </section>
      <aside class="gl-details" aria-label="Fiche du jeu" hidden></aside>
    </div>`;
    bindBar();
    drawRail();
    drawGrid();
    drawDetails();
  };

  const bindBar = () => {
    const input = el.querySelector<HTMLInputElement>("#gl-q")!;
    let t = 0;
    input.oninput = () => {
      clearTimeout(t);
      t = window.setTimeout(() => ((q = input.value.trim()), drawGrid()), 90);
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter" && shown[0]) select(shown[0].id);
    };
    el.querySelector<HTMLSelectElement>("#gl-sort")!.onchange = (e) => (setPrefs({ sort: (e.target as HTMLSelectElement).value as ReturnType<typeof getPrefs>["sort"] }, false), drawGrid());
    el.querySelectorAll<HTMLElement>("[data-view]").forEach((b) => {
      b.onclick = () => {
        setPrefs({ view: b.dataset.view as "grid" | "list" }, false);
        el.querySelectorAll<HTMLElement>("[data-view]").forEach((x) => {
          x.classList.toggle("on", x === b);
          x.setAttribute("aria-pressed", String(x === b));
        });
        el.querySelector<HTMLElement>(".gl-size")!.hidden = b.dataset.view === "list";
        drawGrid();
      };
    });
    const size = el.querySelector<HTMLInputElement>("#gl-size")!;
    size.oninput = () => el.querySelector<HTMLElement>(".gl-items")!.style.setProperty("--gm-w", `${size.value}px`);
    size.onchange = () => setPrefs({ size: Number(size.value) }, false);
    el.querySelector<HTMLElement>("#gl-refresh")!.onclick = () => {
      el.querySelector("#gl-refresh")!.classList.add("spin");
      refreshGames().finally(() => el.querySelector("#gl-refresh")?.classList.remove("spin"));
    };
    el.querySelector<HTMLElement>("#gl-settings")!.onclick = settingsModal;
    el.querySelector<HTMLElement>("#gl-add")!.onclick = addGame;
  };

  // ---------- Rail de filtres ----------

  const drawRail = () => {
    const rail = el.querySelector<HTMLElement>(".gl-rail");
    if (!rail) return;
    const f = prefs().filter as Filter;
    const count = (x: Filter) => (loading && !games.length ? "…" : String(games.filter((g) => inFilter(g, x)).length));
    const btn = (id: Filter, label: string, ico: string) =>
      `<button class="gl-filter ${f === id ? "on" : ""}" data-filter="${esc(id)}" ${f === id ? 'aria-current="true"' : ""}>${ico}<span class="grow ellipsis">${esc(label)}</span><span class="gl-count">${count(id)}</span></button>`;
    const sources = SOURCES.filter((s) => s === "Manuel" || games.some((g) => g.source === s));
    const hidden = games.filter((g) => m(g).hidden).length;
    rail.innerHTML = `<h2 class="gl-rail-title">Bibliothèque</h2>
      <div class="gl-group">${COLLECTIONS.map(([id, label, ico]) => btn(id, label, icon(ico, 17))).join("")}</div>
      <h3 class="gl-rail-sub">Boutiques</h3>
      <div class="gl-group">${sources.map((s) => btn(`src:${s}`, SOURCE_LABEL[s], `<span class="gl-src-mono src-${s.toLowerCase()}" aria-hidden="true">${s === "Manuel" ? icon("plus", 12) : esc(s[0])}</span>`)).join("")}</div>
      ${hidden || f === "hidden" ? `<div class="gl-group gl-group-end">${btn("hidden", "Jeux masqués", icon("eyeoff", 17))}</div>` : ""}`;
    rail.querySelectorAll<HTMLElement>("[data-filter]").forEach((b) => {
      b.onclick = () => {
        setPrefs({ filter: b.dataset.filter! }, false);
        drawRail();
        drawGrid();
      };
    });
  };

  // ---------- Grille / liste ----------

  const cardClasses = (g: Game) => {
    const x = m(g);
    const o = outlineFor(g, x);
    return `gm-card${o ? ` ol-${o}` : ""}`;
  };

  const badges = (g: Game) => {
    const x = m(g);
    return `${setupOf(g, x) ? `<span class="gm-badge-setup">${icon("bolt", 11)}Setup</span>` : ""}${x.favorite ? `<span class="gm-badge-fav" title="Favori" aria-label="Favori">${icon("star", 13)}</span>` : ""}`;
  };

  const tileHtml = (g: Game, i: number, drag: boolean) => {
    const name = displayName(g, m(g));
    return `<div class="gm-tile ${g.id === selected ? "sel" : ""}" role="listitem" data-id="${esc(g.id)}" data-i="${i}" ${drag ? 'draggable="true"' : ""} style="--h:${hueOf(g.name)}">
      <div class="${cardClasses(g)}">
        <span class="gm-cover" data-cover>${generatedCover(name, g.source)}</span>
        <span class="gm-badges">${badges(g)}</span>
        <button class="gm-hit" data-select aria-label="${esc(name)} : voir la fiche"></button>
        <button class="gm-play" data-play aria-label="Jouer à ${esc(name)}" title="Jouer">${icon("play", 20)}</button>
      </div>
      <span class="gm-title ellipsis" title="${esc(name)}">${esc(name)}</span>
    </div>`;
  };

  const rowHtml = (g: Game, i: number) => {
    const x = m(g);
    const name = displayName(g, x);
    return `<div class="gm-row ${g.id === selected ? "sel" : ""}" role="listitem" data-id="${esc(g.id)}" data-i="${i}" style="--h:${hueOf(g.name)}">
      <span class="gm-row-cover" data-cover>${generatedCover(name, g.source)}</span>
      <button class="gm-row-main" data-select><b class="ellipsis">${esc(name)}</b><span class="sub">${esc(SOURCE_LABEL[g.source] ?? g.source)}</span></button>
      <span class="gm-row-badges">${badges(g)}</span>
      <span class="gm-row-col"><span class="gm-k">Dernière partie</span>${esc(fmtWhen(lastPlayed(g, x)))}</span>
      <span class="gm-row-col"><span class="gm-k">Temps de jeu</span>${esc(x.playMinutes ? fmtPlaytime(x.playMinutes) : "—")}</span>
      <button class="btn small gm-row-play" data-play aria-label="Jouer à ${esc(name)}">${icon("play", 14)} Jouer</button>
    </div>`;
  };

  /** Met à jour les badges et contours d'une carte sans recharger l'image. */
  const patch = (node: HTMLElement) => {
    const g = byId(node.dataset.id!);
    if (!g) return;
    node.classList.toggle("sel", g.id === selected);
    const card = node.querySelector<HTMLElement>(".gm-card");
    if (card) card.className = cardClasses(g);
    const b = node.querySelector<HTMLElement>(".gm-badges, .gm-row-badges");
    if (b) b.innerHTML = badges(g);
    const name = displayName(g, m(g));
    const t = node.querySelector<HTMLElement>(".gm-title, .gm-row-main b");
    if (t && t.textContent !== name) t.textContent = name;
  };
  const patchAll = () => el.querySelectorAll<HTMLElement>(".gl-items [data-id]").forEach(patch);

  const loadArt = (node: HTMLElement) => {
    const g = byId(node.dataset.id!);
    const box = node.querySelector<HTMLElement>("[data-cover]");
    if (!g || !box) return;
    const art = knownArt(g, m(g));
    if (art.cover.length) fillImage(box, art.cover);
    else lookupArt(g).then((ok) => ok && box.isConnected && fillImage(box, knownArt(g, m(g)).cover));
  };

  const renderMore = () => {
    const box = el.querySelector<HTMLElement>(".gl-items");
    if (!box || rendered >= shown.length) return;
    const view = prefs().view;
    const drag = prefs().filter === "carousel" && !q;
    const slice = shown.slice(rendered, rendered + CHUNK);
    box.insertAdjacentHTML("beforeend", slice.map((g, j) => (view === "list" ? rowHtml(g, rendered + j) : tileHtml(g, rendered + j, drag))).join(""));
    const nodes = [...box.querySelectorAll<HTMLElement>("[data-id]")].slice(rendered);
    nodes.forEach((n) => (bindItem(n), loadArt(n)));
    rendered += slice.length;
  };

  const skeleton = () => `<div class="gl-items gm-grid" style="--gm-w:${prefs().size}px" aria-busy="true">${Array.from({ length: 14 }, () => `<div class="gm-tile gm-skel"><div class="gm-card"><span class="gm-cover"></span></div><span class="gm-title"></span></div>`).join("")}</div>`;

  const emptyHtml = (f: Filter): string => {
    if (q) return `<div class="gl-empty">${icon("search", 30)}<h2>Aucun jeu ne correspond à « ${esc(q)} »</h2><p class="sub">Vérifie l'orthographe, ou cherche dans « Tous les jeux ».</p></div>`;
    const e = (ico: string, title: string, text: string, actions = "") => `<div class="gl-empty">${icon(ico, 30)}<h2>${title}</h2><p class="sub">${text}</p>${actions ? `<div class="row">${actions}</div>` : ""}</div>`;
    switch (f) {
      case "fav": return e("star", "Pas encore de favoris", "Ouvre la fiche d'un jeu et clique sur l'étoile pour le retrouver ici.");
      case "setup": return e("bolt", "Aucun jeu avec setup", "Un setup lance ton jeu avec tout ce qu'il faut autour : Discord sur le 2e écran, ta musique, le volume. Ouvre la fiche d'un jeu › « Créer un setup pour ce jeu ».");
      case "recent": return e("recent", "Rien de lancé pour l'instant", "Lance un jeu depuis l'app : il apparaîtra ici, avec ton temps de jeu.");
      case "carousel": return e("carousel", "Ton carrousel est vide", "Choisis les jeux à afficher en grand sur l'Accueil.", `<button class="btn small" data-choose>Choisir mes jeux</button>`);
      case "hidden": return e("eye", "Aucun jeu masqué", "Les jeux que tu masques (outils, serveurs, démos…) sont rangés ici.");
      default:
        if (f.startsWith("src:Manuel")) return e("plus", "Aucun jeu ajouté à la main", "Un jeu installé ailleurs ? Ajoute son .exe ou son raccourci.", `<button class="btn small" data-add>Ajouter un jeu</button>`);
        return e("jeux", "Aucun jeu trouvé", "Steam, Epic Games, Xbox, Riot, GOG et Ubisoft Connect sont détectés tout seuls. Un jeu installé ailleurs ? Ajoute son .exe.",
          `<button class="btn small" data-add>${icon("plus", 15)} Ajouter un jeu</button><button class="btn secondary small" data-rescan>${icon("refresh", 15)} Chercher à nouveau</button>`);
    }
  };

  const drawHeadline = () => {
    const h = el.querySelector<HTMLElement>(".gl-headline");
    if (!h) return;
    const f = prefs().filter as Filter;
    const src = CAROUSEL_SOURCES.find(([v]) => v === prefs().carousel)?.[1] ?? "";
    h.innerHTML = `<h1 class="gl-h1">${esc(filterTitle(f))}</h1><span class="gl-total">${loading && !games.length ? "Recherche des jeux…" : `${shown.length} jeu${shown.length > 1 ? "x" : ""}`}</span>
      ${f === "carousel" ? `<span class="grow"></span><span class="sub gl-hint">${shown.length > 1 ? "Glisse les jaquettes pour changer l'ordre. " : ""}Accueil : ${esc(src)}</span><button class="btn secondary small" data-choose>Choisir mes jeux</button>` : ""}`;
    h.querySelector<HTMLElement>("[data-choose]")?.addEventListener("click", chooseCarouselGames);
  };

  const drawGrid = () => {
    const scroll = el.querySelector<HTMLElement>(".gl-scroll");
    if (!scroll) return;
    io?.disconnect();
    shown = list();
    shownSig = shown.map((g) => g.id).join("\n");
    rendered = 0;
    const view = prefs().view;
    drawHeadline();
    const f = prefs().filter as Filter;
    if (loading && !games.length) {
      scroll.querySelector(".gl-items")!.outerHTML = skeleton();
      return;
    }
    scroll.querySelector(".gl-items")!.outerHTML = shown.length
      ? `<div class="gl-items ${view === "list" ? "gm-list" : "gm-grid"}" role="list" style="--gm-w:${prefs().size}px"></div>`
      : `<div class="gl-items">${emptyHtml(f)}</div>`;
    const items = scroll.querySelector<HTMLElement>(".gl-items")!;
    items.querySelectorAll<HTMLElement>("[data-add]").forEach((b) => (b.onclick = addGame));
    items.querySelectorAll<HTMLElement>("[data-choose]").forEach((b) => (b.onclick = chooseCarouselGames));
    items.querySelectorAll<HTMLElement>("[data-rescan]").forEach((b) => (b.onclick = () => ((loading = true), drawGrid(), refreshGames().finally(() => ((loading = false), sync())))));
    renderMore();
    io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && renderMore(), { root: scroll, rootMargin: "800px" });
    io.observe(scroll.querySelector(".gl-sentinel")!);
    if (f === "carousel" && !q) bindDrag(items);
  };

  const bindItem = (n: HTMLElement) => {
    const id = n.dataset.id!;
    n.querySelectorAll<HTMLElement>("[data-select]").forEach((b) => {
      b.onclick = () => select(id);
      b.ondblclick = () => {
        const g = byId(id);
        if (g) playGame(g);
      };
    });
    n.querySelector<HTMLElement>("[data-play]")!.onclick = (e) => {
      e.stopPropagation();
      const g = byId(id);
      if (g) playGame(g);
    };
    n.oncontextmenu = (e) => {
      e.preventDefault();
      const g = byId(id);
      if (g) gameMenu(g, e.clientX, e.clientY);
    };
  };

  /** Carrousel : glisser-déposer pour l'ordre. */
  const bindDrag = (items: HTMLElement) => {
    let dragging: HTMLElement | null = null;
    items.addEventListener("dragstart", (e) => {
      dragging = (e.target as HTMLElement).closest<HTMLElement>(".gm-tile");
      if (!dragging) return;
      dragging.classList.add("dragging");
      e.dataTransfer?.setData("text/plain", dragging.dataset.id!);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    });
    items.addEventListener("dragover", (e) => {
      if (!dragging) return;
      e.preventDefault();
      const over = (e.target as HTMLElement).closest<HTMLElement>(".gm-tile");
      if (!over || over === dragging) return;
      const r = over.getBoundingClientRect();
      over.parentElement!.insertBefore(dragging, e.clientX > r.left + r.width / 2 ? over.nextSibling : over);
    });
    const end = () => {
      if (!dragging) return;
      dragging.classList.remove("dragging");
      dragging = null;
      const ids = [...items.querySelectorAll<HTMLElement>(".gm-tile")].map((t) => t.dataset.id!);
      reorderCarousel(ids);
    };
    items.addEventListener("drop", (e) => (e.preventDefault(), end()));
    items.addEventListener("dragend", end);
  };

  // ---------- Fiche du jeu ----------

  const select = (id: string | null) => {
    selected = id;
    ctx.storage.set("selected", id);
    el.querySelectorAll<HTMLElement>(".gl-items [data-id]").forEach((n) => n.classList.toggle("sel", n.dataset.id === id));
    drawDetails();
  };

  const drawDetails = () => {
    const box = el.querySelector<HTMLElement>(".gl-details");
    if (!box) return;
    const g = byId(selected);
    el.querySelector(".gl")?.classList.toggle("has-details", !!g);
    if (!g) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    const x = m(g);
    const name = displayName(g, x);
    const mood = setupOf(g, x);
    const others = mood ? mood.steps.filter((s) => ["launch", "url", "spotify", "music"].includes(s.kind) && !(s.kind === "launch" && s.path === g.path && (s.args ?? "") === g.args)) : [];
    const o = outlineFor(g, x);
    const def = prefs().outline;
    const defName = def === "none" ? "Aucun" : OUTLINES.find((v) => v.id === def)?.name ?? "";
    const reveal = g.dir || (isFsPath(g.path) ? g.path : "");
    const same = box.dataset.id === g.id;
    box.hidden = false;
    box.dataset.id = g.id;
    const scrollTop = same ? box.scrollTop : 0;
    // Même jeu, mêmes images : on garde celles déjà chargées (pas de clignotement).
    const art = knownArt(g, x);
    const artKey = JSON.stringify(art);
    const keep = same && box.dataset.art === artKey
      ? { cover: box.querySelector("[data-cover] .gm-img"), hero: box.querySelector(".gd-hero-img"), logo: box.querySelector(".gd-logo-img") }
      : null;
    box.dataset.art = artKey;
    box.style.setProperty("--h", String(hueOf(g.name)));
    box.innerHTML = `
      <div class="gd-hero">
        <span class="gd-hero-art" data-hero></span>
        <button class="gd-close" data-close aria-label="Fermer la fiche" title="Fermer">${icon("close", 18)}</button>
        <span class="gd-logo" data-logo><span class="gd-logo-text">${esc(name)}</span></span>
      </div>
      <div class="gd-body">
        <div class="gd-id">
          <div class="${o ? `gm-card ol-${o}` : "gm-card"} gd-cover"><span class="gm-cover" data-cover>${generatedCover(name, g.source)}</span></div>
          <div class="gd-id-text">
            <h2 class="gd-name">${esc(name)}</h2>
            <span class="gd-src"><span class="gl-src-mono src-${esc(g.source.toLowerCase())}" aria-hidden="true">${g.source === "Manuel" ? icon("plus", 11) : esc(g.source[0])}</span>${esc(SOURCE_LABEL[g.source] ?? g.source)}</span>
          </div>
        </div>
        <div class="gd-actions">
          <button class="btn gd-play" data-play>${icon("play", 18)} Jouer</button>
          <button class="gd-round ${x.favorite ? "on" : ""}" data-fav aria-pressed="${!!x.favorite}" title="${x.favorite ? "Retirer des favoris" : "Ajouter aux favoris"}" aria-label="Favori">${icon("star", 19)}</button>
          <button class="gd-round" data-more title="Plus d'options" aria-label="Plus d'options">${icon("more", 19)}</button>
        </div>
        ${others.length ? `<p class="gd-with sub">${icon("bolt", 13)} Lance aussi ${esc(others.slice(0, 3).map(stepTitle).join(", "))}${others.length > 3 ? `… (+${others.length - 3})` : ""}</p>` : ""}
        <dl class="gd-stats">
          <div><dt>Dernière partie</dt><dd>${esc(fmtWhen(lastPlayed(g, x)))}</dd></div>
          <div><dt>Temps de jeu</dt><dd>${esc(x.playMinutes ? fmtPlaytime(x.playMinutes) : "—")}</dd></div>
          <div><dt>Ajouté</dt><dd>${esc(fmtWhen(x.addedAt))}</dd></div>
        </dl>
        <label class="gd-switch-row"><span><b>Dans le carrousel de l'Accueil</b><span class="sub">${prefs().carousel === "selection" ? "Ta sélection de jeux en grand sur l'Accueil" : `L'Accueil montre « ${esc(CAROUSEL_SOURCES.find(([v]) => v === prefs().carousel)?.[1] ?? "")} » : change-le dans les réglages`}</span></span>
          <input type="checkbox" role="switch" class="gd-switch" data-carousel ${x.inCarousel ? "checked" : ""} /></label>
        <section class="gd-setup ${mood ? "has" : ""}">
          <h3>${icon("bolt", 16)} Setup du jeu</h3>
          ${mood
            ? `<ol class="gd-steps">${mood.steps.map((s) => `<li><span class="gd-step-kind">${esc(STEP_INFO[s.kind][1])}</span><span class="ellipsis">${esc(stepTitle(s))}</span></li>`).join("")}</ol>
               <div class="row"><button class="btn small" data-setup-edit>${icon("edit", 14)} Modifier le setup</button><button class="btn secondary small" data-setup-remove>Retirer le setup</button></div>
               <div class="gd-ol">
                 <span class="gd-label">Contour de la jaquette</span>
                 <div class="gd-ol-list" role="radiogroup" aria-label="Contour de la jaquette">
                   <button class="gd-ol-chip ${x.outline == null ? "on" : ""}" data-ol="" role="radio" aria-checked="${x.outline == null}">Par défaut <span class="sub">(${esc(defName)})</span></button>
                   <button class="gd-ol-chip ${x.outline === "none" ? "on" : ""}" data-ol="none" role="radio" aria-checked="${x.outline === "none"}">Aucun</button>
                   ${OUTLINES.map((v) => `<button class="gd-ol-chip ${x.outline === v.id ? "on" : ""}" data-ol="${v.id}" role="radio" aria-checked="${x.outline === v.id}" title="${esc(v.desc)}"><span class="gd-ol-dot ol-${v.id}" aria-hidden="true"></span>${esc(v.name)}</button>`).join("")}
                 </div>
               </div>`
            : `<p class="sub">Lance ton jeu avec tout ce qu'il faut autour, en un clic : Discord sur le 2e écran, ta playlist à 10 %, le volume du jeu, le reste rangé.</p>
               <button class="btn small" data-setup-create>${icon("plus", 15)} Créer un setup pour ce jeu</button>`}
        </section>
        <div class="gd-links">
          ${reveal ? `<button class="gd-link" data-reveal>${icon("fichiers", 16)} Ouvrir l'emplacement</button>` : ""}
          <button class="gd-link" data-rename>${icon("edit", 16)} Renommer</button>
          <button class="gd-link" data-cover-pick>${icon("photo", 16)} Changer la jaquette</button>
          <button class="gd-link" data-hide>${icon(x.hidden ? "eye" : "eyeoff", 16)} ${x.hidden ? "Afficher dans la bibliothèque" : "Masquer"}</button>
          ${g.source === "Manuel" ? `<button class="gd-link danger" data-remove>${icon("trash", 16)} Retirer de la liste</button>` : ""}
        </div>
        <p class="gd-path sub" title="${esc(`${g.path} ${g.args}`.trim())}">${esc(`${g.path} ${g.args}`.trim())}</p>
      </div>`;
    box.scrollTop = scrollTop;
    const coverBox = box.querySelector<HTMLElement>("[data-cover]")!;
    const heroBox = box.querySelector<HTMLElement>("[data-hero]")!;
    const logoBox = box.querySelector<HTMLElement>("[data-logo]")!;
    if (keep?.cover) coverBox.appendChild(keep.cover);
    else if (!keep) fillImage(coverBox, art.cover);
    if (keep?.hero) heroBox.appendChild(keep.hero);
    else if (!keep) fillImage(heroBox, art.hero, "gd-hero-img");
    if (keep?.logo) logoBox.appendChild(keep.logo);
    else if (!keep && art.logo.length) {
      const img = new Image();
      img.className = "gd-logo-img";
      img.alt = name;
      img.onerror = () => img.remove();
      img.src = art.logo[0];
      logoBox.appendChild(img);
    }
    if (!art.cover.length) lookupArt(g).then((ok) => ok && box.dataset.id === g.id && drawDetails());

    const $ = (s: string) => box.querySelector<HTMLElement>(s);
    $("[data-close]")!.onclick = () => select(null);
    $("[data-play]")!.onclick = () => playGame(g);
    $("[data-fav]")!.onclick = () => setMeta(g.id, { favorite: !x.favorite });
    $("[data-more]")!.onclick = (e) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      gameMenu(g, r.left - 180, r.bottom + 6);
    };
    box.querySelector<HTMLInputElement>("[data-carousel]")!.onchange = (e) => toggleCarousel(g, (e.target as HTMLInputElement).checked);
    $("[data-setup-create]")?.addEventListener("click", () => editSetup(g, true));
    $("[data-setup-edit]")?.addEventListener("click", () => editSetup(g, false));
    $("[data-setup-remove]")?.addEventListener("click", () => removeSetup(g));
    box.querySelectorAll<HTMLElement>("[data-ol]").forEach((b) => (b.onclick = () => setMeta(g.id, { outline: (b.dataset.ol || null) as OutlineId | "none" | null })));
    $("[data-reveal]")?.addEventListener("click", () => ctx.invoke("reveal_path", { path: reveal }).catch((err) => ctx.toast(String(err), true)));
    $("[data-rename]")!.onclick = () => rename(g);
    $("[data-cover-pick]")!.onclick = () => pickCover(g);
    $("[data-hide]")!.onclick = () => setMeta(g.id, { hidden: !x.hidden });
    $("[data-remove]")?.addEventListener("click", () => {
      if (!confirm(`Retirer « ${name} » de la liste ? Le jeu n'est pas désinstallé.`)) return;
      removeManualGame(g.id);
      select(null);
    });
  };

  // ---------- Actions ----------

  const gameMenu = (g: Game, x: number, y: number) => {
    const meta_ = m(g);
    const mood = setupOf(g, meta_);
    showMenu(x, y, [
      ["Jouer", () => playGame(g)],
      ["Voir la fiche", () => select(g.id)],
      "-",
      [meta_.favorite ? "Retirer des favoris" : "Ajouter aux favoris", () => setMeta(g.id, { favorite: !meta_.favorite })],
      [meta_.inCarousel ? "Retirer du carrousel de l'Accueil" : "Mettre dans le carrousel de l'Accueil", () => toggleCarousel(g, !meta_.inCarousel)],
      [mood ? "Modifier le setup" : "Créer un setup pour ce jeu", () => editSetup(g, !mood)],
      "-",
      [meta_.hidden ? "Afficher dans la bibliothèque" : "Masquer", () => setMeta(g.id, { hidden: !meta_.hidden })],
    ]);
  };

  const editSetup = async (g: Game, create: boolean) => {
    const mood = create ? createSetupFor(g) : setupOf(g);
    if (!mood) return;
    select(g.id);
    io?.disconnect();
    el.classList.remove("gl-host");
    el.innerHTML = "";
    stopEditor = await editor(el, ctx, structuredClone(mood), () => {
      stopEditor?.();
      stopEditor = undefined;
      games = cachedGames();
      meta = allMeta();
      shell();
    }, "← Bibliothèque");
    // Page quittée pendant l'ouverture de l'éditeur (écrans, plans d'alimentation…).
    if (disposed) {
      stopEditor?.();
      stopEditor = undefined;
      return;
    }
    if (create) ctx.toast(`Setup de ${displayName(g)} créé : ajoute Discord, ta musique, le volume…`);
  };

  const removeSetup = (g: Game) => {
    const mood = setupOf(g);
    if (!mood) return;
    const { el: body, close } = modal("Retirer le setup", `<p>Le jeu se lancera seul, sans les ${mood.steps.length} étape${mood.steps.length > 1 ? "s" : ""} de son setup.</p>
      <div class="row mt"><button class="btn danger" data-del>Supprimer le setup</button><button class="btn secondary" data-keep>Le garder dans Setups libres</button></div>`);
    body.querySelector<HTMLElement>("[data-del]")!.onclick = () => (close(), unlinkSetup(g, true));
    body.querySelector<HTMLElement>("[data-keep]")!.onclick = () => (close(), unlinkSetup(g, false));
  };

  const rename = (g: Game) => {
    const { el: body, close } = modal("Renommer le jeu", `<label class="field"><span>Nom affiché</span><input class="input" id="gm-name" value="${esc(displayName(g))}" maxlength="80" /></label>
      <p class="sub">Nom d'origine : ${esc(g.name)}</p>
      <div class="row mt"><button class="btn" data-ok>Enregistrer</button><button class="btn secondary" data-reset>Nom d'origine</button></div>`);
    const input = body.querySelector<HTMLInputElement>("#gm-name")!;
    input.select();
    const ok = () => (close(), setMeta(g.id, { customName: input.value.trim() && input.value.trim() !== g.name ? input.value.trim() : undefined }));
    input.onkeydown = (e) => e.key === "Enter" && ok();
    body.querySelector<HTMLElement>("[data-ok]")!.onclick = ok;
    body.querySelector<HTMLElement>("[data-reset]")!.onclick = () => (close(), setMeta(g.id, { customName: undefined }));
  };

  const pickCover = async (g: Game) => {
    const x = m(g);
    if (x.customCover && confirm("Revenir à la jaquette automatique ?")) {
      setMeta(g.id, { customCover: undefined });
      return drawGrid();
    }
    const p = await open({ title: "Jaquette du jeu (portrait)", filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }] }).catch(() => null);
    if (typeof p !== "string") return;
    setMeta(g.id, { customCover: p });
    drawGrid();
  };

  const addGame = async () => {
    const p = await open({ title: "Ajouter un jeu : son programme ou son raccourci", filters: [{ name: "Jeux", extensions: ["exe", "lnk", "url", "bat"] }] }).catch(() => null);
    if (typeof p !== "string") return;
    const g = addManualGame(p);
    games = cachedGames();
    meta = allMeta();
    setPrefs({ filter: "all" }, false);
    q = "";
    shell();
    select(g.id);
    ctx.toast(`${g.name} ajouté à ta bibliothèque`);
  };

  const settingsModal = () => {
    const draw = () => {
      const p = getPrefs();
      body.innerHTML = `
        <h3>Contour des jeux avec setup</h3>
        <p class="sub">Les jeux qui ont un setup ressortent dans la bibliothèque et sur l'Accueil. Chaque jeu peut avoir le sien : fiche du jeu › Setup du jeu.</p>
        <div class="gm-ol-gallery">${(["none", ...OUTLINES.map((o) => o.id)] as (OutlineId | "none")[]).map((o) => outlinePreview(o, "Mon jeu", p.outline === o)).join("")}</div>
        <h3>Carrousel de l'Accueil</h3>
        <p class="sub">Les jeux à montrer en grand sur l'Accueil.</p>
        <div class="gm-src-pick" role="radiogroup" aria-label="Contenu du carrousel">${CAROUSEL_SOURCES.map(([v, l]) => `<button class="chip ${p.carousel === v ? "on" : ""}" role="radio" aria-checked="${p.carousel === v}" data-src="${v}">${esc(l)}</button>`).join("")}</div>
        <div class="row mt"><button class="btn secondary small" data-choose>Choisir les jeux de ma sélection</button></div>`;
      body.querySelectorAll<HTMLElement>("[data-outline]").forEach((b) => (b.onclick = () => (setPrefs({ outline: b.dataset.outline as OutlineId | "none" }), draw())));
      body.querySelectorAll<HTMLElement>("[data-src]").forEach((b) => (b.onclick = () => (setPrefs({ carousel: b.dataset.src as ReturnType<typeof getPrefs>["carousel"] }), draw())));
      body.querySelector<HTMLElement>("[data-choose]")!.onclick = () => (close(), chooseCarouselGames());
    };
    const { el: body, close } = modal("Réglages des jeux", "");
    body.closest(".modal")?.classList.add("gm-modal-wide");
    draw();
  };

  // ---------- Mises à jour ----------

  const sync = () => {
    if (disposed || stopEditor || !el.querySelector(".gl")) return;
    games = cachedGames();
    meta = allMeta();
    loading = false;
    drawRail();
    const sig = list().map((g) => g.id).join("\n");
    // Le squelette de chargement est encore là (bibliothèque vide) : on redessine aussi.
    if (sig !== shownSig || el.querySelector(".gl-items[aria-busy]")) {
      const scroll = el.querySelector<HTMLElement>(".gl-scroll");
      const top = scroll?.scrollTop ?? 0;
      drawGrid();
      // On garde la position : on affiche assez de cartes pour y revenir.
      while (scroll && rendered < shown.length && scroll.scrollHeight < top + scroll.clientHeight * 2) renderMore();
      if (scroll) scroll.scrollTop = top;
    } else {
      patchAll();
      drawHeadline();
    }
    drawDetails();
  };

  const offChanged = onGamesChanged(sync);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && selected && !document.querySelector(".modal-backdrop, .ctx-menu") && el.querySelector(".gl")) select(null);
  };
  window.addEventListener("keydown", onKey);

  shell();
  refreshGames().then(() => {
    loading = false;
    sync();
  });

  return () => {
    disposed = true;
    offChanged();
    io?.disconnect();
    stopEditor?.();
    window.removeEventListener("keydown", onKey);
    el.classList.remove("gl-host");
  };
}

const module: EssentialsModule = {
  id: "games",
  name: "Bibliothèque",
  description: "Tous tes jeux (Steam, Epic, Xbox, Riot, GOG, Ubisoft et ceux que tu ajoutes), en jaquettes, avec leur setup, ton temps de jeu et tes favoris.",
  icon: "🎮",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["jeux"],
  category: "jeu",
  permissions: ["apps.run", "media", "system.optimize", "audio", "fs.search"],
  full,
};

export default module;
