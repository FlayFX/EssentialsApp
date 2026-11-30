/**
 * Messages & réseaux : Discord, WhatsApp, Instagram et TikTok dans un seul
 * module, avec un onglet par service. Chaque service garde sa propre page
 * (et sa connexion) : passer de l'un à l'autre est instantané.
 */

import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, modal } from "../../core/ui";
import { mountWebPane, type WebPane } from "../../shared/webpane";

interface Service { id: string; name: string; url: string; color: string; mobile: boolean; svg: string }

const p = (d: string) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

const SERVICES: Service[] = [
  { id: "discord", name: "Discord", url: "https://discord.com/app", color: "#5865f2", mobile: false,
    svg: p("M8 7.5c2.6-.8 5.4-.8 8 0M7 16.5c3.2 1.2 6.8 1.2 10 0M8.5 4.5L7.5 6C5.2 6.7 4 8 4 8c-1 3-1.3 6.2-.5 9.5c1.5 1.3 3 2 4.5 2.5l1-1.8M15.5 4.5l1 1.5c2.3.7 3.5 2 3.5 2c1 3 1.3 6.2.5 9.5c-1.5 1.3-3 2-4.5 2.5l-1-1.8M9 13a1 1 0 1 0 0-.01M15 13a1 1 0 1 0 0-.01") },
  { id: "whatsapp", name: "WhatsApp", url: "https://web.whatsapp.com", color: "#25d366", mobile: false,
    svg: p("M3.5 20.5l1.3-4.2A8.5 8.5 0 1 1 8 19.3zM9 8.5c0 3.5 2.5 6.5 6.5 6.5l1-1.5l-2-1l-1 1c-1.2-.5-2.5-1.8-3-3l1-1l-1-2z") },
  { id: "instagram", name: "Instagram", url: "https://www.instagram.com/direct/inbox/", color: "#e1306c", mobile: true,
    svg: p("M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M17.5 6.5v.01") },
  { id: "tiktok", name: "TikTok", url: "https://www.tiktok.com", color: "#fe2c55", mobile: true,
    svg: p("M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5M14 3c.5 2.5 2.5 4.5 5 4.5") },
  { id: "messenger", name: "Messenger", url: "https://www.messenger.com", color: "#0084ff", mobile: false,
    svg: p("M12 3c5 0 9 3.7 9 8.3s-4 8.2-9 8.2c-1 0-2-.1-2.8-.4L5 21v-3.6A8 8 0 0 1 3 11.3C3 6.7 7 3 12 3M7.5 13.5l3-3l2.5 2l3.5-3l-3 3l-2.5-2z") },
  { id: "telegram", name: "Telegram", url: "https://web.telegram.org/a/", color: "#27a7e7", mobile: false,
    svg: p("M21 4L3 11l6 2l2 6l3-4l5 4zM9 13l9-7") },
  { id: "snapchat", name: "Snapchat", url: "https://web.snapchat.com", color: "#fffc00", mobile: false,
    svg: p("M12 3c3 0 5 2.2 5 5v3l2 .5l-1.5 1.5c.5 1.5 2 2.5 3.5 3c-1 1-2.5.5-3 1.5s-1 1.5-2 1.5s-2 1-4 1s-3-1-4-1s-1.5-.5-2-1.5s-2-.5-3-1.5c1.5-.5 3-1.5 3.5-3L4 11.5L6 11V8c0-2.8 2-5 6-5") },
  { id: "x", name: "X", url: "https://x.com", color: "#111111", mobile: true, svg: p("M4 4l16 16M20 4L4 20") },
];
const DEFAULT = ["discord", "whatsapp", "instagram", "tiktok"];

