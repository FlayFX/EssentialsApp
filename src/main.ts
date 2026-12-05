import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  ALL_APPS, addModuleToApp, appModuleIds, createContext, getModule, installApp, installModule, isAppInstalled, isModuleInstalled, openModule, installedApps, installedModules, onRegistryChanged, setNavigate,
} from "./core/registry";
import { getMoods, runMood } from "./shared/moods";
import { applySettings, getSettings, navApps, onSettingsChanged, updateSettings } from "./core/settings";
import { applyTheme, currentTheme } from "./core/themes";
import type { Cleanup } from "./core/types";
import { esc, toast } from "./core/ui";
import { isConnected as isSpotifyConnected, playOn } from "./shared/spotify";
import { load, save } from "./core/storage";
import { icon } from "./core/icons";
import { attachSearch, openSearch } from "./shared/search";
import { bindAppShortcuts } from "./core/shortcuts";
import { startAutoUpdate } from "./shared/updater";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "./bento.css";
import "@fontsource/jetbrains-mono/500.css";
import { renderApp } from "./pages/app";
import { renderBoard, type WidgetItem } from "./pages/board";
import { renderLibrary } from "./pages/library";
import { renderCustomize } from "./pages/customize";
import { hasDevUpdate, pushPerfSettings, watchDevUpdates } from "./pages/settings";
import { listenGameMode } from "./core/gamemode";
import { renderThemes } from "./pages/themes";
import { renderAllApps } from "./pages/allapps";
import { HOME_DEFAULTS } from "./core/defaults";
import { bindDeskTabs, boardId, deskTabs, getDesks, lastDesk, rememberDesk } from "./pages/desks";

applyTheme(currentTheme());
applySettings();

