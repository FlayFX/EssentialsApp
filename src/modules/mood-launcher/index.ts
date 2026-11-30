import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { getMoods, onMoodsChanged, runMood, stepTitle } from "../../shared/moods";
import { prettyKey } from "../../shared/media";

/** Boutons de moods pour l'Accueil et le Bureau. */
function grid(el: HTMLElement, ctx: ModuleContext, max: number, big: boolean) {
  const draw = () => {
    const moods = getMoods().slice(0, max);
    // Le dernier setup lancé est mis en avant (comme sur la maquette).
    const last = moods.reduce<string | null>((id, m) => (m.lastRun && (!id || m.lastRun > (moods.find((x) => x.id === id)?.lastRun ?? 0)) ? m.id : id), null) ?? moods[0]?.id;
    const summary = (m: (typeof moods)[number]) =>
      m.steps.filter((s) => s.kind === "launch" || s.kind === "url").map(stepTitle).slice(0, 3).join(" + ") || `${m.steps.length} étape${m.steps.length > 1 ? "s" : ""}`;
    el.innerHTML = moods.length
      ? `<div class="mood-buttons ${big ? "big" : ""}">${moods.map((m) => `<button class="mood-btn ${m.id === last ? "last" : ""}" data-run="${m.id}" style="--mood:${m.color}" title="Lancer ${esc(m.name)}">
          <span class="mood-top"><span class="mood-name ellipsis">${esc(m.name)}</span>${m.hotkey ? `<kbd>${esc(prettyKey(m.hotkey))}</kbd>` : ""}</span>
          <span class="mood-sub ellipsis">${esc(summary(m))}</span></button>`).join("")}</div>`
      : `<div class="empty-widget"><p class="muted">Aucun setup.</p><button class="btn small" id="create">Créer un setup</button></div>`;
    el.querySelectorAll<HTMLElement>("[data-run]").forEach((b) => (b.onclick = () => runMood(getMoods().find((m) => m.id === b.dataset.run)!)));
    el.querySelector<HTMLElement>("#create")?.addEventListener("click", () => ctx.openModule("moods"));
  };
  draw();
  return onMoodsChanged(draw);
}

const module: EssentialsModule = {
  id: "mood-launcher",
  name: "Boutons Setup",
  description: "Tes setups en boutons sur l'Accueil ou le Bureau : un clic et tout se met en place.",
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
