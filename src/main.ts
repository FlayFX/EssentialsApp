import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  createContext, getModule, isModuleInstalled, openModule, installedApps, installedModules, onRegistryChanged, setNavigate,
} from "./core/registry";
import { getMoods, runMood } from "./shared/moods";
import { applySettings, getSettings, navApps, onSettingsChanged } from "./core/settings";
import { applyTheme, currentTheme } from "./core/themes";
import type { Cleanup } from "./core/types";
import { esc } from "./core/ui";
import { renderApp } from "./pages/app";
import { renderBoard, type WidgetItem } from "./pages/board";
import { renderLibrary } from "./pages/library";
import { renderCustomize } from "./pages/customize";
import { renderThemes } from "./pages/themes";

applyTheme(currentTheme());
applySettings();

const page = document.getElementById("page")!;
const nav = document.getElementById("nav")!;
const navBottom = document.getElementById("nav-bottom")!;

/**
 * Routes :
 *   home · library · themes
 *   app:<appId>[:<onglet>]   onglet = "overview" ou id d'un module
 *   module:<moduleId>        vue complète d'un module autonome
 */
let route = "home";
let cleanup: (() => void) | null = null;

const HOME_DEFAULTS: Omit<WidgetItem, "id">[] = [
  { module: "clock", x: 0, y: 0, w: 3, h: 2 },
  { module: "system", x: 3, y: 0, w: 6, h: 2 },
  { module: "cleaner", x: 9, y: 0, w: 3, h: 2 },
  { module: "launcher", x: 0, y: 2, w: 7, h: 4 },
  { module: "tasks", x: 7, y: 2, w: 5, h: 4 },
  { module: "clipboard", x: 0, y: 6, w: 6, h: 3 },
];

/** Bureau : espace vide façon HUD pour composer ses modules librement. */
function renderDesk(el: HTMLElement): Cleanup {
  const title = `<div class="desk-title"><span class="desk-name">Bureau</span><span class="desk-clock" id="desk-clock"></span></div>`;
  const stop = renderBoard(el, { id: "desk", title, modules: installedModules, defaults: [], scale: 2 });
  const clock = () => {
    const c = el.querySelector("#desk-clock");
    if (c) c.textContent = new Date().toLocaleString("fr-FR", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  };
  clock();
  const t = setInterval(clock, 1000);
  return () => {
    clearInterval(t);
    if (typeof stop === "function") stop();
  };
}

function greeting(): string {
  const { home } = getSettings();
  if (!home.greeting) return "";
  if (home.title) return `<span class="home-greeting">${esc(home.title)}</span>`;
  const h = new Date().getHours();
  return `<span class="home-greeting">${h < 6 ? "Bonne nuit" : h < 18 ? "Bonjour" : "Bonsoir"}</span>`;
}

function drawNav() {
  const top = route.split(":").slice(0, 2).join(":");
  const btn = (id: string, icon: string, label: string) =>
    `<button data-route="${id}" class="${id === top ? "active" : ""}" title="${esc(label)}">
      <span class="icon">${esc(icon)}</span><span class="label">${esc(label)}</span></button>`;
  // Seules les apps sont dans le menu (celles choisies dans « Personnaliser »).
  const s = getSettings();
  nav.innerHTML =
    (s.nav.showHome ? btn("home", "⌂", "Accueil") : "") +
    (s.nav.showDesk ? btn("desk", "◈", "Bureau") : "") +
    `<div class="nav-sep">Apps</div>` +
    navApps(installedApps(), s).map((a) => btn(`app:${a.id}`, a.icon, a.name)).join("");
  navBottom.innerHTML =
    btn("library", "▦", "Bibliothèque") + btn("themes", "◐", "Thèmes") + btn("customize", "✎", "Personnaliser");
  document.querySelectorAll<HTMLElement>(".sidebar [data-route]").forEach((b) => (b.onclick = () => navigate(b.dataset.route!)));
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
        result = renderCustomize(page);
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
        result = renderDesk(page);
        break;
      default:
        page.classList.add("home");
        result = renderBoard(page, { id: "home", title: greeting(), modules: installedModules, defaults: HOME_DEFAULTS });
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
for (const m of getMoods()) {
  if (m.hotkey) invoke("hotkey_set", { action: `mood:${m.id}`, accelerator: m.hotkey }).catch(() => {});
}
const startupMoods = getMoods().filter((m) => m.onStartup);
if (startupMoods.length) setTimeout(async () => {
  for (const m of startupMoods) await runMood(m);
}, 2500);

// Page de démarrage choisie par l'utilisateur (si elle existe encore).
const start = getSettings().startPage;
const [k, id] = start.split(":");
navigate(k === "app" && !installedApps().some((a) => a.id === id) ? "home" : start || "home");
