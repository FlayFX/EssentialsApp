import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";

/**
 * Sortie audio : passe le son de l'ordinateur du casque aux enceintes
 * (ou toute autre sortie) en un clic, comme SoundSwitch.
 */

interface Output { id: string; name: string; default: boolean }

const HEADSET = /casque|headset|headphone|écouteur|airpods|buds|arctis|hyperx|corsair|logitech g|razer/i;
const iconFor = (name: string) =>
  HEADSET.test(name)
    ? `<svg class="ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z"/></svg>`
    : `<svg class="ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h10v18H7zM12 14a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5M12 7h.01"/></svg>`;

function outputs(el: HTMLElement, ctx: ModuleContext, compact: boolean) {
  let list: Output[] = [];
  const draw = () => {
    if (!list.length) {
      el.innerHTML = `<p class="sub">Aucune sortie audio trouvée.</p>`;
      return;
    }
    if (compact) {
      const cur = list.find((o) => o.default) ?? list[0];
      el.innerHTML = `<button class="ao-switch" title="Passer à la sortie suivante">${iconFor(cur.name)}<span class="grow"><span class="ao-label">Sortie</span><span class="ao-name ellipsis">${esc(cur.name)}</span></span><span class="chip">Changer</span></button>`;
      el.querySelector<HTMLElement>(".ao-switch")!.onclick = () => {
        const i = list.indexOf(cur);
        choose(list[(i + 1) % list.length]);
      };
      return;
    }
    el.innerHTML = `<div class="ao-list" role="radiogroup" aria-label="Sortie audio">${list
      .map((o, i) => `<button class="ao-item ${o.default ? "on" : ""}" role="radio" aria-checked="${o.default}" data-i="${i}">${iconFor(o.name)}<span class="ellipsis grow">${esc(o.name)}</span>${o.default ? `<span class="ao-dot" aria-hidden="true"></span>` : ""}</button>`)
      .join("")}</div>`;
    el.querySelectorAll<HTMLElement>("[data-i]").forEach((b) => (b.onclick = () => choose(list[Number(b.dataset.i)])));
  };
  const load = async () => {
    try {
      list = await ctx.invoke<Output[]>("audio_outputs");
      draw();
    } catch (e) {
      el.innerHTML = `<p class="sub">${esc(String(e))}</p>`;
    }
  };
  const choose = async (o: Output) => {
    if (o.default) return;
    try {
      await ctx.invoke("audio_set_output", { id: o.id });
      ctx.toast(`Son sur : ${o.name}`);
    } catch (e) {
      ctx.toast(String(e), true);
    }
    load();
  };
  load();
  // Un casque branché / débranché : la liste se met à jour toute seule.
  const t = setInterval(load, 5000);
  return () => clearInterval(t);
}

const module: EssentialsModule = {
  id: "audio-output",
  name: "Sortie audio",
  description: "Passe le son du casque aux enceintes (ou n'importe quelle sortie) en un clic.",
  icon: "🎧",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "médias",
  default: true,
  permissions: ["audio"],
  full: (el, ctx) => {
    el.innerHTML = `<div class="page-header"><div><h1>Sortie audio</h1><p>Choisis où le son de l'ordinateur doit sortir.</p></div></div><section class="panel ao-full"></section>`;
    return outputs(el.querySelector<HTMLElement>(".ao-full")!, ctx, false);
  },
  widgets: {
    small: (el, ctx) => outputs(el, ctx, true),
    medium: (el, ctx) => outputs(el, ctx, false),
    large: (el, ctx) => outputs(el, ctx, false),
  },
};

export default module;
