import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { getMoods, onMoodsChanged, runMood } from "../../shared/moods";

/** Boutons de moods pour l'Accueil et le Bureau. */
function grid(el: HTMLElement, ctx: ModuleContext, max: number, big: boolean) {
  const draw = () => {
    const moods = getMoods().slice(0, max);
    el.innerHTML = moods.length
      ? `<div class="mood-buttons ${big ? "big" : ""}">${moods.map((m) => `<button class="mood-btn" data-run="${m.id}" style="--mood:${m.color}" title="Lancer ${esc(m.name)}">
          <span class="mood-icon">${esc(m.icon)}</span><span class="ellipsis">${esc(m.name)}</span></button>`).join("")}</div>`
      : `<div class="empty-widget"><p class="muted">Aucun mood.</p><button class="btn small" id="create">Créer un mood</button></div>`;
    el.querySelectorAll<HTMLElement>("[data-run]").forEach((b) => (b.onclick = () => runMood(getMoods().find((m) => m.id === b.dataset.run)!)));
    el.querySelector<HTMLElement>("#create")?.addEventListener("click", () => ctx.openModule("moods"));
  };
  draw();
  return onMoodsChanged(draw);
}

const module: EssentialsModule = {
  id: "mood-launcher",
  name: "Lanceur de moods",
  description: "Tes moods en boutons sur l'Accueil ou le Bureau : un clic et tout se met en place.",
  icon: "🪄",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["mood-auto"],
  category: "productivité",
  default: true,
  widgets: {
    small: (el, ctx) => grid(el, ctx, 1, true),
    medium: (el, ctx) => grid(el, ctx, 6, false),
    large: (el, ctx) => grid(el, ctx, 16, false),
  },
};

export default module;
