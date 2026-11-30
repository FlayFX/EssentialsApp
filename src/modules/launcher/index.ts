import { open } from "@tauri-apps/plugin-dialog";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";

interface Item { name: string; path: string; color?: string }

const COLORS = ["#4f8cff", "#8b5cf6", "#ec4899", "#f59e0b", "#10b981", "#06b6d4", "#ef4444"];

const items = (ctx: ModuleContext) => ctx.storage.get<Item[]>("items", []);

function tiles(list: Item[], editable: boolean, max = Infinity): string {
  return list
    .slice(0, max)
    .map(
      (it, i) => `<div class="tile" data-i="${i}" title="${esc(it.path)}">
        <div class="tile-icon" style="background:${it.color ?? COLORS[i % COLORS.length]}">${esc(it.name.charAt(0).toUpperCase())}</div>
        <div class="tile-name">${esc(it.name)}</div>
        ${editable ? `<button class="tile-remove" data-remove="${i}" title="Retirer">×</button>` : ""}
      </div>`,
    )
    .join("");
}

async function addItem(ctx: ModuleContext): Promise<boolean> {
  const path = await open({ multiple: false, directory: false, title: "Choisir une application, un jeu ou un fichier" });
  if (typeof path !== "string") return false;
  const file = path.split(/[\\/]/).pop() ?? path;
  const name = file.replace(/\.(exe|lnk|app|appimage|desktop|url)$/i, "");
  const list = items(ctx);
  list.push({ name, path, color: COLORS[list.length % COLORS.length] });
  ctx.storage.set("items", list);
  return true;
}

function bind(el: HTMLElement, ctx: ModuleContext, redraw: () => void) {
  const list = items(ctx);
  el.querySelectorAll<HTMLElement>(".tile[data-i]").forEach((t) => {
    t.onclick = () =>
      ctx.invoke("launch_path", { path: list[Number(t.dataset.i)].path }).catch((e) => ctx.toast(String(e), true));
  });
  el.querySelectorAll<HTMLElement>("[data-remove]").forEach((b) => {
    b.onclick = (ev) => {
      ev.stopPropagation();
      list.splice(Number(b.dataset.remove), 1);
      ctx.storage.set("items", list);
      redraw();
    };
  });
  el.querySelector<HTMLElement>("[data-add]")?.addEventListener("click", async () => {
    if (await addItem(ctx)) redraw();
  });
}

function widget(max: number) {
  return (el: HTMLElement, ctx: ModuleContext) => {
    const draw = () => {
      const list = items(ctx);
      el.innerHTML = list.length
        ? `<div class="tiles compact">${tiles(list, false, max)}</div>`
        : `<div class="empty-widget"><p class="muted">Aucune application.</p><button class="btn small" data-add>＋ Ajouter</button></div>`;
      bind(el, ctx, draw);
    };
    draw();
  };
}

const module: EssentialsModule = {
  id: "launcher",
  name: "Lanceur",
  description: "Tes applications, jeux et dossiers favoris, lancés en un clic.",
  icon: "🚀",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["gaming"],
  category: "productivité",
  permissions: ["apps.launch"],
  default: true,

  full: (el, ctx) => {
    const draw = () => {
      el.innerHTML =
        pageHeader("Lanceur", "Tes applications, jeux et dossiers favoris en un clic") +
        `<div class="tiles">${tiles(items(ctx), true)}
          <button class="tile add" data-add><div class="tile-icon">+</div><div class="tile-name">Ajouter</div></button>
        </div>`;
      bind(el, ctx, draw);
    };
    draw();
  },

  widgets: {
    small: widget(4),
    medium: widget(10),
    large: widget(40),
  },
};

export default module;