function hub(el: HTMLElement, ctx: ModuleContext, compact: boolean) {
  const listKey = `services.${ctx.instanceId}`;
  const activeKey = `active.${ctx.instanceId}`;
  const enabled = () => {
    const ids = ctx.storage.get<string[]>(listKey, DEFAULT);
    return SERVICES.filter((s) => ids.includes(s.id));
  };
  let pane: WebPane | null = null;
  let current = "";

  const show = (id: string) => {
    const s = SERVICES.find((x) => x.id === id) ?? enabled()[0];
    if (!s) return;
    current = s.id;
    ctx.storage.set(activeKey, s.id);
    el.querySelectorAll<HTMLElement>("[data-svc]").forEach((b) => b.classList.toggle("on", b.dataset.svc === s.id));
    pane?.detach();
    const body = el.querySelector<HTMLElement>(".hub-body")!;
    body.innerHTML = "";
    pane = mountWebPane(body, ctx, { id: `hub-${s.id}-${ctx.instanceId}`, url: s.url, mobile: compact && s.mobile });
  };

  const draw = () => {
    const list = enabled();
    el.innerHTML = `<div class="hub ${compact ? "compact" : ""}">
      <div class="hub-tabs" role="tablist">${list
        .map((s) => `<button class="hub-tab" role="tab" data-svc="${s.id}" style="--brand:${s.color}" title="${esc(s.name)}">${s.svg}${compact ? "" : `<span>${esc(s.name)}</span>`}</button>`)
        .join("")}
        <span class="grow"></span>
        <button class="icon-btn" data-a="reload" title="Actualiser">⟳</button>
        <button class="icon-btn" data-a="external" title="Ouvrir dans le navigateur">↗</button>
        <button class="icon-btn" data-a="choose" title="Choisir les services">⚙</button>
      </div>
      <div class="hub-body"></div>
    </div>`;
    el.querySelectorAll<HTMLElement>("[data-svc]").forEach((b) => (b.onclick = () => b.dataset.svc !== current && show(b.dataset.svc!)));
    el.querySelector<HTMLElement>('[data-a="reload"]')!.onclick = () => pane?.reload().catch(() => {});
    el.querySelector<HTMLElement>('[data-a="external"]')!.onclick = async () => {
      const u = (await pane?.currentUrl().catch(() => null)) ?? SERVICES.find((s) => s.id === current)?.url;
      if (u) ctx.invoke("open_url", { url: u }).catch((e) => ctx.toast(String(e), true));
    };
    el.querySelector<HTMLElement>('[data-a="choose"]')!.onclick = choose;
    if (!list.length) {
      el.querySelector(".hub-body")!.innerHTML = `<p class="muted">Aucun service choisi : clique sur ⚙.</p>`;
      return;
    }
    show(list.some((s) => s.id === ctx.storage.get(activeKey, "")) ? ctx.storage.get(activeKey, "") : list[0].id);
  };

  const choose = () => {
    const ids = new Set(ctx.storage.get<string[]>(listKey, DEFAULT));
    const { el: m, close } = modal(
      "Services affichés",
      `<div class="hub-choose">${SERVICES.map((s) => `<label class="check"><input type="checkbox" value="${s.id}" ${ids.has(s.id) ? "checked" : ""}/>
        <span class="hub-dot" style="background:${s.color}"></span>${esc(s.name)}</label>`).join("")}</div>
      <p class="sub">Tu te connectes une fois dans chaque service, la connexion est gardée.</p>
      <div class="row"><span class="grow"></span><button class="btn" id="ok">Valider</button></div>`,
    );
    m.querySelector<HTMLElement>("#ok")!.onclick = () => {
      ctx.storage.set(listKey, [...m.querySelectorAll<HTMLInputElement>("input:checked")].map((i) => i.value));
      close();
      draw();
    };
  };

  draw();
  return () => pane?.detach();
}

const module: EssentialsModule = {
  id: "social-hub",
  name: "Messages & réseaux",
  description: "Discord, WhatsApp, Instagram et TikTok dans un seul module, un onglet par service (Messenger, Telegram, Snapchat, X en option).",
  icon: "💬",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["social"],
  category: "web",
  permissions: ["web", "apps.launch"],
  default: true,
  full: (el, ctx) => hub(el, ctx, false),
  widgets: {
    small: (el, ctx) => {
      el.innerHTML = `<div class="hub-mini">${SERVICES.filter((s) => DEFAULT.includes(s.id))
        .map((s) => `<button style="--brand:${s.color}" data-svc="${s.id}" title="${esc(s.name)}">${s.svg}</button>`).join("")}</div>`;
      el.querySelectorAll<HTMLElement>("[data-svc]").forEach((b) => {
        b.onclick = () => (ctx.storage.set("active.full", b.dataset.svc!), ctx.openModule("social-hub"));
      });
    },
    medium: (el, ctx) => hub(el, ctx, true),
    large: (el, ctx) => hub(el, ctx, true),
  },
};

export default module;