const page = document.getElementById("page")!;
const nav = document.getElementById("nav")!;
const navBottom = document.getElementById("nav-bottom")!;
// Barre du haut trop pleine : la molette fait défiler les apps.
nav.addEventListener("wheel", (e) => {
  if (nav.scrollWidth <= nav.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  nav.scrollLeft += e.deltaY;
  e.preventDefault();
}, { passive: false });

/**
 * Routes :
 *   home · library · themes
 *   app:<appId>[:<onglet>]   onglet = "overview" ou id d'un module
 *   module:<moduleId>        vue complète d'un module autonome
 */
let route = "home";
let cleanup: (() => void) | null = null;



/**
 * Mises à jour pour ceux qui avaient déjà l'app : on installe les nouveaux
 * modules (une seule fois) et on place le mixeur audio sur leur Accueil.
 */
function migrate() {
  if (!load<boolean>("migrations.v080", false)) {
    installModule("audio-mixer");
    installModule("notes");
    installModule("file-search");
    if (isAppInstalled("fichiers") && !appModuleIds("fichiers").includes("file-search")) addModuleToApp("fichiers", "file-search");
    const layout = load<WidgetItem[] | null>("board.home.layout", null);
    if (layout && !layout.some((w) => w.module === "audio-mixer")) {
      const bottom = layout.reduce((m, w) => Math.max(m, w.y + w.h), 0);
      layout.push({ id: `w${Date.now().toString(36)}`, module: "audio-mixer", x: 0, y: bottom, w: 4, h: 3 });
      save("board.home.layout", layout);
    }
    save("migrations.v080", true);
  }
}
migrate();

/** Carrousel des setups : en grand, tout en haut de l'Accueil (une fois). */
if (!load<boolean>("migrations.netflix", false)) {
  const layout = load<WidgetItem[] | null>("board.home.layout", null);
  const setups = layout?.find((w) => w.module === "mood-launcher");
  if (layout && setups && setups.w < 12) {
    const { y: oldY, h: oldH } = setups;
    for (const w of layout) if (w !== setups) w.y += w.y >= oldY ? 3 - oldH : 3;
    Object.assign(setups, { x: 0, y: 0, w: 12, h: 3 });
    save("board.home.layout", layout);
  }
  save("migrations.netflix", true);
}

/** v0.9 : les playlists Spotify (récentes, épinglées, recherche) arrivent sur l'Accueil. */
if (!load<boolean>("migrations.v090", false)) {
  if (isModuleInstalled("spotify-player") || isAppInstalled("spotify")) installModule("spotify-library");
  installModule("audio-output");
  const layout = load<WidgetItem[] | null>("board.home.layout", null);
  if (layout && !layout.some((w) => w.module === "spotify-library")) {
    const bottom = layout.reduce((m, w) => Math.max(m, w.y + w.h), 0);
    layout.push({ id: `w${Date.now().toString(36)}s`, module: "spotify-library", x: 0, y: bottom, w: 9, h: 3 });
    layout.push({ id: `w${Date.now().toString(36)}o`, module: "audio-output", x: 9, y: bottom, w: 3, h: 3 });
    save("board.home.layout", layout);
  }
  save("migrations.v090", true);
}

/** v0.10 : l'app Claude (chat + compte) et la recherche « claude … ». */
if (!load<boolean>("migrations.v0100", false)) {
  installApp("claude");
  installApp("social");
  installModule("social-hub");
  if (!appModuleIds("social").includes("social-hub")) addModuleToApp("social", "social-hub");
  save("migrations.v0100", true);
}

/** v0.11 : barre épurée — Claude, Toutes les apps, Maintenance PC, Setups, Social, Visionnage. */
if (!load<boolean>("migrations.v0110", false)) {
  const main = ["claude", "systeme", "mood-auto", "social", "visionnage"];
  for (const id of main) if (ALL_APPS.some((a) => a.id === id) && !isAppInstalled(id)) installApp(id);
  if (!isModuleInstalled("claude-web")) installModule("claude-web");
  if (isAppInstalled("claude") && !appModuleIds("claude").includes("claude-web")) addModuleToApp("claude", "claude-web");
  updateSettings((x) => {
    x.nav.hidden = installedApps().map((a) => a.id).filter((id) => !main.includes(id));
    x.nav.order = [...main, ...x.nav.order.filter((id) => !main.includes(id))];
    Object.assign(x.nav, { showHome: false, showDesk: false, showLibrary: false, showThemes: false, showAllApps: true });
  });
  save("migrations.v0110", true);
}

/** Social v2 : un seul module, le navigateur à onglets (YouTube retiré des réseaux sociaux). */
if (!load<boolean>("migrations.social2", false)) {
  save("app.social.modules", ["social-hub"]);
  save("migrations.social2", true);
}

/** Maintenance PC : gestionnaire de tâches, test de débit et état des services ajoutés aux installations existantes. */
if (!load<boolean>("migrations.maintenance", false)) {
  if (isAppInstalled("systeme")) {
    for (const m of ["taskmgr", "speedtest", "status"]) {
      installModule(m);
      if (!appModuleIds("systeme").includes(m)) addModuleToApp("systeme", m);
    }
  }
  save("migrations.maintenance", true);
}

/** Fichiers : vues Vidéos et Musique ajoutées aux installations existantes. */
if (!load<boolean>("migrations.fichiers2", false)) {
  if (isAppInstalled("fichiers")) {
    for (const m of ["videos", "music"]) {
      installModule(m);
      if (!appModuleIds("fichiers").includes(m)) addModuleToApp("fichiers", m);
    }
  }
  save("migrations.fichiers2", true);
}

/** Visionnage : installé et placé dans la barre (après Social). */
if (!load<boolean>("migrations.visionnage", false)) {
  if (ALL_APPS.some((a) => a.id === "visionnage")) {
    if (!isAppInstalled("visionnage")) installApp("visionnage");
    updateSettings((x) => {
      x.nav.hidden = x.nav.hidden.filter((id) => id !== "visionnage");
      if (!x.nav.order.includes("visionnage")) {
        const i = x.nav.order.indexOf("social");
        x.nav.order.splice(i >= 0 ? i + 1 : x.nav.order.length, 0, "visionnage");
      }
    });
  }
  save("migrations.visionnage", true);
}

/** Refonte Bento : nouveau thème par défaut, anciennes surcharges (accent, police, arrondi) retirées. */
if (!load<boolean>("migrations.bento", false)) {
  const BENTO = ["bento", "lavande", "menthe", "peche", "ciel", "bento-nuit", "graphite", "ocean", "foret", "cerise"];
  const cur = load<string>("themes.current", "bento");
  if (!BENTO.includes(cur) && !cur.startsWith("custom")) save("themes.current", cur === "clair" ? "bento" : cur === "sombre" ? "bento-nuit" : "bento");
  updateSettings((x) => {
    x.accent = "";
    x.font = "";
    x.radius = null;
    x.nav.position = "float";
    x.nav.style = "full";
    x.modules.opacity = Math.max(x.modules.opacity, 1);
    x.modules.border = false;
  });
  save("migrations.bento", true);
  applyTheme(currentTheme());
}

/**
 * Jeux remplace Setups : l'app Jeux prend la place de Setups dans la barre,
 * le carrousel « Mes jeux » remplace « Mes setups » sur l'Accueil et les
 * Bureaux. Les setups sont gardés (Setups libres, ou reliés à leur jeu).
 */
if (!load<boolean>("migrations.jeux", false)) {
  if (ALL_APPS.some((a) => a.id === "jeux")) {
    if (!isAppInstalled("jeux")) installApp("jeux");
    save("apps.installed", load<string[]>("apps.installed", []).filter((id) => id !== "mood-auto"));
    save("modules.installed", load<string[]>("modules.installed", []).filter((id) => id !== "mood-launcher"));
    updateSettings((x) => {
      const at = x.nav.order.indexOf("mood-auto");
      x.nav.order = x.nav.order.filter((id) => id !== "jeux");
      if (at >= 0) x.nav.order.splice(x.nav.order.indexOf("mood-auto"), 1, "jeux");
      else {
        const i = x.nav.order.indexOf("systeme");
        x.nav.order.splice(i >= 0 ? i + 1 : x.nav.order.length, 0, "jeux");
      }
      x.nav.hidden = x.nav.hidden.filter((id) => id !== "jeux" && id !== "mood-auto");
    });
  }
  // Dispositions enregistrées (Accueil, Bureaux et leurs sauvegardes).
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !/^essentials\.(board\.[^]*\.(layout|slots)|home\.(layout|slots))$/.test(key)) continue;
      const raw = localStorage.getItem(key);
      if (raw?.includes('"mood-launcher"')) localStorage.setItem(key, raw.split('"mood-launcher"').join('"games-carousel"'));
    }
  } catch {
    /* stockage indisponible */
  }
  save("migrations.jeux", true);
}

