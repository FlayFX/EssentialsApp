import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { showMenu } from "../../shared/filegrid";

const PIN = `<svg class="ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v6"/></svg>`;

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
  // Sorties épinglées (par nom : l'identifiant change parfois quand on rebranche).
  const pins = () => ctx.storage.get<string[]>("pinned", []);
  const isPinned = (o: Output) => pins().includes(o.name);
  const togglePin = (o: Output) => {
    ctx.storage.set("pinned", isPinned(o) ? pins().filter((n) => n !== o.name) : [...pins(), o.name]);
    window.dispatchEvent(new Event("ao-pins"));
  };
  /** Épinglées d'abord (dans l'ordre d'épinglage), puis les autres. */
  const sorted = () => {
    const p = pins();
    return [...list].sort((a, b) => {
      const ia = p.indexOf(a.name);
      const ib = p.indexOf(b.name);
      return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
    });
  };
  const pinMenu = (e: MouseEvent, o: Output) => {
    e.preventDefault();
    e.stopPropagation();
    showMenu(e.clientX, e.clientY, [
      [isPinned(o) ? "Désépingler" : "Épingler en haut de la liste", () => togglePin(o)],
      ...(o.default ? [] : [["Utiliser cette sortie", () => choose(o)] as [string, () => void]]),
    ]);
  };
  const itemHtml = (o: Output, i: number) => `<button class="ao-item ${o.default ? "on" : ""}" role="radio" aria-checked="${o.default}" data-i="${i}" title="Clic droit pour ${isPinned(o) ? "désépingler" : "épingler"}">${iconFor(o.name)}<span class="ellipsis grow">${esc(o.name)}</span>${isPinned(o) ? `<span class="ao-pin" title="Épinglée">${PIN}</span>` : ""}${o.default ? `<span class="ao-dot" aria-hidden="true"></span>` : ""}</button>`;

  /** Liste à choisir, ouverte par « Changer ». */
  const openPicker = (anchor: HTMLElement) => {
    document.querySelector(".ao-pop")?.remove();
    const pop = document.createElement("div");
    pop.className = "ao-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Choisir la sortie audio");
    const render = () => {
      const items = sorted();
      pop.innerHTML = `<div class="ao-pop-head"><b>Sortie audio</b><span class="sub">Clic droit : épingler</span></div>
        <div class="ao-list" role="radiogroup">${items.map(itemHtml).join("")}</div>`;
      pop.querySelectorAll<HTMLElement>("[data-i]").forEach((b) => {
        const o = items[Number(b.dataset.i)];
        b.onclick = () => (choose(o), close());
        b.oncontextmenu = (e) => pinMenu(e, o);
      });
    };
    render();
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const w = Math.max(260, r.width);
    pop.style.width = `${w}px`;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left))}px`;
    const below = r.bottom + 6 + pop.offsetHeight < window.innerHeight;
    pop.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - 6 - pop.offsetHeight)}px`;
    (pop.querySelector(".ao-item.on") as HTMLElement | null)?.focus();
    const onPins = () => render();
    const close = () => {
      pop.remove();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("ao-pins", onPins);
    };
    const outside = (e: Event) => {
      const t = e.target as HTMLElement;
      if (!pop.contains(t) && !t.closest(".ctx-menu, .menu, [role=menu]")) close();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    setTimeout(() => document.addEventListener("pointerdown", outside, true));
    document.addEventListener("keydown", key);
    window.addEventListener("ao-pins", onPins);
  };

  const draw = () => {
    if (!list.length) {
      el.innerHTML = `<p class="sub">Aucune sortie audio trouvée.</p>`;
      return;
    }
    if (compact) {
      const cur = list.find((o) => o.default) ?? list[0];
      el.innerHTML = `<button class="ao-switch" title="Choisir la sortie audio" aria-haspopup="dialog">${iconFor(cur.name)}<span class="grow"><span class="ao-label">Sortie</span><span class="ao-name ellipsis">${esc(cur.name)}</span></span><span class="chip">Changer</span></button>`;
      const btn = el.querySelector<HTMLElement>(".ao-switch")!;
      btn.onclick = () => openPicker(btn);
      btn.oncontextmenu = (e) => pinMenu(e, cur);
      return;
    }
    const items = sorted();
    el.innerHTML = `<div class="ao-list" role="radiogroup" aria-label="Sortie audio">${items.map(itemHtml).join("")}</div>`;
    el.querySelectorAll<HTMLElement>("[data-i]").forEach((b) => {
      const o = items[Number(b.dataset.i)];
      b.onclick = () => choose(o);
      b.oncontextmenu = (e) => pinMenu(e, o);
    });
  };
  let sig = "";
  const load = async () => {
    try {
      list = await ctx.invoke<Output[]>("audio_outputs");
      // Pas de redessin toutes les 5 s si rien n'a changé (garde le focus, évite le clignotement).
      const next = JSON.stringify([list, pins()]);
      if (next === sig) return;
      sig = next;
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
  const onPins = () => ((sig = ""), load());
  window.addEventListener("ao-pins", onPins);
  return () => (clearInterval(t), window.removeEventListener("ao-pins", onPins), document.querySelector(".ao-pop")?.remove());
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
