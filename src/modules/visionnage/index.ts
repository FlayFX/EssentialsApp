/**
 * Visionnage : un catalogue façon Netflix qui réunit les films du moment,
 * tes plateformes de streaming (ouvertes dans l'app, connexion gardée),
 * YouTube et tes propres sites.
 *
 * Données sans clé : classements publics iTunes. Clés gratuites facultatives :
 * TMDB (grandes images, tendances, films à l'affiche) et YouTube Data API
 * (tendances du pays). Voir data.ts.
 */

import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { mountWebPane, type WebPane } from "../../shared/webpane";
import {
  GENRES, clearCache, country, fmtDate, getKeys, inCountry, itunesGenre, itunesTop, latest, norm, peekCache, testTmdb,
  testYoutube, tmdbNowPlaying, tmdbTrailer, tmdbTrending, youtubeTrending, type Title, type Video,
} from "./data";
import {
  PLATFORMS, SITE_SUGGESTIONS, YT_SHORTCUTS, addSiteTile, cleanUrl, hostOf, platformTile, siteTile, ytTile, type Place, type Site,
} from "./places";
import {
  I, mediaHtml, metaLine, playerModal, refreshSlider, row, skeletonCards, titleCard, top10Card, videoCard, vnModal, wireHoverPreview,
  wireSlider,
} from "./ui";
import "./visionnage.css";

/** Choix « où ouvrir YouTube » affiché dans le titre de la rangée YouTube. */
const ytModeHtml = (browser: boolean) => `<span class="vn-ytmode" role="group" aria-label="Où ouvrir YouTube">
    <span class="vn-ytmode-lbl">Ouvrir dans</span>
    <button data-ytmode="app" class="${browser ? "" : "on"}" aria-pressed="${!browser}">L'app</button>
    <button data-ytmode="browser" class="${browser ? "on" : ""}" aria-pressed="${browser}">Le navigateur</button>
  </span>`;

const YOUTUBE: Place = { id: "youtube", name: "YouTube", url: "https://www.youtube.com/", color: "#ff0033" };
const JUSTWATCH: Place = { id: "justwatch", name: "JustWatch", url: "https://www.justwatch.com/fr" };

/** Dernière adresse demandée pour chaque page intégrée (pour ne pas la recharger sans raison). */
const lastNav = new Map<string, string>();