/** Dessin : installé (visible dans Toutes les apps), sans prendre de place dans la barre. */
if (!load<boolean>("migrations.dessin", false)) {
  if (ALL_APPS.some((a) => a.id === "dessin") && !isAppInstalled("dessin")) {
    installApp("dessin");
    updateSettings((x) => {
      if (!x.nav.hidden.includes("dessin")) x.nav.hidden = [...x.nav.hidden, "dessin"];
    });
  }
  save("migrations.dessin", true);
}

// Lecteur Spotify choisi (Spotify ou Spotifast), transmis au cœur natif au démarrage.
invoke("spotify_player_set", { player: load<string>("data.spotify.player", "auto") }).catch(() => {});

// Spotify intégré (façon Spotifast) : nouvel onglet principal de l'app Spotify.
if (!load<boolean>("migrations.spotifyapp", false)) {
  if (isAppInstalled("spotify")) {
    addModuleToApp("spotify", "spotify-app");
    const ids = appModuleIds("spotify").filter((m) => m !== "spotify-app");
    save("app.spotify.modules", ["spotify-app", ...ids]);
  }
  save("migrations.spotifyapp", true);
}

if (!load<boolean>("migrations.perf", false)) {
  if (isAppInstalled("systeme")) addModuleToApp("systeme", "perf");
  else if (!isModuleInstalled("perf")) installModule("perf");
  save("migrations.perf", true);
}

