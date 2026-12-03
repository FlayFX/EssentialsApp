/**
 * YouTube : une app dédiée, plus agréable que youtube.com ouvert tel quel.
 *
 * - Accueil : recherche, raccourcis vers tes recommandations, abonnements,
 *   historique, « plus tard »… (ouverts dans la page YouTube intégrée, où
 *   tu restes connecté), « Reprendre » (vidéos ouvertes ici) et tendances
 *   du pays avec ta clé YouTube Data API.
 * - Lecteur : la page YouTube intégrée avec retour, actualiser, adresse,
 *   ouverture dans le navigateur, et un mini lecteur qui garde la vidéo
 *   dans un coin pendant que tu parcours l'accueil.
 *
 * CPU au repos : aucune minuterie sur l'accueil ; l'adresse n'est suivie
 * (toutes les 1,5 s) que pendant la lecture, fenêtre visible, hors mode jeu.
 */

import { listen } from "@tauri-apps/api/event";
import { isGaming } from "../../core/gamemode";
import { icon } from "../../core/icons";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, modal } from "../../core/ui";
import { mountWebPane, type WebPane } from "../../shared/webpane";
import {
  CATEGORIES, HOME, SHORTCUTS, addressToUrl, ago, apiKey, cleanTitle, clearCache, country, countryName, fmtViews, forget, inCountry,
  isYoutube, opensInBrowser, peekTrending, recents, remember, rememberSearch, searchUrl, searches, testKey, thumbOf, trending,
  videoIdOf, watchUrl, type Recent, type Shortcut, type Video,
} from "./api";
import "./style.css";

const PANE_ID = "youtube-main";
/** Dernière adresse ouverte dans la page intégrée (survit au changement d'onglet). */
let lastNav = "";

const glyph = (d: string, size = 22) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

const CONSOLE_URL = "https://console.cloud.google.com/apis/library/youtube.googleapis.com";

// ---------- Morceaux d'interface ----------

function tile(s: Shortcut, big = false): string {
  return `<button class="yt-tile ${big ? "big" : ""}" data-url="${esc(s.url)}" data-name="${esc(s.title)}">
    <span class="yt-tile-ico">${big ? icon("youtube", 30) : glyph(s.icon)}</span>
    <span class="yt-tile-text"><strong>${esc(s.title)}</strong><small>${esc(s.sub)}</small></span>
    ${big ? `<span class="yt-tile-go">Ouvrir ${icon("chevr", 16)}</span>` : ""}
  </button>`;
}

function videoCard(v: Video, rank?: number): string {
  const meta = [fmtViews(v.views), ago(v.published)].filter(Boolean).join(" · ");
  return `<button class="yt-card" data-video="${esc(v.id)}" title="${esc(v.title)}">
    <span class="yt-thumb">
      <img src="${esc(v.thumb)}" alt="" loading="lazy" draggable="false" referrerpolicy="no-referrer"/>
      <span class="yt-thumb-fallback">${icon("youtube", 34)}</span>
      ${rank ? `<span class="yt-rank">N° ${rank}</span>` : ""}
      ${v.duration ? `<span class="yt-dur">${esc(v.duration)}</span>` : ""}
    </span>
    <span class="yt-card-title">${esc(v.title)}</span>
    <span class="yt-card-sub">${esc(v.channel)}</span>
    ${meta ? `<span class="yt-card-meta">${esc(meta)}</span>` : ""}
  </button>`;
}

function recentCard(r: Recent): string {
  return `<div class="yt-recent">
    <button class="yt-card" data-video="${esc(r.id)}" title="${esc(r.title || "Vidéo YouTube")}">
      <span class="yt-thumb">
        <img src="${esc(r.thumb || thumbOf(r.id))}" alt="" loading="lazy" draggable="false" referrerpolicy="no-referrer"/>
        <span class="yt-thumb-fallback">${icon("youtube", 34)}</span>
        <span class="yt-resume">${icon("play", 14)} Reprendre</span>
      </span>
      <span class="yt-card-title">${esc(r.title || "Vidéo YouTube")}</span>
      <span class="yt-card-meta">Ouverte ${esc(ago(r.at))}</span>
    </button>
    <button class="yt-recent-x" data-forget="${esc(r.id)}" aria-label="Retirer « ${esc(r.title || "cette vidéo")} » de la liste">${icon("close", 14)}</button>
  </div>`;
}