function full(el: HTMLElement, ctx: ModuleContext) {
  const cc = country(ctx);
  const where = inCountry(cc);
  const titles = new Map<string, Title>();
  const lists: Record<string, Title[]> = {};
  const cleanups: (() => void)[] = [];
  let videos: Video[] = [];
  let pane: WebPane | null = null;
  let alive = true;

  el.innerHTML = `<div class="vn">
    <div class="vn-catalog">
      <header class="vn-nav">
        <button class="vn-logo" data-go="top" aria-label="Visionnage, haut de page">VISIONNAGE</button>
        <nav class="vn-links">
          <button data-go="top" class="on">Accueil</button>
          <button data-go="rec">Films</button>
          <button data-go="plateformes">Plateformes</button>
          <button data-go="ytreco">YouTube</button>
          <button data-go="sites">Mes sites</button>
          <button data-go="liste">Ma liste</button>
        </nav>
        <span class="grow"></span>
        <div class="vn-search">
          <button class="vn-search-btn" aria-label="Rechercher">${I.search(22)}</button>
          <input type="search" placeholder="Titres, genres, chaînes…" aria-label="Rechercher dans le catalogue"/>
          <button class="vn-search-clear" aria-label="Effacer">${I.close(16)}</button>
        </div>
        <button class="vn-icon" data-a="refresh" title="Actualiser le catalogue">${I.reload(20)}</button>
        <button class="vn-icon" data-a="settings" title="Réglages de Visionnage (clés, pays)">${I.gear(21)}</button>
      </header>
      <section class="vn-hero is-loading" data-anchor="top"></section>
      <div class="vn-rows">
        <div class="vn-slot" data-slot="liste"></div>
        ${row({ key: "rec", title: "Films recommandés ce mois-ci", body: skeletonCards(9), explore: true })}
        ${row({ key: "plateformes", title: "Tes plateformes", cls: "vn-row-brands", body: PLATFORMS.map(platformTile).join("") })}
        ${row({ key: "top10", title: `Top 10 des films ${where} aujourd'hui`, cls: "vn-row-top", body: skeletonCards(6) })}
        ${row({ key: "latest", title: "Dernières sorties", body: skeletonCards(9), explore: true })}
        ${row({
          key: "ytreco", title: "Recommandé pour toi sur YouTube", cls: "vn-row-yt", body: YT_SHORTCUTS.map(ytTile).join(""),
          extra: ytModeHtml(ctx.storage.get<boolean>("ytBrowser", false)),
          sub: "YouTube ne partage tes recommandations qu'avec son propre site : ouvre-le ici une fois connecté, ta connexion est gardée.",
        })}
        <div class="vn-slot" data-slot="yttop"></div>
        <div class="vn-slot" data-slot="sites"></div>
        ${GENRES.map((g) => row({ key: `g${g.id}`, title: g.title, body: skeletonCards(9), explore: true, cls: "vn-row-genre" })).join("")}
      </div>
      <div class="vn-noresult" hidden></div>
      <footer class="vn-foot">
        <p>Classements des films : Apple iTunes (sans clé)${getKeys(ctx).tmdb ? " et TMDB" : ""}. Tendances YouTube : YouTube Data API, avec ta clé.</p>
        <p>Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB. Netflix, Disney+, Prime Video et les autres marques citées appartiennent à leurs propriétaires : Visionnage ouvre simplement leurs sites.</p>
      </footer>
    </div>
    <div class="vn-view" hidden></div>
  </div>`;

  const root = el.querySelector<HTMLElement>(".vn")!;
  const catalog = root.querySelector<HTMLElement>(".vn-catalog")!;
  const view = root.querySelector<HTMLElement>(".vn-view")!;
  const hero = root.querySelector<HTMLElement>(".vn-hero")!;
  const nav = root.querySelector<HTMLElement>(".vn-nav")!;
  const scroller = (el.closest("#page") as HTMLElement | null) ?? (document.scrollingElement as HTMLElement);

  const rowEl = (key: string) => root.querySelector<HTMLElement>(`[data-row="${key}"]`);
  const setTrack = (key: string, html: string) => {
    const r = rowEl(key);
    if (!r) return;
    r.querySelector(".vn-track")!.innerHTML = html;
    r.querySelector(".vn-track")!.scrollLeft = 0;
    refreshSlider(r.querySelector(".vn-slider"));
    if (search.value) applySearch();
  };
  const register = (list: Title[]) => list.forEach((t) => titles.set(t.id, t));

  const wireRows = (scope: HTMLElement) =>
    scope.querySelectorAll<HTMLElement>(".vn-slider:not([data-wired])").forEach((s) => {
      s.dataset.wired = "1";
      cleanups.push(wireSlider(s));
    });

  // ---------- Barre du haut ----------

  const placeNav = () => {
    const tabs = el.closest(".app-page")?.querySelector<HTMLElement>(".app-tabs");
    // La barre d'onglets de l'app n'est collante que dans certains styles de navigation.
    const sticky = tabs && /sticky|fixed/.test(getComputedStyle(tabs).position);
    root.style.setProperty("--vn-top", `${sticky ? tabs.offsetHeight : 0}px`);
  };
  placeNav();
  const onPageScroll = () => nav.classList.toggle("solid", scroller.scrollTop > 30);
  scroller.addEventListener("scroll", onPageScroll, { passive: true });
  window.addEventListener("resize", placeNav);
  cleanups.push(() => {
    scroller.removeEventListener("scroll", onPageScroll);
    window.removeEventListener("resize", placeNav);
  });

  const goTo = (key: string) => {
    if (key === "top") return scroller.scrollTo({ top: 0, behavior: "smooth" });
    const target = rowEl(key) ?? root.querySelector<HTMLElement>(`[data-slot="${key}"]`);
    if (!target || !target.offsetHeight) {
      if (key === "liste") ctx.toast("Ta liste est vide : survole un film et clique sur + pour l'ajouter.");
      return;
    }
    const y = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - nav.offsetHeight - (parseFloat(root.style.getPropertyValue("--vn-top")) || 0) - 8;
    scroller.scrollTo({ top: y, behavior: "smooth" });
  };

  // ---------- Recherche ----------

  const searchBox = root.querySelector<HTMLElement>(".vn-search")!;
  const search = searchBox.querySelector<HTMLInputElement>("input")!;
  const noresult = root.querySelector<HTMLElement>(".vn-noresult")!;
  let searchTimer = 0;

  function applySearch() {
    const q = norm(search.value.trim());
    catalog.classList.toggle("searching", !!q);
    searchBox.classList.toggle("has-text", !!search.value);
    let total = 0;
    root.querySelectorAll<HTMLElement>(".vn-rows .vn-row").forEach((r) => {
      const items = [...r.querySelectorAll<HTMLElement>(".vn-track > *")];
      let n = 0;
      items.forEach((it) => {
        const ok = !q || (it.dataset.q ?? "").includes(q);
        it.hidden = !ok;
        if (ok) n++;
      });
      r.hidden = !!q && n === 0;
      total += n;
      if (!r.hidden) refreshSlider(r.querySelector(".vn-slider"));
    });
    root.querySelectorAll<HTMLElement>(".vn-cta").forEach((c) => (c.hidden = !!q));
    noresult.hidden = !q || total > 0;
    if (q && !total) {
      noresult.innerHTML = `<h2>Aucun résultat pour « ${esc(search.value.trim())} »</h2>
        <p>Essaie un autre titre, un genre (« comédie », « action »…) ou cherche ailleurs :</p>
        <div class="vn-noresult-btns">
          <button class="vn-btn grey" data-find="youtube">${I.youtube(20)} Chercher sur YouTube</button>
          <button class="vn-btn grey" data-find="justwatch">Où le regarder ? (JustWatch)</button>
        </div>`;
    }
  }
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      applySearch();
      if (search.value.trim()) scroller.scrollTo({ top: 0 });
    }, 120);
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      search.value = "";
      applySearch();
      search.blur();
    }
  });
  search.addEventListener("blur", () => !search.value && searchBox.classList.remove("open"));
  searchBox.querySelector<HTMLElement>(".vn-search-btn")!.onclick = () => {
    searchBox.classList.add("open");
    search.focus();
  };
  searchBox.querySelector<HTMLElement>(".vn-search-clear")!.onclick = () => {
    search.value = "";
    applySearch();
    search.focus();
  };

  // ---------- Ma liste ----------

  const myList = () => ctx.storage.get<Title[]>("myList", []);
  const inList = (id: string) => myList().some((t) => t.id === id);
  const toggleList = (t: Title) => {
    const l = myList();
    const on = !l.some((x) => x.id === t.id);
    ctx.storage.set("myList", on ? [t, ...l] : l.filter((x) => x.id !== t.id));
    ctx.toast(on ? `« ${t.title} » ajouté à ta liste` : `« ${t.title} » retiré de ta liste`);
    renderList();
    return on;
  };
  function renderList() {
    const slot = root.querySelector<HTMLElement>('[data-slot="liste"]')!;
    const l = myList();
    register(l);
    slot.innerHTML = l.length ? row({ key: "liste", title: "Ma liste", body: l.map((t) => titleCard(t)).join("") }) : "";
    wireRows(slot);
    if (search.value) applySearch();
  }

  // ---------- Pages intégrées (plateformes, YouTube, sites) ----------

  const modals = new Set<{ close: () => void }>();
  const track = <T extends { close: () => void; onClose?: (fn: () => void) => void }>(m: T): T => {
    modals.add(m);
    m.onClose?.(() => modals.delete(m));
    return m;
  };

  let savedScroll = 0;
  function openWeb(place: Place, url = place.url) {
    // YouTube peut s'ouvrir dans ton navigateur (réglage dans la rangée YouTube).
    if (place.id === "youtube" && ctx.storage.get<boolean>("ytBrowser", false)) {
      ctx.invoke("open_url", { url }).catch((e) => ctx.toast(String(e), true));
      return;
    }
    modals.forEach((m) => m.close());
    modals.clear();
    stopHeroVideo();
    savedScroll = scroller.scrollTop;
    pane?.detach();
    const showDrm = place.drm && !ctx.storage.get<boolean>("drmHintHidden", false);
    root.classList.add("viewing");
    catalog.hidden = true;
    view.hidden = false;
    view.innerHTML = `<div class="vn-viewbar">
        <button class="vn-back" data-v-a="back">${I.back(20)}<span>Catalogue</span></button>
        <span class="vn-view-name"><i style="background:${esc(place.color ?? "#e50914")}"></i>${esc(place.name)}</span>
        <span class="grow"></span>
        <button class="vn-icon" data-v-a="reload" title="Actualiser">${I.reload(18)}</button>
        <button class="vn-btn grey small" data-v-a="external">${I.external(16)} Ouvrir dans le navigateur</button>
      </div>
      ${showDrm ? `<div class="vn-drm">${I.info(16)}<span>Si la vidéo ne se lance pas, ouvre-la dans ton navigateur : certaines plateformes protègent leur lecture et la bloquent dans les apps.</span>
        <button class="vn-link" data-v-a="external">Ouvrir dans le navigateur</button><button class="vn-icon tiny" data-v-a="hide-drm" title="Ne plus afficher">${I.close(14)}</button></div>` : ""}
      <div class="vn-webbody"></div>`;
    const id = `vn-${place.id}`;
    pane = mountWebPane(view.querySelector<HTMLElement>(".vn-webbody")!, ctx, { id, url });
    if (lastNav.has(id) && lastNav.get(id) !== url) pane.navigate(url).catch(() => {});
    lastNav.set(id, url);
    view.onclick = async (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-v-a]")?.dataset.vA;
      try {
        if (a === "back") closeWeb();
        if (a === "reload") await pane?.reload();
        if (a === "external") await ctx.invoke("open_url", { url: (await pane?.currentUrl().catch(() => null)) ?? url });
        if (a === "hide-drm") {
          ctx.storage.set("drmHintHidden", true);
          view.querySelector(".vn-drm")?.remove();
        }
      } catch (err) {
        ctx.toast(String(err), true);
      }
    };
  }
  function closeWeb() {
    pane?.detach();
    pane = null;
    root.classList.remove("viewing");
    view.hidden = true;
    view.innerHTML = "";
    catalog.hidden = false;
    requestAnimationFrame(() => scroller.scrollTo({ top: savedScroll }));
    root.querySelectorAll(".vn-slider").forEach(refreshSlider);
  }

  const ytSearch = (t: string) => openWeb(YOUTUBE, `https://www.youtube.com/results?search_query=${encodeURIComponent(t)}`);
  const justWatch = (t: string) => openWeb(JUSTWATCH, `https://www.justwatch.com/fr/recherche?q=${encodeURIComponent(t)}`);

  // ---------- Lecture ----------

  async function play(t: Title) {
    const fallback = () => ytSearch(`${t.title} bande annonce vf`);
    if (t.preview) return track(playerModal({ title: `${t.title} · bande-annonce`, video: t.preview, onFallback: fallback, fallbackLabel: "Autres bandes-annonces sur YouTube" }));
    if (t.tmdbId) {
      const key = await tmdbTrailer(ctx, t.tmdbId);
      if (key) return track(playerModal({ title: `${t.title} · bande-annonce`, youtube: key, onFallback: () => openWeb(YOUTUBE, `https://www.youtube.com/watch?v=${key}`) }));
    }
    fallback();
  }

  function playVideo(v: Video) {
    track(playerModal({ title: v.title, youtube: v.id, onFallback: () => openWeb(YOUTUBE, `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`) }));
  }

  // ---------- Fiche d'un film ----------

  const allTitles = () => [...titles.values()];
  const rankOf = (t: Title) => (lists.top10 ?? []).findIndex((x) => x.id === t.id);

  function details(t: Title) {
    const rank = rankOf(t);
    const similar = (() => {
      const g = t.genre?.split(",")[0].trim();
      const pool = allTitles().filter((x) => x.id !== t.id && x.title !== t.title);
      const same = g ? pool.filter((x) => x.genre?.includes(g)) : [];
      const rest = pool.filter((x) => !same.includes(x));
      return [...same, ...rest].slice(0, 9);
    })();
    const pl = PLATFORMS.filter((p) => p.search);
    const m = track(vnModal(`<div class="vn-detail">
      <div class="vn-detail-media">
        ${mediaHtml(t, true)}
        ${t.preview ? `<video class="vn-detail-video" muted playsinline preload="none" src="${esc(t.preview)}"></video>` : ""}
        <div class="vn-detail-shade"></div>
        <div class="vn-detail-head">
          <h2>${esc(t.title)}</h2>
          <div class="vn-detail-btns">
            <button class="vn-btn white" data-d="play">${I.play(22)} Bande-annonce</button>
            <button class="vn-circ big" data-d="list" title="${inList(t.id) ? "Retirer de ma liste" : "Ajouter à ma liste"}">${inList(t.id) ? I.check(20) : I.plus(20)}</button>
            <span class="grow"></span>
            ${t.preview ? `<button class="vn-circ big ghost" data-d="mute" title="Activer le son" hidden>${I.muted(18)}</button>` : ""}
          </div>
        </div>
      </div>
      <div class="vn-detail-body">
        <div class="vn-detail-main">
          <div class="vn-meta">${metaLine(t)}</div>
          ${rank >= 0 ? `<div class="vn-rank"><span class="vn-top10-badge">TOP<b>10</b></span>N° ${rank + 1} des films ${esc(where)} aujourd'hui</div>` : ""}
          <p class="vn-detail-syn">${esc(t.synopsis || "Pas encore de résumé pour ce titre.")}</p>
        </div>
        <div class="vn-detail-side">
          ${t.director ? `<p><span>Réalisation :</span> ${esc(t.director)}</p>` : ""}
          ${t.genre ? `<p><span>Genres :</span> ${esc(t.genre)}</p>` : ""}
          ${t.release ? `<p><span>Sortie :</span> ${esc(fmtDate(t.release))}</p>` : ""}
          ${t.rating ? `<p><span>Note TMDB :</span> ${t.rating.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} / 10</p>` : ""}
          <p><span>Source :</span> ${t.source === "tmdb" ? "TMDB" : "Classement iTunes"}</p>
        </div>
      </div>
      <div class="vn-detail-sec">
        <h3>Où regarder ?</h3>
        <p class="vn-muted">Ce film est peut-être déjà inclus dans une de tes plateformes. JustWatch te dit où le voir ${esc(where)} (abonnement, location ou achat).</p>
        <div class="vn-where">
          <button class="vn-btn red" data-d="justwatch">Où le regarder ? (JustWatch)</button>
          ${pl.map((p) => `<button class="vn-btn grey" data-d="pl:${p.id}"><i class="vn-dot" style="background:${p.color}"></i>Chercher sur ${esc(p.name)}</button>`).join("")}
          <button class="vn-btn grey" data-d="yt">${I.youtube(18)} Bande-annonce sur YouTube</button>
          ${t.link ? `<button class="vn-btn grey" data-d="link">${I.external(16)} ${t.source === "tmdb" ? "Fiche TMDB" : "Voir sur Apple TV"}</button>` : ""}
        </div>
      </div>
      ${similar.length ? `<div class="vn-detail-sec"><h3>Titres similaires</h3><div class="vn-similar">${similar.map((s) => `
        <button class="vn-sim" data-sim="${esc(s.id)}">
          <div class="vn-sim-media">${mediaHtml(s)}<span class="vn-sim-play">${I.play(20)}</span></div>
          <div class="vn-sim-body"><div class="vn-meta">${metaLine(s)}</div><strong>${esc(s.title)}</strong><p>${esc(s.synopsis)}</p></div>
        </button>`).join("")}</div></div>` : ""}
    </div>`, "vn-detail-modal"));

    const video = m.el.querySelector<HTMLVideoElement>(".vn-detail-video");
    const mute = m.el.querySelector<HTMLElement>('[data-d="mute"]');
    let vt = 0;
    if (video) {
      vt = window.setTimeout(() => video.play().catch(() => {}), 900);
      video.addEventListener("playing", () => (m.el.classList.add("video-on"), mute && (mute.hidden = false)));
      video.addEventListener("ended", () => m.el.classList.remove("video-on"));
      video.addEventListener("error", () => m.el.classList.remove("video-on"));
    }
    m.onClose(() => (clearTimeout(vt), video?.pause()));
    m.el.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-d],[data-sim]");
      if (!b) return;
      if (b.dataset.sim) {
        const s = titles.get(b.dataset.sim);
        if (s) (m.close(), details(s));
        return;
      }
      const d = b.dataset.d!;
      if (d === "play") (video?.pause(), play(t));
      else if (d === "list") {
        const on = toggleList(t);
        b.innerHTML = on ? I.check(20) : I.plus(20);
      } else if (d === "mute" && video) {
        video.muted = !video.muted;
        b.innerHTML = video.muted ? I.muted(18) : I.sound(18);
      } else if (d === "justwatch") justWatch(t.title);
      else if (d === "yt") ytSearch(`${t.title} bande annonce vf`);
      else if (d === "link" && t.link) ctx.invoke("open_url", { url: t.link }).catch((err) => ctx.toast(String(err), true));
      else if (d.startsWith("pl:")) {
        const p = PLATFORMS.find((x) => x.id === d.slice(3));
        if (p?.search) openWeb(p, p.search(t.title));
      }
    });
  }

  function explore(key: string) {
    const list = lists[key] ?? [];
    const name = rowEl(key)?.querySelector(".vn-row-title span")?.textContent ?? "";
    const m = track(vnModal(`<div class="vn-explore-modal"><h2>${esc(name)}</h2>
      <div class="vn-grid">${list.map((t) => titleCard(t)).join("")}</div></div>`, "vn-wide"));
    m.el.addEventListener("click", (e) => {
      const c = (e.target as HTMLElement).closest<HTMLElement>("[data-t]");
      const t = c && titles.get(c.dataset.t!);
      if (t) details(t);
    });
  }

  // ---------- Héros ----------

  let heroTimer = 0;
  let heroVideo: HTMLVideoElement | null = null;
  let heroVisible = true;
  const stopHeroVideo = () => {
    clearTimeout(heroTimer);
    heroVideo?.pause();
  };
  const io = new IntersectionObserver(([e]) => {
    heroVisible = e.isIntersecting;
    if (!heroVisible) heroVideo?.pause();
    else if (hero.classList.contains("video-on") && !root.classList.contains("viewing")) heroVideo?.play().catch(() => {});
  }, { threshold: 0.5 });
  io.observe(hero);
  cleanups.push(() => io.disconnect());

  function renderHero(t: Title) {
    const rank = rankOf(t);
    hero.className = `vn-hero ${t.backdrop ? "has-backdrop" : "poster-mode"}`;
    hero.innerHTML = `<div class="vn-hero-media">
        ${t.backdrop ? `<img class="vn-hero-img" src="${esc(t.backdrop)}" alt="" draggable="false"/>` : `
          <div class="vn-hero-blur" style="background-image:url('${esc(t.posterLarge)}')"></div>
          <div class="vn-hero-poster"><img src="${esc(t.posterLarge)}" alt="" draggable="false"/></div>`}
        ${t.preview ? `<video class="vn-hero-video" muted playsinline preload="none" src="${esc(t.preview)}"></video>` : ""}
        <div class="vn-hero-vignette"></div>
      </div>
      <div class="vn-hero-info">
        <div class="vn-kicker"><span class="vn-kicker-v">V</span>FILM</div>
        <h1 class="vn-hero-title">${esc(t.title)}</h1>
        ${rank >= 0 ? `<div class="vn-rank"><span class="vn-top10-badge">TOP<b>10</b></span>N° ${rank + 1} des films ${esc(where)} aujourd'hui</div>` : ""}
        <p class="vn-hero-syn">${esc(t.synopsis)}</p>
        <div class="vn-hero-btns">
          <button class="vn-btn white big" data-h="play">${I.play(26)} Regarder</button>
          <button class="vn-btn grey big" data-h="info">${I.info(24)} Plus d'infos</button>
        </div>
      </div>
      <div class="vn-hero-side">
        ${t.preview ? `<button class="vn-circ ghost" data-h="mute" title="Activer le son" hidden>${I.muted(18)}</button>` : ""}
        <span class="vn-maturity">${esc((t.genre ?? "Film").split(",")[0])}</span>
      </div>`;
    hero.onclick = (e) => {
      const h = (e.target as HTMLElement).closest<HTMLElement>("[data-h]")?.dataset.h;
      if (h === "play") (heroVideo?.pause(), play(t));
      if (h === "info") (heroVideo?.pause(), details(t));
      if (h === "mute" && heroVideo) {
        heroVideo.muted = !heroVideo.muted;
        (e.target as HTMLElement).closest<HTMLElement>("[data-h]")!.innerHTML = heroVideo.muted ? I.muted(18) : I.sound(18);
      }
    };
    heroVideo = hero.querySelector("video");
    if (heroVideo && ctx.storage.get<boolean>("autoplay", true)) {
      const v = heroVideo;
      v.addEventListener("playing", () => {
        hero.classList.add("video-on");
        const b = hero.querySelector<HTMLElement>('[data-h="mute"]');
        if (b) b.hidden = false;
      });
      const off = () => hero.classList.remove("video-on");
      v.addEventListener("ended", off);
      v.addEventListener("error", off);
      clearTimeout(heroTimer);
      heroTimer = window.setTimeout(() => {
        if (alive && heroVisible && !root.classList.contains("viewing") && !document.querySelector(".vn-modal-backdrop")) v.play().catch(() => {});
      }, 3500);
    }
  }

  function heroError(msg: string) {
    hero.className = "vn-hero is-error";
    hero.innerHTML = `<div class="vn-hero-media"><div class="vn-hero-vignette"></div></div>
      <div class="vn-hero-info">
        <div class="vn-kicker"><span class="vn-kicker-v">V</span>HORS LIGNE</div>
        <h1 class="vn-hero-title small">Impossible de charger les films</h1>
        <p class="vn-hero-syn">Vérifie ta connexion internet puis réessaie. Tes plateformes, YouTube et tes sites restent accessibles juste en dessous.</p>
        <p class="vn-err-detail">${esc(msg)}</p>
        <div class="vn-hero-btns"><button class="vn-btn white big" data-h="retry">${I.reload(22)} Réessayer</button></div>
      </div>`;
    hero.onclick = (e) => {
      if ((e.target as HTMLElement).closest('[data-h="retry"]')) load(true);
    };
  }

  function heroSkeleton() {
    hero.className = "vn-hero is-loading";
    hero.innerHTML = `<div class="vn-hero-media"><div class="vn-hero-vignette"></div></div>
      <div class="vn-hero-info" aria-busy="true">
        <div class="vn-sk vn-sk-kicker"></div><div class="vn-sk vn-sk-title"></div>
        <div class="vn-sk vn-sk-line"></div><div class="vn-sk vn-sk-line short"></div>
        <div class="vn-hero-btns"><div class="vn-sk vn-sk-btn"></div><div class="vn-sk vn-sk-btn"></div></div>
      </div>`;
  }

  // ---------- YouTube ----------

  function renderYoutubeTop(state: "nokey" | "loading" | "ok" | "error", err = "") {
    const slot = root.querySelector<HTMLElement>('[data-slot="yttop"]')!;
    const title = `Top YouTube ${where}`;
    if (state === "nokey") {
      slot.innerHTML = `<section class="vn-row" data-anchor="yttop"><h2 class="vn-row-title"><span>${esc(title)}</span></h2>
        <div class="vn-cta">
          <div class="vn-cta-art">${I.youtube(64)}<span>Tendances</span></div>
          <div class="vn-cta-text">
            <h3>Ajoute une clé YouTube gratuite pour voir les vidéos tendance ${esc(where)}</h3>
            <p>YouTube ne propose pas de liste publique sans clé. Ça prend 2 minutes, c'est gratuit et ça reste sur ton PC :</p>
            <ol>
              <li><b>1</b><span>Ouvre la <a href="#" data-cta="console">console Google Cloud</a> et crée un projet (n'importe quel nom).</span></li>
              <li><b>2</b><span>Active <strong>YouTube Data API v3</strong> pour ce projet (bouton « Activer »).</span></li>
              <li><b>3</b><span>Dans <strong>Identifiants</strong>, clique « Créer des identifiants » → « Clé API », puis colle-la ici.</span></li>
            </ol>
            <div class="vn-cta-btns"><button class="vn-btn white" data-cta="key">Ajouter ma clé</button><button class="vn-btn grey" data-cta="console">${I.external(16)} Ouvrir la console</button></div>
          </div>
        </div></section>`;
    } else if (state === "error") {
      slot.innerHTML = `<section class="vn-row"><h2 class="vn-row-title"><span>${esc(title)}</span></h2>
        <div class="vn-cta compact"><div class="vn-cta-text"><h3>Les tendances YouTube n'ont pas pu être chargées</h3>
        <p class="vn-err-detail">${esc(err)}</p><p>Vérifie ta clé (YouTube Data API v3 activée ?) ou ta connexion.</p>
        <div class="vn-cta-btns"><button class="vn-btn white" data-cta="retry-yt">Réessayer</button><button class="vn-btn grey" data-cta="key">Modifier ma clé</button></div></div></div></section>`;
    } else {
      slot.innerHTML = row({
        key: "yttop", title, cls: "vn-row-videos",
        body: state === "loading" ? skeletonCards(6, "vn-land") : videos.map(videoCard).join(""),
      });
      wireRows(slot);
    }
    if (search.value) applySearch();
  }

  async function loadYoutube(force = false) {
    if (!getKeys(ctx).youtube) return renderYoutubeTop("nokey");
    if (!peekCache(`yt.${cc}`)) renderYoutubeTop("loading");
    try {
      videos = await youtubeTrending(ctx, force);
      if (alive) renderYoutubeTop("ok");
    } catch (e) {
      if (alive) renderYoutubeTop("error", String(e));
    }
  }

  // ---------- Mes sites ----------

  const sites = () => ctx.storage.get<Site[]>("sites", []);
  function renderSites() {
    const slot = root.querySelector<HTMLElement>('[data-slot="sites"]')!;
    slot.innerHTML = row({ key: "sites", title: "Mes sites", cls: "vn-row-sites", body: sites().map(siteTile).join("") + addSiteTile() });
    wireRows(slot);
    if (search.value) applySearch();
  }

  function siteModal(site?: Site) {
    const m = track(vnModal(`<div class="vn-form">
      <h2>${site ? "Modifier le site" : "Ajouter un site"}</h2>
      <p class="vn-muted">Il s'ouvrira dans Visionnage, comme tes plateformes. Tu te connectes une fois, la connexion est gardée.</p>
      ${site ? "" : `<div class="vn-suggest">${SITE_SUGGESTIONS.map((s) => `<button class="vn-chip" data-sug="${esc(s.url)}" data-name="${esc(s.name)}">${esc(s.name)}</button>`).join("")}</div>`}
      <label>Nom<input class="vn-input" name="name" maxlength="40" placeholder="ARTE" value="${esc(site?.name ?? "")}"/></label>
      <label>Adresse<input class="vn-input" name="url" placeholder="https://www.arte.tv" value="${esc(site?.url ?? "")}"/></label>
      <p class="vn-form-err" hidden></p>
      <div class="vn-form-btns">
        ${site ? `<button class="vn-btn ghost-red" data-f="delete">Supprimer</button>` : ""}
        <span class="grow"></span>
        <button class="vn-btn grey" data-close>Annuler</button>
        <button class="vn-btn white" data-f="save">${site ? "Enregistrer" : "Ajouter"}</button>
      </div>
    </div>`, "vn-small"));
    const name = m.el.querySelector<HTMLInputElement>('[name="name"]')!;
    const url = m.el.querySelector<HTMLInputElement>('[name="url"]')!;
    const err = m.el.querySelector<HTMLElement>(".vn-form-err")!;
    setTimeout(() => (site ? name : url).focus(), 50);
    const save = () => {
      const u = cleanUrl(url.value);
      if (!u) {
        err.textContent = "Cette adresse ne semble pas valide (exemple : https://www.arte.tv).";
        err.hidden = false;
        return;
      }
      const n = name.value.trim() || hostOf(u);
      const list = sites();
      if (site) ctx.storage.set("sites", list.map((s) => (s.id === site.id ? { ...s, name: n, url: u } : s)));
      else ctx.storage.set("sites", [...list, { id: Date.now().toString(36), name: n, url: u }]);
      m.close();
      renderSites();
    };
    m.el.addEventListener("keydown", (e) => e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && save());
    m.el.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-f],[data-sug]");
      if (!b) return;
      if (b.dataset.sug) {
        url.value = b.dataset.sug;
        name.value = b.dataset.name ?? "";
      } else if (b.dataset.f === "save") save();
      else if (b.dataset.f === "delete" && site) {
        ctx.storage.set("sites", sites().filter((s) => s.id !== site.id));
        m.close();
        renderSites();
        ctx.toast(`« ${site.name} » retiré de tes sites`);
      }
    });
  }

  // ---------- Réglages ----------

  function settings() {
    const k = getKeys(ctx);
    const COUNTRIES = ["FR", "BE", "CH", "CA", "LU", "MA", "SN", "US", "GB", "DE", "ES", "IT"];
    const names = (c: string) => {
      try {
        return new Intl.DisplayNames(["fr"], { type: "region" }).of(c) ?? c;
      } catch {
        return c;
      }
    };
    const m = track(vnModal(`<div class="vn-form vn-settings">
      <h2>Réglages de Visionnage</h2>
      <p class="vn-muted">Visionnage marche sans rien configurer. Ces clés gratuites sont facultatives : elles restent sur ton PC et ne servent qu'à interroger ces services.</p>

      <section>
        <h3>TMDB <span class="vn-tag">${k.tmdb ? "activée" : "facultatif"}</span></h3>
        <p>Avec une clé TMDB, le catalogue affiche les <b>tendances de la semaine</b>, les <b>films à l'affiche</b> et de grandes images paysage. Sans clé, Visionnage utilise les classements publics d'Apple (iTunes).</p>
        <ol class="vn-steps"><li>Crée un compte gratuit sur <a href="#" data-open="https://www.themoviedb.org/signup">themoviedb.org</a>.</li>
          <li>Va dans <a href="#" data-open="https://www.themoviedb.org/settings/api">Paramètres → API</a> et demande une clé (usage personnel).</li>
          <li>Copie la « Clé d'API » (v3) et colle-la ici.</li></ol>
        <input class="vn-input" name="tmdb" placeholder="Clé d'API TMDB (32 caractères)" value="${esc(k.tmdb)}" autocomplete="off" spellcheck="false"/>
      </section>

      <section>
        <h3>YouTube Data API <span class="vn-tag">${k.youtube ? "activée" : "facultatif"}</span></h3>
        <p>Cette clé affiche les <b>vidéos tendance</b> de ton pays. Elle ne donne pas accès à tes abonnements ni à tes recommandations : pour ça, ouvre YouTube dans Visionnage, connecté à ton compte.</p>
        <ol class="vn-steps"><li>Ouvre la <a href="#" data-open="https://console.cloud.google.com/projectcreate">console Google Cloud</a> et crée un projet.</li>
          <li>Active <a href="#" data-open="https://console.cloud.google.com/apis/library/youtube.googleapis.com">YouTube Data API v3</a>.</li>
          <li>Identifiants → Créer des identifiants → Clé API, puis colle-la ici.</li></ol>
        <input class="vn-input" name="youtube" placeholder="Clé API YouTube (AIza…)" value="${esc(k.youtube)}" autocomplete="off" spellcheck="false"/>
      </section>

      <section class="vn-settings-row">
        <label>Pays du catalogue
          <select class="vn-input" name="country">
            <option value="">Automatique (${esc(names(cc))})</option>
            ${COUNTRIES.map((c) => `<option value="${c}" ${k.country === c ? "selected" : ""}>${esc(names(c))}</option>`).join("")}
          </select>
        </label>
        <label class="vn-check"><input type="checkbox" name="autoplay" ${ctx.storage.get<boolean>("autoplay", true) ? "checked" : ""}/> Lancer les bandes-annonces en silence dans le bandeau</label>
        <label class="vn-check"><input type="checkbox" name="drm" ${ctx.storage.get<boolean>("drmHintHidden", false) ? "" : "checked"}/> Afficher l'astuce « ouvre-la dans ton navigateur » sur les plateformes</label>
      </section>
      <p class="vn-form-err" hidden></p>
      <div class="vn-form-btns">
        <button class="vn-btn grey" data-s="cache">Vider le cache</button>
        <span class="grow"></span>
        <button class="vn-btn grey" data-close>Annuler</button>
        <button class="vn-btn white" data-s="save">Enregistrer</button>
      </div>
    </div>`, "vn-medium"));
    const val = (n: string) => m.el.querySelector<HTMLInputElement>(`[name="${n}"]`)!;
    const err = m.el.querySelector<HTMLElement>(".vn-form-err")!;
    m.el.addEventListener("click", async (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-open]");
      if (a) {
        e.preventDefault();
        ctx.invoke("open_url", { url: a.dataset.open }).catch((x) => ctx.toast(String(x), true));
        return;
      }
      const s = (e.target as HTMLElement).closest<HTMLElement>("[data-s]")?.dataset.s;
      if (s === "cache") {
        clearCache();
        ctx.toast("Cache vidé, rechargement du catalogue…");
        m.close();
        load(true);
      }
      if (s !== "save") return;
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button")!;
      const tmdb = val("tmdb").value.trim();
      const youtube = val("youtube").value.trim();
      err.hidden = true;
      btn.disabled = true;
      btn.textContent = "Vérification…";
      const problems: string[] = [];
      if (tmdb && tmdb !== k.tmdb) await testTmdb(ctx, tmdb).catch(() => problems.push("La clé TMDB a été refusée."));
      if (youtube && youtube !== k.youtube) await testYoutube(ctx, youtube).catch(() => problems.push("La clé YouTube a été refusée (YouTube Data API v3 est-elle activée ?)."));
      btn.disabled = false;
      btn.textContent = "Enregistrer";
      if (problems.length) {
        err.textContent = problems.join(" ");
        err.hidden = false;
        return;
      }
      ctx.storage.set("tmdbKey", tmdb);
      ctx.storage.set("youtubeKey", youtube);
      ctx.storage.set("country", (m.el.querySelector<HTMLSelectElement>('[name="country"]')!).value);
      ctx.storage.set("autoplay", val("autoplay").checked);
      ctx.storage.set("drmHintHidden", !val("drm").checked);
      m.close();
      ctx.toast("Réglages enregistrés");
      // Le pays ou les sources ont pu changer : on redessine tout.
      cleanup();
      const c = full(el, ctx);
      reboot = c;
    });
  }

  // ---------- Chargement ----------

  let loading = false;
  async function load(force = false) {
    if (loading) return;
    loading = true;
    const keys = getKeys(ctx);
    if (!peekCache(`top.${cc}`) || force) heroSkeleton();
    let topError = "";
    const topP = itunesTop(ctx, force).catch((e) => ((topError = String(e)), [] as Title[]));
    const genresP = GENRES.map((g) => itunesGenre(ctx, g.id, force).catch(() => [] as Title[]));
    const [trend, now] = keys.tmdb
      ? await Promise.all([tmdbTrending(ctx, force).catch(() => [] as Title[]), tmdbNowPlaying(ctx, force).catch(() => [] as Title[])])
      : [[], []];
    const top = await topP;
    if (!alive) return;
    register(top);
    register(trend);
    register(now);
    lists.rec = trend.length ? trend : top;
    lists.top10 = (top.length ? top : trend).slice(0, 10);
    setTrack("rec", lists.rec.length ? lists.rec.map((t) => titleCard(t, { landscape: true })).join("") : skeletonCards(9));
    setTrack("top10", lists.top10.length ? lists.top10.map((t, i) => top10Card(t, i + 1)).join("") : skeletonCards(6));

    const pool = lists.rec.slice(0, 6).filter((t) => t.synopsis);
    const featured = pool[Math.floor(Math.random() * pool.length)] ?? lists.rec[0];
    if (featured) renderHero(featured);
    else heroError(topError || "Aucun film reçu.");

    const genres = await Promise.all(genresP);
    if (!alive) return;
    genres.forEach((list, i) => {
      register(list);
      const key = `g${GENRES[i].id}`;
      lists[key] = list;
      const r = rowEl(key);
      if (r) r.hidden = !list.length && !!featured;
      setTrack(key, list.length ? list.map((t) => titleCard(t)).join("") : skeletonCards(9));
    });
    lists.latest = now.length ? now : latest([top, ...genres]);
    setTrack("latest", lists.latest.length ? lists.latest.map((t) => titleCard(t, { landscape: true })).join("") : skeletonCards(9));
    if (!featured) root.querySelectorAll<HTMLElement>('[data-row="rec"],[data-row="top10"],[data-row="latest"]').forEach((r) => (r.hidden = true));
    else root.querySelectorAll<HTMLElement>('[data-row="rec"],[data-row="top10"],[data-row="latest"]').forEach((r) => (r.hidden = false));
    loading = false;

    // Ouvert depuis un widget : afficher la fiche demandée.
    const pending = ctx.storage.get<string>("pending", "");
    if (pending) {
      ctx.storage.set("pending", "");
      const t = titles.get(pending);
      if (t) details(t);
    }
  }

  // ---------- Clics ----------

  root.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const b = target.closest<HTMLElement>("[data-t],[data-v],[data-place],[data-yt],[data-site],[data-edit],[data-add-site],[data-explore],[data-go],[data-a],[data-cta],[data-find],[data-ytmode]");
    if (!b || !catalog.contains(b)) return;
    const d = b.dataset;
    if (d.t) {
      const t = titles.get(d.t);
      if (t) details(t);
    } else if (d.v) {
      const v = videos.find((x) => x.id === d.v);
      if (v) playVideo(v);
    } else if (d.place) {
      const p = PLATFORMS.find((x) => x.id === d.place);
      if (p) openWeb(p);
    } else if (d.ytmode) {
      const browser = d.ytmode === "browser";
      ctx.storage.set("ytBrowser", browser);
      b.closest(".vn-ytmode")?.querySelectorAll<HTMLElement>("[data-ytmode]").forEach((x) => {
        x.classList.toggle("on", x.dataset.ytmode === d.ytmode);
        x.setAttribute("aria-pressed", String(x.dataset.ytmode === d.ytmode));
      });
      ctx.toast(browser ? "YouTube s'ouvrira dans ton navigateur" : "YouTube s'ouvrira dans l'app");
    } else if (d.yt) {
      const s = YT_SHORTCUTS.find((x) => x.id === d.yt);
      if (s) openWeb(YOUTUBE, s.url);
    } else if (d.site) {
      const s = sites().find((x) => x.id === d.site);
      if (s) openWeb({ id: `site-${s.id}`, name: s.name, url: s.url, color: "#8c8c8c" });
    } else if (d.edit) {
      siteModal(sites().find((x) => x.id === d.edit));
    } else if (d.addSite !== undefined) {
      siteModal();
    } else if (d.explore) {
      explore(d.explore);
    } else if (d.go) {
      e.preventDefault();
      if (search.value) (search.value = "", applySearch());
      goTo(d.go);
    } else if (d.a === "settings") {
      settings();
    } else if (d.a === "refresh") {
      ctx.toast("Actualisation du catalogue…");
      load(true);
      loadYoutube(true);
    } else if (d.cta) {
      e.preventDefault();
      if (d.cta === "console") ctx.invoke("open_url", { url: "https://console.cloud.google.com/apis/library/youtube.googleapis.com" }).catch((x) => ctx.toast(String(x), true));
      if (d.cta === "key") settings();
      if (d.cta === "retry-yt") loadYoutube(true);
    } else if (d.find) {
      const q = search.value.trim();
      if (d.find === "youtube") ytSearch(q);
      else justWatch(q);
    }
  });

  // Images qui ne chargent pas : on affiche le titre à la place.
  root.addEventListener("error", (e) => {
    const t = e.target as HTMLElement;
    if (t.tagName === "IMG") t.closest(".vn-card, .vn-site-open")?.classList.add("broken");
  }, true);

  cleanups.push(wireHoverPreview(root, {
    get: (id) => titles.get(id),
    inList,
    toggleList,
    play,
    details,
  }));

  renderList();
  renderSites();
  wireRows(root);
  load();
  loadYoutube();

  let reboot: (() => void) | void;
  const cleanup = () => {
    alive = false;
    stopHeroVideo();
    clearTimeout(searchTimer);
    pane?.detach();
    pane = null;
    modals.forEach((m) => m.close());
    cleanups.forEach((c) => c());
    cleanups.length = 0;
  };
  return () => {
    cleanup();
    if (typeof reboot === "function") reboot();
  };
}

// ---------- Widgets ----------

/** Films du mois en mini carrousel (cache d'abord, puis réseau). */
function widget(el: HTMLElement, ctx: ModuleContext, large: boolean) {
  let alive = true;
  let timer = 0;
  el.innerHTML = `<div class="vn-w ${large ? "large" : "medium"}"><div class="vn-w-loading">${skeletonCards(large ? 6 : 4)}</div></div>`;
  const box = el.querySelector<HTMLElement>(".vn-w")!;
  const open = (id?: string) => {
    if (id) ctx.storage.set("pending", id);
    ctx.openModule("visionnage");
  };

  const draw = (list: Title[]) => {
    if (!alive) return;
    if (!list.length) {
      box.innerHTML = `<div class="vn-w-empty"><span class="vn-w-logo">VISIONNAGE</span><p>Le catalogue n'a pas pu être chargé.</p><button class="vn-btn white small" data-w="retry">Réessayer</button></div>`;
      box.querySelector<HTMLElement>('[data-w="retry"]')!.onclick = () => fetchAll(true);
      return;
    }
    const items = list.slice(0, 15);
    let i = 0;
    box.innerHTML = `
      ${large ? `<div class="vn-w-hero" data-w-open></div>` : ""}
      <div class="vn-w-head"><span class="vn-w-logo">V</span><strong>Recommandés ce mois-ci</strong><span class="grow"></span>
        <button class="vn-w-arrow" data-w="prev" aria-label="Précédent">${I.left(18)}</button><button class="vn-w-arrow" data-w="next" aria-label="Suivant">${I.right(18)}</button></div>
      <div class="vn-w-track">${items.map((t) => `<button class="vn-w-card" data-id="${esc(t.id)}" title="${esc(t.title)}">
        <img src="${esc(t.poster)}" alt="${esc(t.title)}" loading="lazy" draggable="false"/><span class="vn-fallback"><span>${esc(t.title)}</span></span></button>`).join("")}</div>`;
    const trackEl = box.querySelector<HTMLElement>(".vn-w-track")!;
    const heroEl = box.querySelector<HTMLElement>(".vn-w-hero");
    const show = (n: number, smooth = true) => {
      i = (n + items.length) % items.length;
      const card = trackEl.children[i] as HTMLElement | undefined;
      if (card) trackEl.scrollTo({ left: card.offsetLeft - trackEl.offsetLeft - 2, behavior: smooth ? "smooth" : "auto" });
      trackEl.querySelectorAll(".vn-w-card").forEach((c, k) => c.classList.toggle("on", k === i));
      if (heroEl) {
        const t = items[i];
        heroEl.dataset.id = t.id;
        heroEl.innerHTML = `${mediaHtml(t, true)}<div class="vn-w-hero-shade"></div>
          <div class="vn-w-hero-info"><span class="vn-w-rank">N° ${i + 1}</span><h3>${esc(t.title)}</h3>
          <div class="vn-meta">${metaLine(t)}${t.genre ? `<span>${esc(t.genre)}</span>` : ""}</div><p>${esc(t.synopsis)}</p></div>`;
      }
    };
    const restart = () => {
      clearInterval(timer);
      timer = window.setInterval(() => !document.hidden && show(i + 1), large ? 6000 : 4000);
    };
    box.onclick = (e) => {
      const t = e.target as HTMLElement;
      const w = t.closest<HTMLElement>("[data-w]")?.dataset.w;
      if (w === "prev" || w === "next") return show(i + (w === "next" ? 1 : -1)), restart();
      const card = t.closest<HTMLElement>("[data-id]");
      if (card) open(card.dataset.id);
    };
    box.addEventListener("error", (e) => (e.target as HTMLElement).closest(".vn-w-card")?.classList.add("broken"), true);
    show(0, false);
    restart();
  };

  const fetchAll = async (force = false) => {
    const k = getKeys(ctx);
    let list: Title[] = [];
    if (k.tmdb) list = await tmdbTrending(ctx, force).catch(() => []);
    if (!list.length) list = await itunesTop(ctx, force).catch(() => []);
    draw(list);
  };
  fetchAll();
  return () => {
    alive = false;
    clearInterval(timer);
  };
}

const module: EssentialsModule = {
  id: "visionnage",
  name: "Visionnage",
  description: "Un catalogue façon Netflix : films du moment, tes plateformes (Netflix, Disney+, Prime Video…) ouvertes dans l'app, YouTube et tes sites.",
  icon: "🍿",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["visionnage"],
  category: "médias",
  permissions: ["web", "apps.launch"],
  full,
  widgets: {
    medium: (el, ctx) => widget(el, ctx, false),
    large: (el, ctx) => widget(el, ctx, true),
  },
};

export default module;