/**
 * YouTube devient une app à part (avant : rangées dans Visionnage). Installée
 * et placée après Visionnage ; la clé YouTube, le pays et le choix « ouvrir
 * dans le navigateur » de Visionnage sont repris.
 */
if (!load<boolean>("migrations.youtube", false)) {
  if (ALL_APPS.some((a) => a.id === "youtube")) {
    if (!isAppInstalled("youtube")) installApp("youtube");
    updateSettings((x) => {
      x.nav.hidden = x.nav.hidden.filter((id) => id !== "youtube");
      if (!x.nav.order.includes("youtube")) {
        const i = x.nav.order.indexOf("visionnage");
        const j = i >= 0 ? i : x.nav.order.indexOf("social");
        x.nav.order.splice(j >= 0 ? j + 1 : x.nav.order.length, 0, "youtube");
      }
    });
    const V = "module.visionnage.";
    const Y = "module.youtube.";
    const key = load<string>(`${V}youtubeKey`, "").trim();
    if (key && !load<string>(`${Y}apiKey`, "")) save(`${Y}apiKey`, key);
    const cc = load<string>(`${V}country`, "");
    if (cc && !load<string>(`${Y}country`, "")) save(`${Y}country`, cc);
    if (load<boolean>(`${V}ytBrowser`, false)) save(`${Y}browser`, true);
    try {
      localStorage.removeItem(`essentials.${V}youtubeKey`);
      localStorage.removeItem(`essentials.${V}ytBrowser`);
    } catch {
      /* stockage indisponible */
    }
  }
  save("migrations.youtube", true);
}

/** Bureau : page libre, vide tant que l'utilisateur ne l'a pas remplie. Plusieurs Bureaux possibles. */
function renderDesk(el: HTMLElement, deskId = lastDesk()): Cleanup {
  const desk = getDesks().find((d) => d.id === deskId) ?? getDesks()[0];
  rememberDesk(desk.id);
  const c = renderBoard(el, {
    id: boardId(desk.id),
    title: hello(desk.name) + deskTabs(desk.id),
    modules: installedModules,
    defaults: [],
    scale: 2,
    empty: {
      title: `${desk.name} est vide`,
      text: "Place ici les modules que tu veux, où tu veux, à la taille que tu veux. Rien ne s'affiche tant que tu ne l'as pas personnalisé.",
    },
  });
  bindDeskTabs(el, desk.id, (id) => navigate(`desk:${id}`));
  return c;
}

