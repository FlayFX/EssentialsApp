import { convertFileSrc } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every, fmtDate, pageHeader } from "../../core/ui";

interface FileEntry { name: string; path: string; modified: number; size: number }
interface Folder { id: string; path: string }

async function folder(ctx: ModuleContext): Promise<string | null> {
  const saved = ctx.storage.get<string | null>("folder", null);
  if (saved) return saved;
  const dirs = await ctx.invoke<Folder[]>("user_folders");
  return dirs.find((d) => d.id === "pictures")?.path ?? null;
}

async function images(ctx: ModuleContext, limit = 500): Promise<FileEntry[]> {
  const dir = await folder(ctx);
  return dir ? ctx.invoke<FileEntry[]>("list_images", { dir, limit }) : [];
}

const src = (f: FileEntry) => convertFileSrc(f.path);

function lightbox(list: FileEntry[], start: number) {
  let i = start;
  const box = document.createElement("div");
  box.className = "lightbox";
  const draw = () => {
    box.innerHTML = `<img src="${src(list[i])}" alt="${esc(list[i].name)}" />
      <div class="lb-bar"><span>${esc(list[i].name)} · ${fmtDate(list[i].modified)}</span><span>${i + 1} / ${list.length}</span></div>
      <button class="lb-nav prev">‹</button><button class="lb-nav next">›</button><button class="lb-close">×</button>`;
  };
  const close = () => {
    box.remove();
    document.removeEventListener("keydown", key);
  };
  const go = (d: number) => ((i = (i + d + list.length) % list.length), draw());
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
    if (e.key === "ArrowLeft") go(-1);
    if (e.key === "ArrowRight") go(1);
  };
  box.onclick = (e) => {
    const t = e.target as HTMLElement;
    if (t.classList.contains("prev")) go(-1);
    else if (t.classList.contains("next")) go(1);
    else if (t.classList.contains("lb-close") || t === box) close();
  };
  document.addEventListener("keydown", key);
  draw();
  document.body.appendChild(box);
}

function grid(list: FileEntry[]): string {
  return `<div class="gallery">${list
    .map((f, i) => `<button class="thumb" data-i="${i}" title="${esc(f.name)}"><img loading="lazy" src="${src(f)}" alt="" /></button>`)
    .join("")}</div>`;
}

function bindGrid(el: HTMLElement, list: FileEntry[]) {
  el.querySelectorAll<HTMLElement>(".thumb").forEach((t) => (t.onclick = () => lightbox(list, Number(t.dataset.i))));
}

function slideshow(el: HTMLElement, list: FileEntry[], ms: number) {
  if (!list.length) {
    el.innerHTML = `<p class="muted">Aucune image dans le dossier choisi.</p>`;
    return;
  }
  el.innerHTML = `<div class="slide"><img alt="" /></div>`;
  const img = el.querySelector("img")!;
  let i = Math.floor(Math.random() * list.length);
  el.querySelector<HTMLElement>(".slide")!.onclick = () => lightbox(list, i);
  return every(ms, () => {
    i = (i + 1) % list.length;
    img.src = src(list[i]);
  });
}

const module: EssentialsModule = {
  id: "gallery",
  name: "Galerie",
  description: "Parcours tes photos et affiche un diaporama sur ton accueil.",
  icon: "🖼️",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["fichiers"],
  category: "médias",
  permissions: ["fs.images", "fs.recent"],

  full: async (el, ctx) => {
    const draw = async () => {
      const dir = await folder(ctx);
      el.innerHTML =
        pageHeader("Galerie", esc(dir ?? "Aucun dossier"), `<button class="btn secondary" id="pick">Changer de dossier</button>`) +
        `<div class="loading">Chargement…</div>`;
      el.querySelector<HTMLElement>("#pick")!.onclick = async () => {
        const p = await open({ directory: true });
        if (typeof p === "string") {
          ctx.storage.set("folder", p);
          draw();
        }
      };
      try {
        const list = await images(ctx);
        el.querySelector(".loading")!.outerHTML = list.length
          ? `<p class="sub">${list.length} images</p>${grid(list)}`
          : `<p class="muted">Aucune image trouvée dans ce dossier.</p>`;
        bindGrid(el, list);
      } catch (e) {
        el.querySelector(".loading")!.outerHTML = `<p class="error">${esc(String(e))}</p>`;
      }
    };
    await draw();
  },

  widgets: {
    small: async (el, ctx) => slideshow(el, await images(ctx, 100), 15000),
    medium: async (el, ctx) => slideshow(el, await images(ctx, 200), 8000),
    large: async (el, ctx) => {
      const list = await images(ctx, 24);
      el.innerHTML = grid(list);
      bindGrid(el, list);
    },
  },
};

export default module;
