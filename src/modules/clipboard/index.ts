import { listen } from "@tauri-apps/api/event";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { pageHeader } from "../../core/ui";
import { type ClipEntry, clipList } from "../../shared/clipboard";

/** Affiche l'historique et le garde à jour ; renvoie le nettoyage. */
function bind(el: HTMLElement, ctx: ModuleContext) {
    el.querySelectorAll<HTMLElement>("[data-copy]").forEach((c) => {
      c.onclick = async () => {
        await ctx.invoke("clipboard_copy", { id: Number(c.dataset.copy) });
        ctx.toast("Copié dans le presse-papiers");
      };
    });
    el.querySelectorAll<HTMLElement>("[data-pin]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        ctx.invoke("clipboard_pin", { id: Number(b.dataset.pin), pinned: b.dataset.pinned !== "true" });
      };
    });
    el.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        ctx.invoke("clipboard_delete", { id: Number(b.dataset.del) });
      };
    });
}

function live(el: HTMLElement, ctx: ModuleContext, render: (entries: ClipEntry[]) => void) {
  const draw = async () => {
    render(await ctx.invoke<ClipEntry[]>("clipboard_history"));
    bind(el, ctx);
  };
  draw();
  const un = listen("clipboard-changed", draw);
  return () => void un.then((f) => f());
}

const module: EssentialsModule = {
  id: "clipboard",
  name: "Presse-papiers",
  description: "Historique de tout ce que tu copies, comme Windows + V. Raccourci : Ctrl+Maj+V.",
  icon: "📋",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "productivité",
  permissions: ["clipboard"],
  default: true,

  full: async (el, ctx) => {
    let query = "";
    let paused = await ctx.invoke<boolean>("clipboard_is_paused");
    el.innerHTML =
      pageHeader(
        "Presse-papiers",
        "Clique sur un élément pour le recopier, puis colle-le avec Ctrl+V. Raccourci partout : Ctrl+Maj+V",
        `<button class="btn secondary" id="pause"></button><button class="btn secondary" id="clear">Tout effacer (sauf épinglés)</button>`,
      ) +
      `<input class="input search-wide" id="q" placeholder="Rechercher dans l'historique…" />
      <div id="list" class="mt"></div>
      <p class="sub mt">L'historique reste uniquement sur ce PC (200 éléments maximum, texte uniquement pour l'instant).</p>`;
    const list = el.querySelector<HTMLElement>("#list")!;
    const pauseBtn = el.querySelector<HTMLButtonElement>("#pause")!;
    const drawPause = () => (pauseBtn.textContent = paused ? "▶ Reprendre l'enregistrement" : "⏸ Mettre en pause");
    drawPause();
    pauseBtn.onclick = async () => {
      paused = !paused;
      await ctx.invoke("clipboard_set_paused", { paused });
      drawPause();
    };
    el.querySelector<HTMLElement>("#clear")!.onclick = () => ctx.invoke("clipboard_clear");
    let all: ClipEntry[] = [];
    const render = (entries: ClipEntry[]) => {
      all = entries;
      const shown = query ? all.filter((e) => e.text.toLowerCase().includes(query)) : all;
      list.innerHTML = clipList([...shown.filter((e) => e.pinned), ...shown.filter((e) => !e.pinned)], { actions: true, lines: 4 });
    };
    const stop = live(list, ctx, render);
    el.querySelector<HTMLInputElement>("#q")!.oninput = (e) => {
      query = (e.target as HTMLInputElement).value.toLowerCase();
      render(all);
      bind(list, ctx);
    };
    return stop;
  },

  widgets: {
    small: (el, ctx) =>
      live(el, ctx, (entries) => {
        el.innerHTML = entries.length
          ? `<div class="sub">Dernier copié</div>${clipList(entries.slice(0, 1), { actions: false, lines: 3 })}`
          : clipList([], { actions: false, lines: 1 });
      }),
    medium: (el, ctx) =>
      live(el, ctx, (entries) => (el.innerHTML = clipList(entries.slice(0, 8), { actions: false, lines: 2 }))),
    large: (el, ctx) =>
      live(el, ctx, (entries) => (el.innerHTML = clipList(entries.slice(0, 30), { actions: true, lines: 3 }))),
  },
};

export default module;