/** En-tête des pages Accueil / Bureau : date + titre. */
function hello(title: string): string {
  const now = new Date();
  const d = `${now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })} · ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
  return `<div class="hello"><span class="hello-date">${esc(d)}</span><span class="home-greeting">${esc(title)}</span></div>`;
}

function greeting(): string {
  const { home } = getSettings();
  if (!home.greeting) return "";
  if (home.title) return hello(home.title);
  const h = new Date().getHours();
  return hello(h < 6 ? "Bonne nuit" : h < 18 ? "Bonjour" : "Bonsoir");
}

function drawNav() {
  const top = route.startsWith("desk") ? "desk" : route === "settings" || route.startsWith("customize") ? "customize" : route.split(":").slice(0, 2).join(":");
  const btn = (id: string, ico: string, label: string) =>
    `<button data-route="${id}" class="${id === top ? "active" : ""} ${id === "customize" && hasDevUpdate() ? "has-update" : ""}" title="${esc(label)}" aria-label="${esc(label)}"${id === top ? ' aria-current="page"' : ""}>
      <span class="icon">${ico}</span><span class="label">${esc(label)}</span></button>`;
  // Seules les apps sont dans le menu (celles choisies dans « Personnaliser »).
  const s = getSettings();
  nav.innerHTML =
    (s.nav.showHome ? btn("home", icon("home"), "Accueil") : "") +
    (s.nav.showDesk ? btn("desk", icon("desk"), "Bureau") : "") +
    `<div class="nav-sep">Apps</div>` +
    (s.nav.showAllApps ? btn("apps", icon("allapps"), "Toutes les apps") : "") +
    navApps(installedApps(), s).map((a) => btn(`app:${a.id}`, icon(a.id, 20, esc(a.icon)), a.name)).join("");
  navBottom.innerHTML =
    (s.nav.showLibrary ? btn("library", icon("library"), "Bibliothèque") : "") +
    (s.nav.showThemes ? btn("themes", icon("themes"), "Thèmes") : "") +
    btn("customize", icon("settings"), "Personnaliser");
  document.querySelectorAll<HTMLElement>(".sidebar [data-route]").forEach((b) => (b.onclick = () => navigate(b.dataset.route!)));
  // L'app ouverte reste visible quand la barre défile.
  const active = nav.querySelector<HTMLElement>("button.active");
  if (active && nav.scrollWidth > nav.clientWidth) {
    const left = active.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft;
    nav.scrollLeft = Math.max(0, left - (nav.clientWidth - active.offsetWidth) / 2);
  }
}

async function navigate(to: string) {
  cleanup?.();
  cleanup = null;
  page.innerHTML = "";
  page.className = "";
  page.scrollTop = 0;
  route = to;
  drawNav();

  const [kind, id, tab] = to.split(":");
  let result: Cleanup | Promise<Cleanup>;
  try {
    switch (kind) {
      case "library":
        result = renderLibrary(page);
        break;
      case "themes":
        result = renderThemes(page);
        break;
      case "customize":
        result = renderCustomize(page, id);
        break;
      case "settings":
        result = renderCustomize(page, "systeme");
        break;
      case "apps":
        result = renderAllApps(page, navigate);
        break;
      case "app":
        result = renderApp(page, id, tab);
        break;
      case "module": {
        const m = getModule(id);
        result = m?.full ? m.full(page, createContext(m, "full")) : undefined;
        break;
      }
      case "desk":
        page.classList.add("desk");
        result = renderDesk(page, id);
        break;
      default:
        page.classList.add("home");
        result = renderBoard(page, {
          id: "home", title: greeting(), modules: installedModules, defaults: HOME_DEFAULTS,
          minimal: { onCustomize: () => navigate("customize:accueil"), startEditing: kind === "home" && id === "edit" },
        });
    }
    const c = await result;
    if (typeof c === "function") {
      // Si on a changé de page pendant le chargement, on nettoie aussitôt.
      if (route === to) cleanup = c;
      else c();
    }
  } catch (e) {
    page.innerHTML += `<p class="error">Erreur : ${esc(String(e))}</p>`;
  }
}

setNavigate(navigate);
// Le logo ramène à l'Accueil (même quand le bouton Accueil est masqué de la barre).
{
  const logo = document.querySelector<HTMLElement>(".brand-dot");
  if (logo) {
    Object.assign(logo, { title: "Accueil", tabIndex: 0, role: "button" });
    logo.setAttribute("aria-label", "Accueil");
    logo.style.cursor = "pointer";
    logo.onclick = () => navigate("home");
    logo.onkeydown = (e) => (e.key === "Enter" || e.key === " ") && navigate("home");
  }
}

/** Effet « verre » de la fenêtre (Mica / Acrylique), appliqué par le cœur natif. */
let glassMode = "";
const applyGlass = () => {
  const m = getSettings().glass.mode;
  if (m === glassMode) return;
  glassMode = m;
  invoke("set_glass", { effect: m === "mica" || m === "acrylic" ? m : "none" }).catch(() => {});
};
applyGlass();
onSettingsChanged(applyGlass);
attachSearch(document.getElementById("search") as HTMLInputElement, navigate);
startAutoUpdate();
watchDevUpdates();
// Sobriété : veille des pages web cachées et mode jeu (réglages envoyés au cœur natif).
listenGameMode();
pushPerfSettings();
bindAppShortcuts((id) => (id === "search" ? openSearch() : navigate(id)));
onRegistryChanged(drawNav);
document.getElementById("collapse")!.onclick = () => document.body.classList.toggle("nav-collapsed");

// Ctrl+Maj+S : la capture est prise par le backend, on l'ouvre dans l'éditeur.
// « ⤢ Éditer » depuis la fenêtre de capture : on ouvre l'éditeur de l'app.
listen<{ path: string }>("screenshot-taken", (e) => {
  localStorage.setItem("essentials.module.screenshot.open", JSON.stringify(e.payload.path));
  if (isModuleInstalled("screenshot")) openModule("screenshot");
});

// Les raccourcis choisis par l'utilisateur (clip, enregistrement…) sont réappliqués au démarrage.
try {
  const keys = JSON.parse(localStorage.getItem("essentials.hotkeys") ?? "{}") as Record<string, string>;
  for (const [action, accelerator] of Object.entries(keys)) invoke("hotkey_set", { action, accelerator }).catch(() => {});
} catch {
  /* ignore */
}

// La touche de capture choisie par l'utilisateur est réappliquée au démarrage.
try {
  const hk = JSON.parse(localStorage.getItem("essentials.module.screenshot.hotkey") ?? "null");
  if (hk) invoke("screenshot_set_hotkey", { accelerator: hk }).catch(() => {});
} catch {
  /* ignore */
}

onSettingsChanged(drawNav);

// Mood Auto : raccourcis clavier, pages à ouvrir, moods lancés au démarrage.
listen<string>("mood-hotkey", (e) => {
  const mood = getMoods().find((m) => m.id === e.payload);
  if (mood) runMood(mood);
});
listen<string>("mood-page", (e) => navigate(e.payload));
listen<string>("navigate-to", (e) => navigate(e.payload));
// Étape « Lancer une playlist Spotify » d'un setup : lecture via l'API (ouvre Spotify si besoin).
listen<{ uri: string }>("mood-spotify", (e) => {
  const uri = e.payload.uri;
  if (!uri) return toast("Setup : aucune playlist Spotify choisie.", true);
  if (!isSpotifyConnected()) return toast("Setup : connecte Spotify dans l'app Spotify pour lancer la playlist.", true);
  const ctx = { invoke: (cmd: string, args?: Record<string, unknown>) => invoke(cmd, args), toast } as unknown as Parameters<typeof playOn>[0];
  playOn(ctx, /:track:/.test(uri) ? { uris: [uri] } : { context_uri: uri });
});
for (const m of getMoods()) {
  if (m.hotkey) invoke("hotkey_set", { action: `mood:${m.id}`, accelerator: m.hotkey }).catch(() => {});
}
const startupMoods = getMoods().filter((m) => m.onStartup);
if (startupMoods.length) setTimeout(async () => {
  for (const m of startupMoods) await runMood(m);
}, 2500);

// Page de démarrage choisie par l'utilisateur (si elle existe encore).
const pending = load<string>("layer.openRoute", "");
if (pending) save("layer.openRoute", "");
const start = pending || getSettings().startPage;
const [k, id] = start.split(":");
navigate(k === "app" && !installedApps().some((a) => a.id === id) ? "home" : start || "home");

// Setup demandé par un raccourci du Bureau (app lancée avec « --setup <id> »).
invoke<string | null>("launch_setup").then((id) => {
  const m = id ? getMoods().find((x) => x.id === id) : null;
  if (m) setTimeout(() => runMood(m), 800);
}).catch(() => {});

// Accueil sur le Bureau Windows : remis en place au lancement s'il était activé.
if (load<boolean>("layer.enabled", false)) invoke("desktop_layer_show").catch(() => {});
