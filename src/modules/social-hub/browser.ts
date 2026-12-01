/**
 * Vue complète de l'app Social : un mini navigateur façon Chrome.
 *
 * - Barre d'onglets en haut : un onglet par réseau (logo + nom, × au survol,
 *   « + » pour en ouvrir un autre, glisser pour réordonner).
 * - Sous la barre, le site lui-même occupe toute la place. Chaque onglet a sa
 *   propre page web, gardée en mémoire : passer de l'un à l'autre est
 *   instantané et chacun garde sa connexion, sa conversation ouverte, etc.
 * - Pastille de messages non lus lue dans le titre de la page (« (3) WhatsApp »).
 */

import type { ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { mountWebPane, type WebPane } from "../../shared/webpane";
import { badgeLogo, DEFAULT_TABS, network, NETWORKS, unreadFromTitle, type Network } from "./networks";
import "./social.css";

export const ico = (d: string, s = 16) =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

export const ICONS = {
  back: "M19 12H5M11 6l-6 6l6 6",
  fwd: "M5 12h14M13 6l6 6l-6 6",
  reload: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  home: "M4 11l8-7l8 7M6 9.5V20h4.5v-5.5h3V20H18V9.5",
  phone: "M8.5 2.5h7a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2M11 18.5h2",
  ext: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  lock: "M7 11h10v9H7zM9 11V8a3 3 0 0 1 6 0v3",
  plus: "M12 5v14M5 12h14",
  close: "M7 7l10 10M17 7L7 17",
  expand: "M4 14v6h6M20 10V4h-6M4 20l6.5-6.5M20 4l-6.5 6.5",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
};

/** Clé de l'onglet « Nouvel onglet » (pas enregistré). */
const NEW = "new";

/** Onglets ouverts (partagés entre la vue complète et les widgets). */
export function savedTabs(ctx: ModuleContext): string[] {
  const legacy = ctx.storage.get<string[] | null>("services.full", null);
  const ids = ctx.storage.get<string[]>("tabs", legacy ?? DEFAULT_TABS);
  return ids.filter((id, i) => network(id) && ids.indexOf(id) === i);
}

/** Adresse lisible, comme dans la barre d'adresse de Chrome. */
const prettyUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

function normalizeUrl(input: string): string {
  const t = input.trim();
  if (/^https?:\/\//i.test(t)) return t;
  if (/^[^\s]+\.[^\s]{2,}/.test(t)) return `https://${t}`;
  return `https://duckduckgo.com/?q=${encodeURIComponent(t)}`;
}

export interface View { el: HTMLElement; pane: WebPane; mobile: boolean }

/**
 * Crée (ou recrée si la version a changé) la page d'un réseau dans `host`.
 * Elle reste masquée tant que son élément est caché (`hidden`).
 */
export function ensureView(
  views: Map<string, View>, host: HTMLElement, ctx: ModuleContext,
  n: Network, mobile: boolean, paneId: string,
): View {
  let v = views.get(n.id);
  if (v && v.mobile !== mobile) {
    v.pane.close();
    v.el.remove();
    views.delete(n.id);
    v = undefined;
  }
  if (!v) {
    const el = document.createElement("div");
    el.className = `sb-view${mobile ? " mobile" : ""}`;
    el.dataset.net = n.id;
    el.hidden = true;
    el.innerHTML = `<div class="sb-pane"><div class="sb-splash">${badgeLogo(n, 44)}<span>${esc(n.name)}</span></div></div>`;
    host.appendChild(el);
    const pane = mountWebPane(el.querySelector<HTMLElement>(".sb-pane")!, ctx, {
      id: paneId,
      url: (mobile && n.mobileUrl) || n.url,
      mobile,
    });
    v = { el, pane, mobile };
    views.set(n.id, v);
  }
  return v;
}

/** Fait suivre les pages web tout de suite (au lieu d'attendre leur minuterie). */
export const nudgePanes = () => requestAnimationFrame(() => document.dispatchEvent(new Event("scroll")));

export function socialBrowser(el: HTMLElement, ctx: ModuleContext) {
  let tabs = savedTabs(ctx);
  let hasNew = tabs.length === 0;
  const remembered = ctx.storage.get<string>("active", ctx.storage.get<string>("active.full", ""));
  let active = tabs.includes(remembered) ? remembered : tabs[0] ?? NEW;
  const mobilePref = ctx.storage.get<Record<string, boolean>>("mobile", {});
  const views = new Map<string, View>();
  const titles = new Map<string, string>();
  let alive = true;

  el.classList.add("sb-page");
  el.innerHTML = `<div class="sb">
    <div class="sb-strip">
      <div class="sb-tabs" role="tablist"></div>
      <button class="sb-new" title="Nouvel onglet">${ico(ICONS.plus, 17)}</button>
      <span class="sb-fill"></span>
    </div>
    <div class="sb-toolbar">
      <button class="sb-btn" data-a="back" title="Page précédente">${ico(ICONS.back)}</button>
      <button class="sb-btn" data-a="fwd" title="Page suivante">${ico(ICONS.fwd)}</button>
      <button class="sb-btn" data-a="reload" title="Actualiser">${ico(ICONS.reload)}</button>
      <button class="sb-btn" data-a="home" title="Accueil du réseau">${ico(ICONS.home)}</button>
      <label class="sb-omni"><span class="sb-omni-ic">${ico(ICONS.lock, 13)}</span><input spellcheck="false" autocomplete="off" placeholder="Choisis un réseau ci-dessous" /></label>
      <button class="sb-btn sb-mobile" data-a="mobile" title="Afficher le site comme sur l'iPhone" aria-pressed="false">${ico(ICONS.phone)}<span>Version mobile</span></button>
      <button class="sb-btn" data-a="external" title="Ouvrir dans le navigateur">${ico(ICONS.ext)}</button>
    </div>
    <div class="sb-views"><div class="sb-view sb-newtab" hidden></div></div>
  </div>`;

  const tabsEl = el.querySelector<HTMLElement>(".sb-tabs")!;
  const viewsEl = el.querySelector<HTMLElement>(".sb-views")!;
  const newTabEl = el.querySelector<HTMLElement>(".sb-newtab")!;
  const omni = el.querySelector<HTMLInputElement>(".sb-omni input")!;
  const mobileBtn = el.querySelector<HTMLButtonElement>(".sb-mobile")!;

  const save = () => ctx.storage.set("tabs", tabs);
  const isMobile = (n: Network) => !!(n.mobileToggle && mobilePref[n.id]);
  const current = () => (active === NEW ? undefined : views.get(active));
  /** Une page par réseau et par version (ordinateur / mobile). */
  const paneId = (n: Network) => `sb-${n.id}${isMobile(n) ? "-m" : ""}`;

  // ---------- Barre d'onglets ----------

  function tabHtml(key: string): string {
    const on = key === active ? " active" : "";
    if (key === NEW) {
      return `<div class="sb-tab${on}" data-key="${NEW}" role="tab" aria-selected="${!!on}" title="Nouvel onglet">
        <i class="sb-curve l"></i><i class="sb-curve r"></i>
        <span class="sb-favwrap"><span class="sb-fav newtab">${ico(ICONS.grid, 12)}</span></span>
        <span class="sb-title">Nouvel onglet</span>
        <button class="sb-close" title="Fermer l'onglet">${ico(ICONS.close, 12)}</button>
      </div>`;
    }
    const n = network(key)!;
    const title = titles.get(key);
    const unread = unreadFromTitle(title);
    return `<div class="sb-tab${on}" data-key="${n.id}" role="tab" aria-selected="${!!on}" title="${esc(title || n.name)}">
      <i class="sb-curve l"></i><i class="sb-curve r"></i>
      <span class="sb-favwrap">${badgeLogo(n, 16)}${unread ? `<span class="sb-badge">${esc(unread)}</span>` : ""}</span>
      <span class="sb-title">${esc(n.name)}</span>
      <button class="sb-close" title="Fermer l'onglet">${ico(ICONS.close, 12)}</button>
    </div>`;
  }

  function drawTabs() {
    const keys = [...tabs, ...(hasNew ? [NEW] : [])];
    tabsEl.style.setProperty("--n", String(keys.length));
    tabsEl.innerHTML = keys.map(tabHtml).join("");
    tabsEl.querySelectorAll<HTMLElement>(".sb-tab").forEach(bindTab);
  }

  function bindTab(t: HTMLElement) {
    const key = t.dataset.key!;
    const close = t.querySelector<HTMLElement>(".sb-close")!;
    close.onpointerdown = (e) => e.stopPropagation();
    close.onclick = (e) => {
      e.stopPropagation();
      closeTab(key);
    };
    t.onauxclick = (e) => {
      if (e.button === 1) closeTab(key);
    };
    t.onpointerdown = (e) => {
      if (e.button !== 0) return;
      activate(key);
      dragTab(t, e);
    };
  }

  /** Glisser un onglet pour le déplacer (comme dans Chrome). */
  function dragTab(t: HTMLElement, down: PointerEvent) {
    let dragging = false;
    // Écoute sur la fenêtre : déplacer l'onglet dans le DOM ferait perdre
    // une capture du pointeur.
    const move = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      if (!dragging && Math.abs(e.clientX - down.clientX) < 6) return;
      dragging = true;
      t.classList.add("dragging");
      const others = [...tabsEl.querySelectorAll<HTMLElement>(".sb-tab")].filter((x) => x !== t);
      const before = others.find((x) => {
        const r = x.getBoundingClientRect();
        return e.clientX < r.left + r.width / 2;
      });
      if (before) {
        if (t.nextElementSibling !== before) tabsEl.insertBefore(t, before);
      } else if (tabsEl.lastElementChild !== t) {
        tabsEl.appendChild(t);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (!dragging) return;
      t.classList.remove("dragging");
      const order = [...tabsEl.querySelectorAll<HTMLElement>(".sb-tab")].map((x) => x.dataset.key!);
      tabs = order.filter((k) => k !== NEW);
      save();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  // ---------- Onglets ----------

  function activate(key: string) {
    active = key;
    if (key !== NEW) ctx.storage.set("active", key);
    tabsEl.querySelectorAll<HTMLElement>(".sb-tab").forEach((t) => {
      const on = t.dataset.key === key;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", String(on));
    });
    const n = network(key);
    if (n) ensureView(views, viewsEl, ctx, n, isMobile(n), paneId(n));
    else drawNewTab();
    newTabEl.hidden = key !== NEW;
    views.forEach((v, id) => (v.el.hidden = id !== key));
    updateToolbar();
    nudgePanes();
  }

  function closeTab(key: string) {
    const order = [...tabs, ...(hasNew ? [NEW] : [])];
    const idx = order.indexOf(key);
    if (key === NEW) hasNew = false;
    else {
      const v = views.get(key);
      v?.pane.close();
      v?.el.remove();
      views.delete(key);
      titles.delete(key);
      tabs = tabs.filter((k) => k !== key);
      save();
    }
    const rest = [...tabs, ...(hasNew ? [NEW] : [])];
    if (!rest.length) {
      hasNew = true;
      rest.push(NEW);
    }
    drawTabs();
    if (key === active || !rest.includes(active)) activate(rest[Math.min(idx, rest.length - 1)]);
  }

  function openNewTab() {
    hasNew = true;
    drawTabs();
    activate(NEW);
  }

  function openNetwork(id: string) {
    if (!tabs.includes(id)) {
      tabs.push(id);
      save();
    }
    hasNew = false;
    drawTabs();
    activate(id);
  }

  /** Page « Nouvel onglet » : la grille des réseaux. */
  function drawNewTab() {
    newTabEl.innerHTML = `<div class="sb-nt">
      <h2>Nouvel onglet</h2>
      <p class="sub">Choisis un réseau. Tu te connectes une seule fois, ta connexion est gardée.</p>
      <div class="sb-grid">${NETWORKS.map((n) => `<button class="sb-tile${tabs.includes(n.id) ? " open" : ""}" data-net="${n.id}">
        ${badgeLogo(n, 46)}<span>${esc(n.name)}</span>${tabs.includes(n.id) ? `<small>Déjà ouvert</small>` : ""}
      </button>`).join("")}</div>
    </div>`;
    newTabEl.querySelectorAll<HTMLElement>("[data-net]").forEach((b) => (b.onclick = () => openNetwork(b.dataset.net!)));
  }

  // ---------- Barre d'outils ----------

  function updateToolbar() {
    const n = network(active);
    el.querySelectorAll<HTMLButtonElement>(".sb-toolbar .sb-btn").forEach((b) => (b.disabled = !n));
    omni.disabled = !n;
    if (document.activeElement !== omni) omni.value = n ? prettyUrl((isMobile(n) && n.mobileUrl) || n.url) : "";
    mobileBtn.hidden = !n?.mobileToggle;
    mobileBtn.setAttribute("aria-pressed", String(!!(n && isMobile(n))));
    mobileBtn.classList.toggle("on", !!(n && isMobile(n)));
  }

  async function run(a: string) {
    const n = network(active);
    const v = current();
    if (!n || !v) return;
    switch (a) {
      case "back": return v.pane.back();
      case "fwd": return ctx.invoke("web_forward", { id: v.pane.id });
      case "reload": return v.pane.reload();
      case "home": return v.pane.navigate((v.mobile && n.mobileUrl) || n.url);
      case "external": {
        const u = (await v.pane.currentUrl().catch(() => null)) ?? n.url;
        return ctx.invoke("open_url", { url: u });
      }
      case "mobile": {
        mobilePref[n.id] = !mobilePref[n.id];
        ctx.storage.set("mobile", mobilePref);
        activate(n.id);
        ctx.toast(mobilePref[n.id] ? `${n.name} : version mobile` : `${n.name} : version ordinateur`);
      }
    }
  }

  el.querySelectorAll<HTMLElement>(".sb-toolbar [data-a]").forEach((b) => {
    b.onclick = () => run(b.dataset.a!).catch((e) => ctx.toast(String(e), true));
  });
  el.querySelector<HTMLElement>(".sb-new")!.onclick = openNewTab;
  el.querySelector<HTMLElement>(".sb-fill")!.ondblclick = openNewTab;
  omni.onfocus = () => omni.select();
  omni.onkeydown = (e) => {
    if (e.key === "Enter" && omni.value.trim()) {
      current()?.pane.navigate(normalizeUrl(omni.value)).catch((err) => ctx.toast(String(err), true));
      omni.blur();
    } else if (e.key === "Escape") {
      omni.blur();
      updateToolbar();
    }
  };

  // ---------- Suivi : adresse et non-lus ----------

  const urlTimer = setInterval(async () => {
    const v = current();
    if (!alive || !v || document.activeElement === omni) return;
    const u = await v.pane.currentUrl().catch(() => null);
    if (u && document.activeElement !== omni && current() === v) omni.value = prettyUrl(u);
  }, 1000);

  async function pollTitles() {
    let changed = false;
    // Toutes les pages déjà ouvertes, même si elles n'ont pas encore été
    // réaffichées depuis le retour dans l'app.
    await Promise.all(tabs.map(async (id) => {
      const t = await ctx.invoke<string | null>("web_title", { id: paneId(network(id)!) }).catch(() => null);
      if (t && titles.get(id) !== t) {
        titles.set(id, t);
        changed = true;
      }
    }));
    if (!changed || !alive) return;
    tabsEl.querySelectorAll<HTMLElement>(".sb-tab").forEach((t) => {
      const n = network(t.dataset.key!);
      if (!n) return;
      const title = titles.get(n.id);
      t.title = title || n.name;
      const u = unreadFromTitle(title);
      const wrap = t.querySelector(".sb-favwrap")!;
      let b = wrap.querySelector<HTMLElement>(".sb-badge");
      if (!u) return b?.remove();
      if (!b) {
        b = document.createElement("span");
        b.className = "sb-badge";
        wrap.appendChild(b);
      }
      b.textContent = u;
    });
  }
  const titleTimer = setInterval(pollTitles, 2500);

  drawTabs();
  activate(active);
  setTimeout(pollTitles, 600);

  return () => {
    alive = false;
    clearInterval(urlTimer);
    clearInterval(titleTimer);
    views.forEach((v) => v.pane.detach());
    el.classList.remove("sb-page");
  };
}
