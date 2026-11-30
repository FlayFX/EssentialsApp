/**
 * Fabrique de modules « site web » (Discord, réseaux sociaux, Spotify Web…) :
 * vue complète avec barre d'outils + widgets moyen / grand qui affichent le
 * site directement sur l'accueil, et un petit widget raccourci.
 *
 * Chaque instance peut avoir sa propre page d'accueil (📌), par exemple un
 * salon Discord précis ou un compte X.
 */

import type { Category, EssentialsModule, ModuleContext } from "../core/types";
import { esc } from "../core/ui";
import { mountWebPane } from "./webpane";

export interface WebModuleDef {
  id: string;
  name: string;
  icon: string;
  description: string;
  url: string;
  apps: string[];
  category?: Category;
  /** Version mobile dans les widgets (sites pensés pour le téléphone). */
  mobileWidgets?: boolean;
  /** Adresse mobile à utiliser dans les widgets, si différente. */
  mobileUrl?: string;
  /** Couleur de la marque pour le petit widget. */
  color?: string;
  /** Remarque affichée sous la barre d'outils (limites connues…). */
  note?: string;
  default?: boolean;
}

function view(def: WebModuleDef, el: HTMLElement, ctx: ModuleContext, compact: boolean) {
  const homeKey = `home.${ctx.instanceId}`;
  const mobile = compact && !!def.mobileWidgets;
  const home = ctx.storage.get<string>(homeKey, (mobile && def.mobileUrl) || def.url);
  el.innerHTML = `<div class="webmod ${compact ? "compact" : ""}">
    <div class="webmod-bar">
      ${compact ? "" : `<span class="webmod-title">${esc(def.icon)} ${esc(def.name)}</span>`}
      <button class="icon-btn" data-a="back" title="Retour">←</button>
      <button class="icon-btn" data-a="reload" title="Actualiser">⟳</button>
      <button class="icon-btn" data-a="home" title="Page d'accueil">⌂</button>
      <button class="icon-btn" data-a="pin" title="Faire de cette page l'accueil de ce ${compact ? "widget" : "module"}">📌</button>
      ${compact ? "" : `<button class="icon-btn" data-a="zoom-" title="Dézoomer">−</button><button class="icon-btn" data-a="zoom+" title="Zoomer">+</button>`}
      <span class="grow"></span>
      <button class="icon-btn" data-a="external" title="Ouvrir dans le navigateur">↗</button>
    </div>
    ${!compact && def.note ? `<div class="webmod-note sub">${esc(def.note)}</div>` : ""}
    <div class="webmod-body"></div>
  </div>`;
  const pane = mountWebPane(el.querySelector<HTMLElement>(".webmod-body")!, ctx, {
    id: `${def.id}-${ctx.instanceId}`,
    url: home,
    mobile,
  });
  let zoom = ctx.storage.get<number>(`zoom.${ctx.instanceId}`, 1);
  if (zoom !== 1) setTimeout(() => pane.setZoom(zoom).catch(() => {}), 800);

  el.querySelectorAll<HTMLElement>("[data-a]").forEach((b) => {
    b.onclick = async () => {
      try {
        switch (b.dataset.a) {
          case "back": return await pane.back();
          case "reload": return await pane.reload();
          case "home": return await pane.navigate(ctx.storage.get<string>(homeKey, home));
          case "pin": {
            const u = await pane.currentUrl();
            if (u) {
              ctx.storage.set(homeKey, u);
              ctx.toast("Page d'accueil enregistrée");
            }
            return;
          }
          case "zoom-":
          case "zoom+":
            zoom = Math.round(Math.max(0.4, Math.min(2, zoom + (b.dataset.a === "zoom+" ? 0.1 : -0.1))) * 10) / 10;
            ctx.storage.set(`zoom.${ctx.instanceId}`, zoom);
            return await pane.setZoom(zoom);
          case "external":
            return await ctx.invoke("open_url", { url: (await pane.currentUrl()) ?? home });
        }
      } catch (e) {
        ctx.toast(String(e), true);
      }
    };
  });
  return () => pane.detach();
}

export function webModule(def: WebModuleDef): EssentialsModule {
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    icon: def.icon,
    version: "1.0.0",
    author: "EssentialsApp",
    apps: def.apps,
    category: def.category ?? "web",
    permissions: ["web", "apps.launch"],
    default: def.default,
    full: (el, ctx) => view(def, el, ctx, false),
    widgets: {
      small: (el, ctx) => {
        el.innerHTML = `<button class="web-shortcut" style="--brand:${def.color ?? "var(--accent)"}">
          <span class="web-shortcut-icon">${esc(def.icon)}</span><span>${esc(def.name)}</span></button>`;
        el.querySelector("button")!.onclick = () => ctx.openModule(def.id);
      },
      medium: (el, ctx) => view(def, el, ctx, true),
      large: (el, ctx) => view(def, el, ctx, true),
    },
  };
}
