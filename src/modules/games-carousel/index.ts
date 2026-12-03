import type { EssentialsModule, ModuleContext, WidgetSize } from "../../core/types";
import { esc } from "../../core/ui";
import { icon } from "../../core/icons";
import { showMenu } from "../../shared/filegrid";
import { save } from "../../core/storage";
import {
  CAROUSEL_SOURCES, carouselGames, chooseCarouselGames, displayName, fillImage, generatedCover, getMeta, getPrefs, hueOf, knownArt,
  canReorder, lookupArt, onGamesChanged, setCarouselOrder, outlineFor, playGame, refreshGames, searching, setPrefs, setupOf, type CarouselSource, type Game,
} from "../../shared/games";

/**
 * « Mes jeux » sur l'Accueil : carrousel horizontal de jaquettes. Un clic
 * lance le jeu (avec son setup s'il en a un). Contenu au choix : ma
 * sélection, récemment joués, favoris ou jeux avec setup.
 */

const EMPTY: Record<CarouselSource, [string, string]> = {
  selection: ["Ton carrousel est vide", "Choisis les jeux à lancer d'ici en un clic."],
  recent: ["Aucune partie récente", "Lance un jeu depuis l'app : il apparaîtra ici."],
  favorites: ["Pas encore de favoris", "Mets des jeux en favori dans Jeux › Bibliothèque."],
  setup: ["Aucun jeu avec setup", "Crée le setup d'un jeu dans Jeux › Bibliothèque."],
};

function card(g: Game): string {
  const m = getMeta(g.id);
  const name = displayName(g, m);
  const o = outlineFor(g, m);
  const setup = setupOf(g, m);
  return `<div class="gc-item" style="--h:${hueOf(g.name)}">
    <button class="gm-card gc-card${o ? ` ol-${o}` : ""}" data-id="${esc(g.id)}" title="Jouer à ${esc(name)}${setup ? " (avec son setup)" : ""}" aria-label="Jouer à ${esc(name)}${setup ? ", avec son setup" : ""}">
      <span class="gm-cover" data-cover>${generatedCover(name, g.source)}</span>
      <span class="gm-badges">${setup ? `<span class="gm-badge-setup">${icon("bolt", 11)}Setup</span>` : ""}</span>
      <span class="gc-play" aria-hidden="true">${icon("play", 22)}</span>
      <span class="gc-name">${esc(name)}</span>
    </button>
  </div>`;
}

let refreshed = false;