const skeletons = (n: number) =>
  Array.from({ length: n }, () => `<div class="yt-card yt-skel" aria-hidden="true"><span class="yt-thumb"></span><span class="yt-sk-line"></span><span class="yt-sk-line short"></span></div>`).join("");

// ---------- Vue complète ----------

function full(el: HTMLElement, ctx: ModuleContext) {
  let alive = true;
  let pane: WebPane | null = null;
  let mode: "home" | "watch" | "mini" = "home";
  let cat = ctx.storage.get<string>("category", "");
  let showAll = false;
  let urlTimer = 0;
  let lastSeen = "";
  const cc = country(ctx);

  el.innerHTML = `<div class="yt">
    <div class="yt-home"></div>
    <div class="yt-watch" hidden>
      <div class="yt-bar">
        <button class="yt-pill" data-w="home" title="Revenir à l'accueil YouTube">${icon("chevl", 18)}<span>Accueil</span></button>
        <span class="yt-bar-group">
          <button class="yt-ibtn" data-w="back" aria-label="Page précédente">${icon("chevl", 18)}</button>
          <button class="yt-ibtn" data-w="fwd" aria-label="Page suivante">${icon("chevr", 18)}</button>
          <button class="yt-ibtn" data-w="reload" aria-label="Actualiser">${icon("refresh", 18)}</button>
        </span>
        <form class="yt-address" data-w-form>
          <span class="yt-address-ico">${icon("lock", 15)}</span>
          <input name="addr" spellcheck="false" autocomplete="off" aria-label="Adresse ou recherche YouTube" placeholder="Adresse ou recherche YouTube"/>
        </form>
        <button class="yt-pill" data-w="mini" title="Garder la vidéo dans un coin et revenir à l'accueil">${icon("pip", 18)}<span>Mini lecteur</span></button>
        <button class="yt-pill" data-w="external" title="Ouvrir cette page dans ton navigateur">${icon("external", 17)}<span>Navigateur</span></button>
      </div>
      <div class="yt-minibar">
        <span class="yt-minibar-title">YouTube</span>
        <button class="yt-ibtn" data-w="expand" aria-label="Agrandir le lecteur">${icon("expand", 16)}</button>
        <button class="yt-ibtn" data-w="close" aria-label="Fermer le mini lecteur">${icon("close", 16)}</button>
      </div>
      <div class="yt-stage"><div class="yt-screen"></div></div>
    </div>
  </div>`;

  const root = el.querySelector<HTMLElement>(".yt")!;
  const home = root.querySelector<HTMLElement>(".yt-home")!;
  const watch = root.querySelector<HTMLElement>(".yt-watch")!;
  const screen = root.querySelector<HTMLElement>(".yt-screen")!;
  const addr = root.querySelector<HTMLInputElement>('[name="addr"]')!;
  const miniTitle = root.querySelector<HTMLElement>(".yt-minibar-title")!;

  // ---------- Accueil ----------

  function renderHome() {
    const browser = opensInBrowser(ctx);
    const hist = searches(ctx);
    home.innerHTML = `
      <header class="yt-head">
        <div class="yt-brand">
          <span class="yt-brand-ico">${icon("youtube", 28)}</span>
          <div><h1>Qu'est-ce que tu regardes ?</h1><p>Connecté à ton compte YouTube, sans quitter l'app.</p></div>
        </div>
        <div class="yt-head-actions">
          <div class="yt-seg" role="group" aria-label="Où ouvrir les vidéos">
            <span class="yt-seg-lbl">Ouvrir dans</span>
            <button data-open-in="app" aria-pressed="${!browser}" class="${browser ? "" : "on"}">l'app</button>
            <button data-open-in="browser" aria-pressed="${browser}" class="${browser ? "on" : ""}">le navigateur</button>
          </div>
          <button class="yt-ibtn big" data-a="settings" aria-label="Réglages de YouTube" title="Réglages">${icon("settings", 20)}</button>
        </div>
      </header>
      <form class="yt-search" role="search">
        <span class="yt-search-ico">${icon("search", 20)}</span>
        <input type="search" name="q" placeholder="Rechercher une vidéo, une chaîne, une musique…" aria-label="Rechercher sur YouTube" autocomplete="off"/>
        <kbd title="Raccourci">/</kbd>
        <button class="btn" type="submit">Rechercher</button>
      </form>
      ${hist.length ? `<div class="yt-searches" aria-label="Recherches récentes">${hist.map((q) => `<button class="chip" data-q="${esc(q)}">${icon("recent", 14)}${esc(q)}</button>`).join("")}
        <button class="yt-link" data-a="clear-searches">Effacer</button></div>` : ""}
      <section class="yt-tiles" aria-label="Raccourcis YouTube">
        ${tile(SHORTCUTS[0], true)}${SHORTCUTS.slice(1).map((s) => tile(s)).join("")}
      </section>
      <section class="yt-sec" data-sec="recent"></section>
      <section class="yt-sec" data-sec="trend"></section>
      <p class="yt-foot">Tes recommandations, abonnements et playlists s'affichent dans la page YouTube intégrée : connecte-toi une fois, la connexion est gardée.
        Les tendances viennent de YouTube Data API, avec ta clé. YouTube est une marque de Google : cette app ouvre simplement son site.</p>`;
    renderRecent();
    renderTrend();
  }

  function renderRecent() {
    const sec = home.querySelector<HTMLElement>('[data-sec="recent"]');
    if (!sec) return;
    const list = recents(ctx);
    sec.innerHTML = `<div class="yt-sec-head"><h2>Reprendre</h2><span class="yt-sec-sub">Les vidéos ouvertes dans l'app</span><span class="grow"></span>
      ${list.length ? `<button class="yt-link" data-a="clear-recent">Tout effacer</button>` : ""}</div>
      ${list.length ? `<div class="yt-row">${list.map(recentCard).join("")}</div>`
        : `<div class="yt-empty">
            <span class="yt-empty-ico">${icon("recent", 26)}</span>
            <div><strong>Rien à reprendre pour l'instant</strong><p>Les vidéos que tu regardes ici apparaîtront ici, pour les relancer en un clic. Ton historique complet est dans <button class="yt-link" data-url="https://www.youtube.com/feed/history" data-name="Historique">Historique</button>.</p></div>
          </div>`}`;
  }

  async function renderTrend(force = false) {
    const sec = home.querySelector<HTMLElement>('[data-sec="trend"]');
    if (!sec) return;
    const key = apiKey(ctx);
    const head = (extra = "") => `<div class="yt-sec-head"><h2>Tendances ${esc(inCountry(cc))}</h2>${extra}</div>`;
    if (!key) {
      sec.innerHTML = `${head()}
        <div class="yt-cta">
          <div class="yt-cta-art" aria-hidden="true">${icon("youtube", 54)}<span>Tendances</span></div>
          <div class="yt-cta-text">
            <h3>Ajoute ta clé YouTube gratuite pour voir les vidéos qui cartonnent ${esc(inCountry(cc))}</h3>
            <p>YouTube ne publie pas cette liste sans clé. Ça prend 2 minutes, c'est gratuit et la clé reste sur ton PC.</p>
            <ol>
              <li><b>1</b><span>Ouvre la console Google Cloud et crée un projet (le nom n'a pas d'importance).</span></li>
              <li><b>2</b><span>Active <strong>YouTube Data API v3</strong> pour ce projet.</span></li>
              <li><b>3</b><span>Dans <strong>Identifiants</strong>, choisis « Créer des identifiants », puis « Clé API », et colle-la ici.</span></li>
            </ol>
            <div class="yt-cta-btns"><button class="btn" data-a="settings">Ajouter ma clé</button><button class="btn secondary" data-a="console">${icon("external", 16)} Ouvrir la console</button></div>
          </div>
        </div>`;
      return;
    }
    const chips = `<div class="yt-cats" role="tablist" aria-label="Catégories">${CATEGORIES.map((c) => `<button class="chip ${c.id === cat ? "on" : ""}" role="tab" aria-selected="${c.id === cat}" data-cat="${c.id}">${esc(c.label)}</button>`).join("")}</div>`;
    const refresh = `<span class="grow"></span><button class="yt-ibtn" data-a="refresh" aria-label="Actualiser les tendances" title="Actualiser">${icon("refresh", 18)}</button>`;
    const cached = peekTrending(ctx, cat);
    if (!cached || force) sec.innerHTML = `${head(refresh)}${chips}<div class="yt-grid" aria-busy="true">${skeletons(8)}</div>`;
    const want = cat;
    try {
      const list = await trending(ctx, want, force);
      if (!alive || want !== cat) return;
      const shown = showAll ? list : list.slice(0, 12);
      sec.innerHTML = `${head(refresh)}${chips}
        ${list.length ? `<div class="yt-grid">${shown.map((v, i) => videoCard(v, i + 1)).join("")}</div>
          ${list.length > 12 ? `<div class="yt-more"><button class="btn secondary" data-a="more">${showAll ? "Afficher moins" : `Afficher les ${list.length} vidéos`}</button></div>` : ""}`
        : `<div class="yt-empty"><span class="yt-empty-ico">${icon("youtube", 26)}</span><div><strong>Rien dans cette catégorie pour l'instant</strong><p>Choisis une autre catégorie ou reviens plus tard.</p></div></div>`}`;
      sec.querySelectorAll("img").forEach((img) => img.addEventListener("error", () => img.closest(".yt-thumb")?.classList.add("broken"), { once: true }));
      lists.set(want, list);
    } catch (e) {
      if (!alive || want !== cat) return;
      sec.innerHTML = `${head(refresh)}${chips}
        <div class="yt-error" role="alert">
          <span class="yt-empty-ico">${icon("close", 24)}</span>
          <div><strong>Les tendances n'ont pas pu être chargées</strong><p>${esc(String((e as Error)?.message ?? e))}</p>
          <div class="yt-cta-btns"><button class="btn" data-a="retry">Réessayer</button><button class="btn secondary" data-a="settings">Modifier ma clé</button></div></div>
        </div>`;
    }
  }
  const lists = new Map<string, Video[]>();

  // ---------- Lecteur ----------

  function ensurePane(url: string) {
    if (pane) return pane;
    pane = mountWebPane(screen, ctx, { id: PANE_ID, url });
    // Liens « nouvel onglet » : YouTube reste ici, le reste part dans le navigateur.
    ctx.invoke("web_popups", { id: pane.id, mode: "emit" }).catch(() => {});
    if (lastNav && lastNav !== url) pane.navigate(url).catch(() => {});
    return pane;
  }

  function setMode(m: typeof mode) {
    mode = m;
    root.classList.toggle("watching", m === "watch");
    root.classList.toggle("mini", m === "mini");
    home.hidden = m === "watch";
    watch.hidden = m === "home";
    clearInterval(urlTimer);
    if (m !== "home") urlTimer = window.setInterval(() => void syncUrl(), 1500);
  }

  /** Ouvre une adresse YouTube dans le lecteur (ou le navigateur, selon le réglage). */
  function open(url: string, forceApp = false) {
    if (!forceApp && opensInBrowser(ctx)) {
      ctx.invoke("open_url", { url }).catch((e) => ctx.toast(String(e), true));
      return;
    }
    const scroller = el.closest<HTMLElement>("#page");
    if (scroller) scroller.scrollTop = 0;
    addr.value = url;
    setMode("watch");
    const fresh = !pane;
    const p = ensurePane(url);
    if (!fresh && lastNav !== url) p.navigate(url).catch((e) => ctx.toast(String(e), true));
    lastNav = url;
    lastSeen = "";
    const id = videoIdOf(url);
    if (id) {
      const v = [...lists.values()].flat().find((x) => x.id === id);
      remember(ctx, { id, title: v?.title ?? "", channel: v?.channel, thumb: v?.thumb });
    }
  }

  /** L'adresse et le titre suivent la page (liens cliqués, vidéo suivante…). */
  async function syncUrl() {
    if (!alive || !pane || document.hidden || isGaming()) return;
    const now = await pane.currentUrl().catch(() => null);
    if (!alive || !now || now === "about:blank") return;
    if (document.activeElement !== addr) addr.value = now;
    lastNav = now;
    const id = videoIdOf(now);
    const title = cleanTitle(await ctx.invoke<string | null>("web_title", { id: pane.id }).catch(() => null));
    miniTitle.textContent = title || "YouTube";
    if (!id) return;
    const key = `${id}|${title}`;
    if (key === lastSeen) return;
    lastSeen = key;
    // Le titre de l'onglet change un peu après l'adresse : on attend qu'il ne soit plus celui de l'accueil.
    if (title && title !== "YouTube") remember(ctx, { id, title });
  }

  function closePlayer() {
    pane?.close();
    pane = null;
    lastNav = "";
    setMode("home");
    renderRecent();
  }

  root.querySelector<HTMLFormElement>("[data-w-form]")!.addEventListener("submit", (e) => {
    e.preventDefault();
    const url = addressToUrl(addr.value);
    if (!url) return;
    if (!isYoutube(url)) {
      ctx.invoke("open_url", { url }).catch((x) => ctx.toast(String(x), true));
      ctx.toast("Ce site s'ouvre dans ton navigateur");
      return;
    }
    open(url, true);
    addr.blur();
  });
  addr.addEventListener("focus", () => addr.select());

  watch.addEventListener("click", async (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>("[data-w]")?.dataset.w;
    if (!a) return;
    try {
      switch (a) {
        case "home": {
          // Une vidéo en cours continue dans le mini lecteur, comme sur YouTube.
          const now = (await pane?.currentUrl().catch(() => null)) ?? lastNav;
          if (videoIdOf(now)) setMode("mini");
          else {
            pane?.detach();
            pane = null;
            setMode("home");
          }
          renderRecent();
          return;
        }
        case "back": return await pane?.back();
        case "fwd": return await ctx.invoke("web_forward", { id: PANE_ID });
        case "reload": return await pane?.reload();
        case "mini": setMode("mini"); renderRecent(); return;
        case "expand": setMode("watch"); return;
        case "close": closePlayer(); return;
        case "external": {
          const url = (await pane?.currentUrl().catch(() => null)) || lastNav || HOME;
          await ctx.invoke("open_url", { url });
          return;
        }
      }
    } catch (err) {
      ctx.toast(String(err), true);
    }
  });

  const unlisten = listen<{ id: string; url: string }>("web-new-window", (e) => {
    if (!alive || !pane || e.payload.id !== pane.id) return;
    if (isYoutube(e.payload.url)) open(e.payload.url, true);
    else ctx.invoke("open_url", { url: e.payload.url }).catch(() => {});
  }).catch(() => () => {});

  // ---------- Clics de l'accueil ----------

  home.addEventListener("submit", (e) => {
    e.preventDefault();
    const input = home.querySelector<HTMLInputElement>('input[name="q"]')!;
    const q = input.value.trim();
    if (!q) return input.focus();
    rememberSearch(ctx, q);
    open(searchUrl(q));
    if (opensInBrowser(ctx)) renderHome();
  });

  home.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const b = t.closest<HTMLElement>("[data-url],[data-video],[data-q],[data-cat],[data-a],[data-forget],[data-open-in]");
    if (!b) return;
    const d = b.dataset;
    if (d.forget) {
      forget(ctx, d.forget);
      renderRecent();
    } else if (d.url) {
      open(d.url);
    } else if (d.video) {
      open(watchUrl(d.video));
    } else if (d.q) {
      rememberSearch(ctx, d.q);
      open(searchUrl(d.q));
    } else if (d.cat !== undefined) {
      cat = d.cat;
      showAll = false;
      ctx.storage.set("category", cat);
      renderTrend();
    } else if (d.openIn) {
      const browser = d.openIn === "browser";
      ctx.storage.set("browser", browser);
      b.parentElement?.querySelectorAll<HTMLElement>("[data-open-in]").forEach((x) => {
        x.classList.toggle("on", x === b);
        x.setAttribute("aria-pressed", String(x === b));
      });
      ctx.toast(browser ? "Les vidéos s'ouvriront dans ton navigateur" : "Les vidéos s'ouvriront dans l'app");
    } else if (d.a === "settings") settings();
    else if (d.a === "console") ctx.invoke("open_url", { url: CONSOLE_URL }).catch((x) => ctx.toast(String(x), true));
    else if (d.a === "refresh" || d.a === "retry") renderTrend(true);
    else if (d.a === "more") {
      showAll = !showAll;
      renderTrend();
    } else if (d.a === "clear-recent") {
      forget(ctx);
      renderRecent();
      ctx.toast("Liste « Reprendre » effacée");
    } else if (d.a === "clear-searches") {
      ctx.storage.set("searches", []);
      renderHome();
    }
  });

  // Vignette introuvable : un repli dessiné à la place.
  home.addEventListener("error", (e) => {
    const img = e.target as HTMLElement;
    if (img.tagName === "IMG") img.closest(".yt-thumb")?.classList.add("broken");
  }, true);

  // « / » place le curseur dans la recherche.
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "/" || mode === "watch" || !home.isConnected) return;
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || document.querySelector(".modal-backdrop")) return;
    e.preventDefault();
    home.querySelector<HTMLInputElement>('input[name="q"]')?.focus();
  };
  document.addEventListener("keydown", onKey);

  // ---------- Réglages ----------

  function settings() {
    const COUNTRIES = ["FR", "BE", "CH", "CA", "LU", "MA", "SN", "CI", "US", "GB", "DE", "ES", "IT"];
    const saved = ctx.storage.get<string>("country", "");
    const m = modal("Réglages de YouTube", `<div class="yt-form">
      <section>
        <h3>Clé YouTube Data API <span class="yt-tag ${apiKey(ctx) ? "ok" : ""}">${apiKey(ctx) ? "activée" : "facultative"}</span></h3>
        <p class="sub">Elle sert uniquement à afficher les vidéos tendance. Tes abonnements et recommandations s'affichent sans clé, dans la page YouTube où tu es connecté.</p>
        <ol class="yt-steps">
          <li>Ouvre la <button class="yt-link" data-open="https://console.cloud.google.com/projectcreate">console Google Cloud</button> et crée un projet.</li>
          <li>Active <button class="yt-link" data-open="${CONSOLE_URL}">YouTube Data API v3</button>.</li>
          <li>Identifiants, puis « Créer des identifiants » et « Clé API ». Colle-la ici.</li>
        </ol>
        <input class="input" name="key" placeholder="Clé API (commence par AIza…)" value="${esc(apiKey(ctx))}" autocomplete="off" spellcheck="false" aria-label="Clé YouTube Data API"/>
      </section>
      <section class="yt-form-row">
        <label>Pays des tendances
          <select class="input" name="country">
            <option value="">Automatique (${esc(countryName(cc))})</option>
            ${COUNTRIES.map((c) => `<option value="${c}" ${saved === c ? "selected" : ""}>${esc(countryName(c))}</option>`).join("")}
          </select>
        </label>
        <label>Ouvrir les vidéos dans
          <select class="input" name="browser">
            <option value="app" ${opensInBrowser(ctx) ? "" : "selected"}>L'app (connexion gardée)</option>
            <option value="browser" ${opensInBrowser(ctx) ? "selected" : ""}>Mon navigateur</option>
          </select>
        </label>
      </section>
      <p class="yt-form-err" role="alert" hidden></p>
      <div class="yt-form-btns">
        <button class="btn secondary" data-s="forget">Effacer « Reprendre » et les recherches</button>
        <span class="grow"></span>
        <button class="btn secondary" data-close>Annuler</button>
        <button class="btn" data-s="save">Enregistrer</button>
      </div>
    </div>`);
    const err = m.el.querySelector<HTMLElement>(".yt-form-err")!;
    m.el.addEventListener("click", async (e) => {
      const t = e.target as HTMLElement;
      const link = t.closest<HTMLElement>("[data-open]");
      if (link) return void ctx.invoke("open_url", { url: link.dataset.open }).catch((x) => ctx.toast(String(x), true));
      const s = t.closest<HTMLElement>("[data-s]")?.dataset.s;
      if (s === "forget") {
        forget(ctx);
        ctx.storage.set("searches", []);
        ctx.toast("Historique de l'app effacé");
        return;
      }
      if (s !== "save") return;
      const btn = t.closest<HTMLButtonElement>("button")!;
      const key = m.el.querySelector<HTMLInputElement>('[name="key"]')!.value.trim();
      err.hidden = true;
      if (key && key !== apiKey(ctx)) {
        btn.disabled = true;
        btn.textContent = "Vérification…";
        try {
          await testKey(ctx, key);
        } catch (x) {
          err.textContent = `Cette clé ne marche pas : ${String((x as Error)?.message ?? x)}`;
          err.hidden = false;
          btn.disabled = false;
          btn.textContent = "Enregistrer";
          return;
        }
      }
      const newCountry = m.el.querySelector<HTMLSelectElement>('[name="country"]')!.value;
      if (key !== apiKey(ctx) || newCountry !== saved) clearCache();
      ctx.storage.set("apiKey", key);
      ctx.storage.set("country", newCountry);
      ctx.storage.set("browser", m.el.querySelector<HTMLSelectElement>('[name="browser"]')!.value === "browser");
      m.close();
      ctx.toast("Réglages enregistrés");
      restart();
    });
  }

  // ---------- Démarrage ----------

  let reboot: (() => void) | void;
  const stop = () => {
    alive = false;
    clearInterval(urlTimer);
    document.removeEventListener("keydown", onKey);
    unlisten.then((u) => u());
    pane?.detach();
    pane = null;
  };
  // Pays ou clé changés : on redessine tout (le lecteur reste en mémoire).
  const restart = () => {
    stop();
    reboot = full(el, ctx);
  };

  renderHome();
  const pending = ctx.storage.get<string>("pending", "");
  if (pending) {
    ctx.storage.set("pending", "");
    open(pending, true);
  }

  return () => {
    stop();
    if (typeof reboot === "function") reboot();
  };
}

