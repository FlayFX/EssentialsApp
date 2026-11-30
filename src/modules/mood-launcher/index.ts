import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { getMoods, onMoodsChanged, runMood, setupArt, stepTitle, type Mood } from "../../shared/moods";
import { prettyKey } from "../../shared/media";

/**
 * Setups de l'Accueil, en carrousel façon Netflix : une grande carte par
 * setup avec l'image du jeu (trouvée automatiquement ou choisie à la main),
 * défilement avec les flèches, la molette ou le glisser.
 */

const summary = (m: Mood) =>
  m.steps.filter((s) => s.kind === "launch" || s.kind === "url" || s.kind === "spotify").map(stepTitle).slice(0, 3).join(" · ") ||
  `${m.steps.length} étape${m.steps.length > 1 ? "s" : ""}`;

function card(m: Mood): string {
  return `<button class="nf-card" data-run="${m.id}" style="--mood:${m.color}" title="Lancer ${esc(m.name)}">
    <span class="nf-art" data-art="${m.id}"><span class="nf-fallback"><span class="nf-emoji">${esc(m.icon)}</span></span></span>
    <span class="nf-scrim" aria-hidden="true"></span>
    <span class="nf-info">
      <span class="nf-name">${esc(m.name)}</span>
      <span class="nf-sub">${esc(summary(m))}</span>
    </span>
    <span class="nf-play" aria-hidden="true">▶</span>
    ${m.hotkey ? `<kbd class="nf-key">${esc(prettyKey(m.hotkey))}</kbd>` : ""}
  </button>`;
}

function carousel(el: HTMLElement, ctx: ModuleContext, big: boolean) {
  const draw = () => {
    const moods = getMoods();
    if (!moods.length) {
      el.innerHTML = `<div class="empty-widget"><p class="muted">Aucun setup.</p><button class="btn small" id="create">Créer un setup</button></div>`;
      el.querySelector<HTMLElement>("#create")!.onclick = () => ctx.openModule("moods");
      return;
    }
    el.innerHTML = `<div class="nf ${big ? "big" : ""}">
      <button class="nf-arrow prev" aria-label="Setups précédents">‹</button>
      <div class="nf-track">${moods.map(card).join("")}
        <button class="nf-card nf-new" data-new><span class="nf-new-plus">+</span><span>Nouveau setup</span></button>
      </div>
      <button class="nf-arrow next" aria-label="Setups suivants">›</button>
    </div>`;
    const track = el.querySelector<HTMLElement>(".nf-track")!;
    el.querySelectorAll<HTMLElement>("[data-run]").forEach((b) => {
      b.onclick = () => {
        if (dragged) return;
        const m = getMoods().find((x) => x.id === b.dataset.run);
        if (m) runMood(m);
      };
    });
    el.querySelector<HTMLElement>("[data-new]")!.onclick = () => ctx.openModule("moods");
    // Flèches : une page de cartes à la fois.
    const page = (dir: number) => track.scrollBy({ left: dir * track.clientWidth * 0.85, behavior: "smooth" });
    el.querySelector<HTMLElement>(".prev")!.onclick = () => page(-1);
    el.querySelector<HTMLElement>(".next")!.onclick = () => page(1);
    const arrows = () => {
      el.querySelector<HTMLElement>(".prev")!.hidden = track.scrollLeft < 8;
      el.querySelector<HTMLElement>(".next")!.hidden = track.scrollLeft + track.clientWidth > track.scrollWidth - 8;
    };
    track.onscroll = arrows;
    requestAnimationFrame(arrows);
    // Molette verticale = défilement horizontal.
    track.onwheel = (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        track.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    };
    // Glisser à la souris.
    let startX = 0;
    let startScroll = 0;
    let down = false;
    let dragged = false;
    track.onmousedown = (e) => ((down = true), (dragged = false), (startX = e.clientX), (startScroll = track.scrollLeft));
    track.onmousemove = (e) => {
      if (!down) return;
      if (Math.abs(e.clientX - startX) > 6) dragged = true;
      track.scrollLeft = startScroll - (e.clientX - startX);
    };
    window.addEventListener("mouseup", () => {
      down = false;
      setTimeout(() => (dragged = false));
    }, { once: true });
    // Images : chargées en arrière-plan, la couleur du setup sert en attendant.
    for (const m of moods) {
      setupArt(m).then((art) => {
        const box = el.querySelector<HTMLElement>(`[data-art="${m.id}"]`);
        if (!art || !box) return;
        const img = new Image();
        img.className = "nf-img";
        img.alt = "";
        img.src = big ? art.hero : art.capsule;
        img.onerror = () => {
          if (img.src !== art.header) img.src = art.header;
        };
        img.onload = () => (box.innerHTML = "", box.appendChild(img));
      });
    }
  };
  draw();
  return onMoodsChanged(draw);
}

/** Petit format : un seul gros bouton pour le premier setup. */
function single(el: HTMLElement, ctx: ModuleContext) {
  const draw = () => {
    const m = getMoods()[0];
    if (!m) return carousel(el, ctx, false);
    el.innerHTML = `<div class="nf single">${card(m)}</div>`;
    el.querySelector<HTMLElement>("[data-run]")!.onclick = () => runMood(m);
    setupArt(m).then((art) => {
      const box = el.querySelector<HTMLElement>(`[data-art="${m.id}"]`);
      if (art && box) box.innerHTML = `<img class="nf-img" src="${esc(art.capsule)}" alt="" onerror="this.src='${esc(art.header)}'" />`;
    });
  };
  draw();
  return onMoodsChanged(draw);
}

const module: EssentialsModule = {
  id: "mood-launcher",
  name: "Mes setups",
  description: "Tes setups en grandes cartes façon Netflix, avec l'image du jeu : un clic et tout se met en place.",
  icon: "🪄",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["mood-auto"],
  category: "productivité",
  default: true,
  widgets: {
    small: (el, ctx) => single(el, ctx),
    medium: (el, ctx) => carousel(el, ctx, false),
    large: (el, ctx) => carousel(el, ctx, true),
  },
};

export default module;
