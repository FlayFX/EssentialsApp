/**
 * Réseaux sociaux : la vue complète de l'app Social, un navigateur à onglets
 * façon Chrome (voir browser.ts), plus deux widgets pour l'accueil :
 * - moyen / grand : les mêmes onglets en version compacte, avec le site dedans ;
 * - petit : des boutons qui ouvrent directement le bon onglet.
 */

import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { ensureView, ico, ICONS, nudgePanes, savedTabs, socialBrowser, type View } from "./browser";
import { badgeLogo, logo, network, unreadFromTitle, type Network } from "./networks";

/** Widget moyen / grand : onglets compacts (logos) + le site. */
function compactHub(el: HTMLElement, ctx: ModuleContext) {
  const activeKey = `active.${ctx.instanceId}`;
  const views = new Map<string, View>();
  const list = savedTabs(ctx).map((id) => network(id)!);
  const paneId = (n: Network) => `hub-${n.id}-${ctx.instanceId}`;
  let active = "";

  el.innerHTML = `<div class="sbw">
    <div class="sbw-strip" role="tablist">${list.map((n) => `<button class="sbw-tab" role="tab" data-net="${n.id}" title="${esc(n.name)}">
        <i class="sb-curve l"></i><i class="sb-curve r"></i><span class="sb-favwrap">${badgeLogo(n, 18)}</span></button>`).join("")}
      <span class="grow"></span>
      <button class="sb-btn" data-a="reload" title="Actualiser">${ico(ICONS.reload, 14)}</button>
      <button class="sb-btn" data-a="open" title="Ouvrir dans l'app Social">${ico(ICONS.expand, 14)}</button>
    </div>
    <div class="sbw-views"></div>
  </div>`;
  const host = el.querySelector<HTMLElement>(".sbw-views")!;

  const show = (id: string) => {
    const n = network(id) ?? list[0];
    if (!n) return;
    active = n.id;
    ctx.storage.set(activeKey, n.id);
    el.querySelectorAll<HTMLElement>(".sbw-tab").forEach((b) => b.classList.toggle("active", b.dataset.net === n.id));
    ensureView(views, host, ctx, n, !!n.mobileInWidget, paneId(n));
    views.forEach((v, k) => (v.el.hidden = k !== n.id));
    nudgePanes();
  };

  el.querySelectorAll<HTMLElement>(".sbw-tab").forEach((b) => (b.onclick = () => show(b.dataset.net!)));
  el.querySelector<HTMLElement>('[data-a="reload"]')!.onclick = () => views.get(active)?.pane.reload().catch(() => {});
  el.querySelector<HTMLElement>('[data-a="open"]')!.onclick = () => {
    if (active) ctx.storage.set("active", active);
    ctx.openModule("social-hub");
  };

  if (!list.length) {
    host.innerHTML = `<p class="muted">Ouvre l'app Social pour choisir tes réseaux.</p>`;
    return;
  }
  const remembered = ctx.storage.get<string>(activeKey, "");
  show(list.some((n) => n.id === remembered) ? remembered : list[0].id);

  const poll = async () => {
    for (const n of list) {
      const t = await ctx.invoke<string | null>("web_title", { id: paneId(n) }).catch(() => null);
      const wrap = el.querySelector(`.sbw-tab[data-net="${n.id}"] .sb-favwrap`);
      if (!wrap || t === null) continue;
      const u = unreadFromTitle(t);
      let b = wrap.querySelector<HTMLElement>(".sb-badge");
      if (!u) b?.remove();
      else {
        if (!b) {
          b = document.createElement("span");
          b.className = "sb-badge";
          wrap.appendChild(b);
        }
        b.textContent = u;
      }
    }
  };
  const timer = setInterval(poll, 4000);
  const first = setTimeout(poll, 600);

  return () => {
    clearInterval(timer);
    clearTimeout(first);
    views.forEach((v) => v.pane.detach());
  };
}

/** Petit widget : un bouton par réseau ouvert, qui affiche directement l'onglet. */
function smallHub(el: HTMLElement, ctx: ModuleContext) {
  const list = savedTabs(ctx).slice(0, 4).map((id) => network(id)!);
  el.innerHTML = `<div class="sbs sbs-${Math.max(1, list.length)}">${list
    .map((n) => `<button class="sbs-btn${n.dark ? " dark" : ""}" style="--brand:${n.bg ?? n.color}" data-net="${n.id}" title="${esc(n.name)}">${logo(n.id, 22)}<span>${esc(n.name)}</span></button>`)
    .join("") || `<p class="muted">Ouvre l'app Social pour choisir tes réseaux.</p>`}</div>`;
  el.querySelectorAll<HTMLElement>("[data-net]").forEach((b) => {
    b.onclick = () => {
      ctx.storage.set("active", b.dataset.net!);
      ctx.openModule("social-hub");
    };
  });
}

const module: EssentialsModule = {
  id: "social-hub",
  name: "Réseaux sociaux",
  description: "Instagram, TikTok, WhatsApp, Discord, Snapchat, X… chacun dans son onglet, comme dans Chrome : tu vois le site tel quel, tu te connectes une fois.",
  icon: "💬",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["social"],
  category: "web",
  permissions: ["web", "apps.launch"],
  default: true,
  full: socialBrowser,
  widgets: {
    small: smallHub,
    medium: compactHub,
    large: compactHub,
  },
};

export default module;
