/**
 * Icônes Windows des programmes (commande native `exe_icon`, permission
 * "system.info"). Usage : mettre `data-exe-icon="C:\…\app.exe"` sur un
 * élément qui contient un emoji de secours, puis appeler `hydrateExeIcons`.
 */
import type { ModuleContext } from "../core/types";

const cache = new Map<string, Promise<string | null>>();

export function exeIcon(ctx: ModuleContext, path: string): Promise<string | null> {
  let p = cache.get(path);
  if (!p) {
    p = ctx.invoke<string | null>("exe_icon", { path }).catch(() => null);
    cache.set(path, p);
  }
  return p;
}

/** Remplace l'emoji des éléments `[data-exe-icon]` par la vraie icône, quand elle existe. */
export function hydrateExeIcons(root: HTMLElement, ctx: ModuleContext): void {
  root.querySelectorAll<HTMLElement>("[data-exe-icon]").forEach(async (el) => {
    const path = el.dataset.exeIcon;
    if (!path) return;
    const src = await exeIcon(ctx, path);
    if (!src || !el.isConnected) return;
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    img.draggable = false;
    el.replaceChildren(img);
    el.classList.add("has-img");
  });
}