// ---------- Widgets ----------

function openFrom(ctx: ModuleContext, url: string) {
  if (opensInBrowser(ctx)) {
    ctx.invoke("open_url", { url }).catch((e) => ctx.toast(String(e), true));
    return;
  }
  ctx.storage.set("pending", url);
  ctx.openModule("youtube");
}

const SMALL = ["home", "subs", "later", "history"];

function widget(el: HTMLElement, ctx: ModuleContext, size: "small" | "medium" | "large") {
  let alive = true;
  const search = `<form class="ytw-search" role="search">${icon("search", 16)}<input type="search" name="q" placeholder="Rechercher sur YouTube" aria-label="Rechercher sur YouTube" autocomplete="off"/></form>`;
  const shortcuts = (ids?: string[]) => SHORTCUTS.filter((s) => !ids || ids.includes(s.id))
    .map((s) => `<button class="ytw-sc" data-url="${esc(s.url)}" title="${esc(s.sub)}"><span>${s.id === "home" ? icon("youtube", 20) : glyph(s.icon, 18)}</span><b>${esc(s.id === "home" ? "Accueil" : s.title)}</b></button>`).join("");

  if (size === "small") {
    const [main, ...rest] = SHORTCUTS.filter((x) => SMALL.includes(x.id));
    el.innerHTML = `<div class="ytw ytw-small">
      <button class="ytw-main" data-url="${esc(main.url)}">${icon("youtube", 26)}<b>YouTube</b><small>Tes recommandations</small></button>
      <div class="ytw-icons">${rest.map((x) => `<button class="ytw-ic" data-url="${esc(x.url)}" title="${esc(x.title)}" aria-label="${esc(x.title)}">${glyph(x.icon, 18)}</button>`).join("")}</div>
    </div>`;
  } else if (size === "medium") {
    el.innerHTML = `<div class="ytw ytw-medium">${search}<div class="ytw-scs">${shortcuts(["home", "subs", "history", "later", "shorts", "music"])}</div></div>`;
  } else {
    el.innerHTML = `<div class="ytw ytw-large">${search}<div class="ytw-list" aria-busy="true"></div></div>`;
    const list = el.querySelector<HTMLElement>(".ytw-list")!;
    const row = (id: string, title: string, sub: string, thumb: string, rank?: number) => `<button class="ytw-item" data-video="${esc(id)}" title="${esc(title)}">
      <span class="ytw-thumb"><img src="${esc(thumb)}" alt="" loading="lazy" draggable="false" referrerpolicy="no-referrer"/>${rank ? `<i>${rank}</i>` : ""}</span>
      <span class="ytw-item-text"><b>${esc(title)}</b><small>${esc(sub)}</small></span></button>`;
    const fallback = () => {
      const r = recents(ctx).slice(0, 4);
      list.removeAttribute("aria-busy");
      list.innerHTML = r.length
        ? `<div class="ytw-label">Reprendre</div>${r.map((x) => row(x.id, x.title || "Vidéo YouTube", `Ouverte ${ago(x.at)}`, x.thumb || thumbOf(x.id))).join("")}`
        : `<div class="ytw-scs">${shortcuts(["home", "subs", "history", "later"])}</div>
           <p class="ytw-hint">Ajoute ta clé YouTube dans l'app pour voir les tendances ici.</p>`;
    };
    if (!apiKey(ctx)) fallback();
    else {
      const cached = peekTrending(ctx, "");
      if (!cached) list.innerHTML = Array.from({ length: 4 }, () => `<div class="ytw-item ytw-skel"><span class="ytw-thumb"></span><span class="ytw-item-text"><i></i><i></i></span></div>`).join("");
      trending(ctx, "")
        .then((v) => {
          if (!alive) return;
          list.removeAttribute("aria-busy");
          list.innerHTML = v.length
            ? `<div class="ytw-label">Tendances ${esc(inCountry(country(ctx)))}</div>${v.slice(0, 4).map((x, i) => row(x.id, x.title, [x.channel, fmtViews(x.views)].filter(Boolean).join(" · "), x.thumb, i + 1)).join("")}`
            : "";
          if (!v.length) fallback();
        })
        .catch(() => alive && fallback());
    }
  }

  const box = el.querySelector<HTMLElement>(".ytw")!;
  box.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-url],[data-video]");
    if (!b) return;
    openFrom(ctx, b.dataset.url ?? watchUrl(b.dataset.video!));
  });
  box.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = box.querySelector<HTMLInputElement>('input[name="q"]')?.value.trim();
    if (!q) return;
    rememberSearch(ctx, q);
    openFrom(ctx, searchUrl(q));
  });
  box.addEventListener("error", (e) => {
    const img = e.target as HTMLElement;
    if (img.tagName === "IMG") img.closest(".ytw-thumb")?.classList.add("broken");
  }, true);
  return () => {
    alive = false;
  };
}

const module: EssentialsModule = {
  id: "youtube",
  name: "YouTube",
  description: "Ton YouTube dans l'app : recherche, recommandations, abonnements, « Reprendre », tendances du pays et un mini lecteur.",
  icon: "▶️",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["youtube"],
  category: "médias",
  permissions: ["web", "apps.launch"],
  full,
  widgets: {
    small: (el, ctx) => widget(el, ctx, "small"),
    medium: (el, ctx) => widget(el, ctx, "medium"),
    large: (el, ctx) => widget(el, ctx, "large"),
  },
};

export default module;
