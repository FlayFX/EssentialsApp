/**
 * Accueil sur le Bureau Windows : l'app, transparente, posée sur le fond
 * d'écran et sous toutes les fenêtres. On y choisit l'espace affiché
 * (Accueil ou un des Bureaux) ; le reste s'ouvre dans l'app.
 *
 * Les clics sur le vide passent au Bureau Windows (icônes, clic droit) :
 * on regarde en continu si la souris est au-dessus d'un module.
 */

import { invoke } from "@tauri-apps/api/core";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "./bento.css";
import "@fontsource/jetbrains-mono/500.css";
import logo from "./assets/logo.svg?raw";
import { HOME_DEFAULTS } from "./core/defaults";
import { icon } from "./core/icons";
import { installedModules, setNavigate } from "./core/registry";
import { applySettings, getSettings } from "./core/settings";
import { load, save } from "./core/storage";
import { applyTheme, currentTheme } from "./core/themes";
import type { Cleanup } from "./core/types";
import { esc } from "./core/ui";
import { listenGameMode } from "./core/gamemode";
import { renderBoard } from "./pages/board";
import { boardId, getDesks } from "./pages/desks";
import { attachSearch, openSearch } from "./shared/search";

const page = document.getElementById("layer-page")!;
const tabs = document.getElementById("layer-tabs")!;
const BOARD = "layer.board";

const restyle = () => {
  applyTheme(currentTheme());
  applySettings(getSettings());
};
restyle();
// Mode jeu : la couche est cachée par le cœur natif ; ici, plus de rafraîchissements.
listenGameMode();
document.getElementById("layer-logo")!.innerHTML = logo.replace("<svg ", '<svg class="brand-logo" aria-hidden="true" ');
document.getElementById("layer-search")!.innerHTML = icon("search", 18);
document.getElementById("layer-open")!.textContent = "Ouvrir l'app";
document.getElementById("layer-hide")!.innerHTML = "×";

/** Ouvre une page dans l'app (recréée si elle avait été fermée). */
const openInApp = (route: string) => {
  save("layer.openRoute", route);
  invoke("open_main", { route }).catch(() => {});
};

let cleanup: Cleanup = undefined;
let current = load<string>(BOARD, "home");

function show(board: string) {
  if (!(board === "home" || getDesks().some((d) => d.id === board))) board = "home";
  current = board;
  save(BOARD, board);
  if (typeof cleanup === "function") cleanup();
  page.innerHTML = "";
  page.className = board === "home" ? "home" : "desk";
  const desk = getDesks().find((d) => d.id === board);
  cleanup = renderBoard(page, desk
    ? { id: boardId(desk.id), title: "", modules: installedModules, defaults: [], scale: 2, empty: { title: `${desk.name} est vide`, text: "Ajoute des modules avec « Personnaliser »." } }
    : { id: "home", title: "", modules: installedModules, defaults: HOME_DEFAULTS }) as Cleanup;
  drawTabs();
}

function drawTabs() {
  const items = [{ id: "home", name: "Accueil" }, ...getDesks()];
  tabs.innerHTML = items
    .map((d) => `<button class="layer-tab ${d.id === current ? "on" : ""}" data-board="${esc(d.id)}" aria-pressed="${d.id === current}">${esc(d.name)}</button>`)
    .join("");
  tabs.querySelectorAll<HTMLElement>("[data-board]").forEach((b) => (b.onclick = () => b.dataset.board !== current && show(b.dataset.board!)));
}

/** Les liens des modules : l'Accueil et les Bureaux changent ici, le reste s'ouvre dans l'app. */
const navigate = (route: string) => {
  if (route === "home") return show("home");
  if (route === "desk") return show(getDesks()[0].id);
  if (route.startsWith("desk:")) return show(route.slice(5));
  openInApp(route);
};
setNavigate(navigate);

// Recherche : la couche passe devant le temps de taper, puis retourne au fond.
attachSearch(null, navigate, { onClose: () => invoke("desktop_layer_front", { front: false }).catch(() => {}) });
document.getElementById("layer-search")!.onclick = () => {
  invoke("desktop_layer_front", { front: true }).catch(() => {});
  openSearch();
};
document.getElementById("layer-open")!.onclick = () => openInApp(current === "home" ? "home" : `desk:${current}`);
document.getElementById("layer-hide")!.onclick = () => {
  save("layer.enabled", false);
  invoke("desktop_layer_hide");
};

// ---- Clics : pour l'app sur les modules, pour Windows sur le vide.
const INTERACTIVE = ".grid-stack-item, .layer-bar, .board-toolbar, .modal-backdrop, .ctx-menu, .palette-backdrop:not([hidden]), .lightbox, .toast";
let through = true;
async function track() {
  try {
    const c = await invoke<{ x: number; y: number } | null>("desktop_layer_cursor");
    // Fenêtre ou menu ouvert, ou mode personnalisation : tout est pour l'app.
    const busy = !!document.querySelector(".modal-backdrop, .ctx-menu, .palette-backdrop:not([hidden]), .board.editing");
    const zoom = Number(getComputedStyle(document.body).zoom) || 1;
    const hit = c ? document.elementFromPoint(c.x / zoom, c.y / zoom)?.closest(INTERACTIVE) : null;
    const want = !(busy || hit);
    if (want !== through) {
      through = want;
      await invoke("desktop_layer_passthrough", { through });
    }
  } catch {
    /* fenêtre en cours de fermeture */
  }
  setTimeout(track, 60);
}
track();

// ---- Ce qui change dans l'app (disposition, thème, Bureaux) se voit ici aussi.
window.addEventListener("storage", (e) => {
  const k = e.key ?? "";
  if (k.includes("settings") || k.includes("theme")) restyle();
  if (k === "essentials.desks") drawTabs();
  if (k === `essentials.${BOARD}` && e.newValue) {
    const b = JSON.parse(e.newValue) as string;
    if (b !== current) show(b);
  }
  const editing = !!document.querySelector(".board.editing");
  if (!editing && (k === `essentials.board.${current === "home" ? "home" : boardId(current)}.layout` || k.startsWith("essentials.installed"))) show(current);
});

show(current);
