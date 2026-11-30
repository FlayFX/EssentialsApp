import { createContext, getModule, installedModules, onModulesChanged, setNavigate } from "./core/registry";
import { applyTheme, currentTheme } from "./core/themes";
import type { Cleanup } from "./core/types";
import { esc } from "./core/ui";
import { renderHome } from "./pages/home";
import { renderLibrary } from "./pages/library";
import { renderThemes } from "./pages/themes";

applyTheme(currentTheme());

const page = document.getElementById("page")!;
const nav = document.getElementById("nav")!;
const navBottom = document.getElementById("nav-bottom")!;
let current = "home";
let cleanup: (() => void) | null = null;

const CORE_PAGES: Record<string, { label: string; icon: string; render: (el: HTMLElement) => Cleanup }> = {
  home: { label: "Accueil", icon: "⌂", render: renderHome },
  library: { label: "Bibliothèque", icon: "▦", render: renderLibrary },
  themes: { label: "Thèmes", icon: "◐", render: renderThemes },
};

function drawNav() {
  const btn = (id: string, icon: string, label: string) =>
    `<button data-page="${id}" class="${id === current ? "active" : ""}" title="${esc(label)}">
      <span class="icon">${esc(icon)}</span><span class="label">${esc(label)}</span></button>`;
  nav.innerHTML =
    btn("home", CORE_PAGES.home.icon, CORE_PAGES.home.label) +
    `<div class="nav-sep">Modules</div>` +
    installedModules().map((m) => btn(m.id, m.icon, m.name)).join("");
  navBottom.innerHTML =
    btn("library", CORE_PAGES.library.icon, CORE_PAGES.library.label) +
    btn("themes", CORE_PAGES.themes.icon, CORE_PAGES.themes.label);
  document.querySelectorAll<HTMLElement>(".sidebar [data-page]").forEach((b) => {
    b.onclick = () => navigate(b.dataset.page!);
  });
}

async function navigate(id: string) {
  cleanup?.();
  cleanup = null;
  page.innerHTML = "";
  page.className = "";
  page.scrollTop = 0;

  const core = CORE_PAGES[id];
  const mod = core ? undefined : getModule(id);
  current = core || mod ? id : "home";
  drawNav();

  try {
    const result = core
      ? core.render(page)
      : await mod!.page(page, createContext(mod!, "page"));
    // Si l'utilisateur a changé de page pendant le chargement, on nettoie aussitôt.
    if (typeof result === "function") {
      if (current === id) cleanup = result;
      else result();
    }
  } catch (e) {
    page.innerHTML += `<p class="error">Erreur : ${esc(String(e))}</p>`;
  }
}

setNavigate(navigate);
onModulesChanged(drawNav);

document.getElementById("collapse")!.onclick = () => document.body.classList.toggle("nav-collapsed");

navigate("home");