function carousel(el: HTMLElement, ctx: ModuleContext, size: WidgetSize) {
  let down = false;
  let dragged = false;
  let startX = 0;
  let startScroll = 0;
  let sig = "";
  /** Mode « Réorganiser » : glisser une jaquette pour la déplacer. */
  let sorting = false;

  const draw = () => {
    const source = getPrefs().carousel;
    const games = carouselGames(source);
    const newSig = `${sorting}|${searching()}|${source}|${games.map((g) => `${g.id}:${outlineFor(g) ?? ""}:${setupOf(g) ? 1 : 0}:${displayName(g)}`).join(",")}`;
    if (newSig === sig) return;
    sig = newSig;
    const label = CAROUSEL_SOURCES.find(([v]) => v === source)?.[1] ?? "";
    const tools = `<div class="gc-tools">
      <button class="gc-src" data-src aria-haspopup="menu" title="Contenu du carrousel">${esc(label)} ${icon("chevr", 13)}</button>
      ${source === "selection" && !sorting ? `<button class="gc-tool" data-choose title="Choisir mes jeux" aria-label="Choisir mes jeux">${icon("plus", 15)}</button>` : ""}
      ${canReorder(source) && games.length > 1 ? (sorting
        ? `<button class="gc-done" data-sort>Terminé</button><span class="gc-sort-hint sub">Glisse les jaquettes pour changer l'ordre</span>`
        : `<button class="gc-tool" data-sort title="Changer l'ordre des jeux" aria-label="Changer l'ordre des jeux">${icon("grid", 14)}</button>`) : ""}
    </div>`;
    if (!games.length) {
      const [title, text] = searching() ? ["Recherche de tes jeux…", "Steam, Epic, Xbox, Riot, GOG, Ubisoft."] : EMPTY[source];
      el.innerHTML = `<div class="gc gc-${size}">${tools}<div class="gc-empty">
        <span class="gc-empty-covers" aria-hidden="true"><i></i><i></i><i></i></span>
        <div><b>${esc(title)}</b><p class="sub">${esc(text)}</p>
        <div class="row">${source === "selection" ? `<button class="btn small" data-choose>Choisir mes jeux</button>` : ""}<button class="btn secondary small" data-open>Ouvrir Jeux</button></div></div>
      </div></div>`;
    } else {
      el.innerHTML = `<div class="gc gc-${size}${sorting ? " sorting" : ""}">${tools}
        <button class="gc-arrow prev" aria-label="Jeux précédents">${icon("chevl", 20)}</button>
        <div class="gc-track" role="list">${games.map(card).join("")}</div>
        <button class="gc-arrow next" aria-label="Jeux suivants">${icon("chevr", 20)}</button>
      </div>`;
    }
    bind(games);
  };

  const bind = (games: Game[]) => {
    el.querySelector<HTMLElement>("[data-src]")!.onclick = (e) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const cur = getPrefs().carousel;
      showMenu(r.left, r.bottom + 6, [
        "#Afficher",
        ...CAROUSEL_SOURCES.map(([v, l]) => [`${v === cur ? "✓ " : ""}${l}`, () => setPrefs({ carousel: v })] as [string, () => void]),
        "-",
        ["Choisir mes jeux…", chooseCarouselGames],
        ["Ouvrir la bibliothèque", () => ctx.openModule("games")],
      ]);
    };
    el.querySelectorAll<HTMLElement>("[data-choose]").forEach((b) => (b.onclick = chooseCarouselGames));
    el.querySelector<HTMLElement>("[data-sort]")?.addEventListener("click", () => ((sorting = !sorting), (sig = ""), draw()));
    const source = getPrefs().carousel;
    const ids = () => [...el.querySelectorAll<HTMLElement>(".gc-track [data-id]")].map((x) => x.dataset.id!);
    const moveTo = (id: string, to: number) => {
      const list = games.map((g) => g.id).filter((x) => x !== id);
      list.splice(Math.max(0, Math.min(list.length, to)), 0, id);
      setCarouselOrder(source, list);
    };
    el.querySelector<HTMLElement>("[data-open]")?.addEventListener("click", () => ctx.openModule("games"));
    const track = el.querySelector<HTMLElement>(".gc-track");
    if (!track) return;
    el.querySelectorAll<HTMLElement>("[data-id]").forEach((b) => {
      const g = games.find((x) => x.id === b.dataset.id);
      if (!g) return;
      const box = b.querySelector<HTMLElement>("[data-cover]")!;
      const art = knownArt(g);
      if (art.cover.length) fillImage(box, art.cover);
      else lookupArt(g).then((ok) => ok && box.isConnected && fillImage(box, knownArt(g).cover));
      b.onclick = () => {
        if (!dragged && !sorting) playGame(g);
      };
      const at = games.indexOf(g);
      b.oncontextmenu = (e) => {
        e.preventDefault();
        const move: [string, () => void][] = canReorder(source) && games.length > 1 ? [
          ...(at > 0 ? [["Déplacer en premier", () => moveTo(g.id, 0)], ["Déplacer à gauche", () => moveTo(g.id, at - 1)]] as [string, () => void][] : []),
          ...(at < games.length - 1 ? [["Déplacer à droite", () => moveTo(g.id, at + 1)], ["Déplacer en dernier", () => moveTo(g.id, games.length)]] as [string, () => void][] : []),
          ["Changer l'ordre…", () => ((sorting = true), (sig = ""), draw())],
        ] : [];
        showMenu(e.clientX, e.clientY, [
          ["Jouer", () => playGame(g)],
          ...(move.length ? ["-" as const, ...move, "-" as const] : []),
          ["Voir dans la bibliothèque", () => (save("module.games.selected", g.id), ctx.openModule("games"))],
        ]);
      };
    });
    if (sorting) bindSort(track, ids, source);
    const prev = el.querySelector<HTMLElement>(".prev")!;
    const next = el.querySelector<HTMLElement>(".next")!;
    const page = (dir: number) => track.scrollBy({ left: dir * track.clientWidth * 0.8, behavior: "smooth" });
    prev.onclick = () => page(-1);
    next.onclick = () => page(1);
    const arrows = () => {
      prev.hidden = track.scrollLeft < 8;
      next.hidden = track.scrollLeft + track.clientWidth > track.scrollWidth - 8;
    };
    track.onscroll = arrows;
    requestAnimationFrame(arrows);
    track.onwheel = (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && track.scrollWidth > track.clientWidth) {
        track.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    };
    track.onmousedown = (e) => {
      if (e.button !== 0 || sorting) return;
      down = true;
      dragged = false;
      startX = e.clientX;
      startScroll = track.scrollLeft;
    };
    track.onmousemove = (e) => {
      if (!down) return;
      if (Math.abs(e.clientX - startX) > 6) {
        dragged = true;
        track.classList.add("dragging");
      }
      if (dragged) track.scrollLeft = startScroll - (e.clientX - startX);
    };
  };

  /** Glisser-déposer des jaquettes (souris, stylet, doigt) + flèches du clavier. */
  const bindSort = (track: HTMLElement, ids: () => string[], source: CarouselSource) => {
    let edge = 0;
    track.querySelectorAll<HTMLElement>(".gc-item").forEach((card) => {
      const btn = card.querySelector<HTMLElement>("[data-id]")!;
      btn.setAttribute("aria-roledescription", "jeu déplaçable");
      card.onkeydown = (e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const sib = e.key === "ArrowLeft" ? card.previousElementSibling : card.nextElementSibling?.nextElementSibling ?? null;
        if (e.key === "ArrowLeft" && !sib) return;
        track.insertBefore(card, sib);
        btn.focus();
        setCarouselOrder(source, ids());
      };
      card.onpointerdown = (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        card.setPointerCapture(e.pointerId);
        const start = ids().join();
        const grabX = e.clientX - card.getBoundingClientRect().left;
        card.classList.add("lifted");
        track.classList.add("sorting-now");
        let lastX = e.clientX;
        const place = (x: number) => {
          card.style.transform = "";
          const others = [...track.querySelectorAll<HTMLElement>(".gc-item")].filter((c) => c !== card);
          const center = x - grabX + card.offsetWidth / 2;
          const before = others.find((c) => {
            const r = c.getBoundingClientRect();
            return center < r.left + r.width / 2;
          }) ?? null;
          if (card.nextElementSibling !== before) track.insertBefore(card, before);
          card.style.transform = `translateX(${x - grabX - card.getBoundingClientRect().left}px)`;
        };
        const tick = () => {
          // Défile tout seul près des bords du carrousel.
          const r = track.getBoundingClientRect();
          const speed = lastX < r.left + 60 ? -14 : lastX > r.right - 60 ? 14 : 0;
          if (speed) ((track.scrollLeft += speed), place(lastX));
          edge = requestAnimationFrame(tick);
        };
        edge = requestAnimationFrame(tick);
        const move = (ev: PointerEvent) => {
          lastX = ev.clientX;
          place(ev.clientX);
        };
        const up = () => {
          cancelAnimationFrame(edge);
          card.removeEventListener("pointermove", move);
          card.removeEventListener("pointerup", up);
          card.removeEventListener("pointercancel", up);
          card.style.transform = "";
          card.classList.remove("lifted");
          track.classList.remove("sorting-now");
          if (ids().join() !== start) setCarouselOrder(source, ids());
        };
        card.addEventListener("pointermove", move);
        card.addEventListener("pointerup", up);
        card.addEventListener("pointercancel", up);
      };
    });
  };

  const up = () => {
    down = false;
    el.querySelector(".gc-track")?.classList.remove("dragging");
    setTimeout(() => (dragged = false));
  };
  window.addEventListener("mouseup", up);
  draw();
  const off = onGamesChanged(draw);
  // Une détection par session suffit (la liste en cache s'affiche tout de suite).
  if (!refreshed) {
    refreshed = true;
    refreshGames();
  }
  return () => {
    off();
    window.removeEventListener("mouseup", up);
  };
}

const module: EssentialsModule = {
  id: "games-carousel",
  name: "Mes jeux",
  description: "Tes jeux en jaquettes sur l'Accueil : un clic et le jeu se lance, avec son setup. Ta sélection, tes favoris ou tes dernières parties.",
  icon: "🎮",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["jeux"],
  category: "jeu",
  default: true,
  widgets: {
    small: (el, ctx) => carousel(el, ctx, "small"),
    medium: (el, ctx) => carousel(el, ctx, "medium"),
    large: (el, ctx) => carousel(el, ctx, "large"),
  },
};

export default module;
