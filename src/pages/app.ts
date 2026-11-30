/**
 * Page d'une app : sous-onglets « Vue d'ensemble » (grille de widgets de ses
 * modules) + un onglet par module ayant une vue complète. L'utilisateur peut
 * ajouter ou retirer des modules de l'app.
 */

import {
  addModuleToApp, appModuleIds, createContext, getApp, getModule, installedModules, navigate, removeModuleFromApp,
} from "../core/registry";
import type { Cleanup } from "../core/types";
import { esc, modal } from "../core/ui";
import { renderBoard, SIZE_PRESETS, type WidgetItem } from "./board";

/** Disposition par défaut de la vue d'ensemble : widgets des modules, en lignes. */
function defaultLayout(moduleIds: string[]): Omit<WidgetItem, "id">[] {
  const out: Omit<WidgetItem, "id">[] = [];
  let x = 0;
  let y = 0;
  for (const id of moduleIds) {
    const m = getModule(id);
    if (!m?.widgets) continue;
    const size = m.widgets.medium ? "medium" : m.widgets.small ? "small" : "large";
    const { w, h } = SIZE_PRESETS[size];
    if (x + w > 12) ((x = 0), (y += 3));
    out.push({ module: id, x, y, w, h });
    x += w;
  }
  return out;
}

export function renderApp(page: HTMLElement, appId: string, tab?: string): Cleanup {
  const app = getApp(appId);
  if (!app) {
    page.innerHTML = `<p class="error">App introuvable.</p>`;
    return;
  }
  const ids = appModuleIds(appId);
  const withFull = ids.map((id) => getModule(id)!).filter((m) => m.full);
  const hasWidgets = ids.some((id) => getModule(id)?.widgets);
  const current = tab ?? app.defaultTab ?? "overview";
  const active = current === "overview" && hasWidgets ? "overview" : withFull.find((m) => m.id === current)?.id ?? (hasWidgets ? "overview" : withFull[0]?.id);

  page.classList.add("app-page");
  page.innerHTML = `
    <div class="app-tabs">
      <span class="app-name">${esc(app.icon)} ${esc(app.name)}</span>
      ${hasWidgets ? `<button class="tab ${active === "overview" ? "active" : ""}" data-tab="overview">Vue d'ensemble</button>` : ""}
      ${withFull.map((m) => `<button class="tab ${active === m.id ? "active" : ""}" data-tab="${m.id}">${esc(m.icon)} ${esc(m.name)}</button>`).join("")}
      <span class="grow"></span>
      <button class="icon-btn" id="manage" title="Modules de l'app">⚙</button>
    </div>
    <div class="app-content"></div>`;

  page.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => {
    b.onclick = () => navigate(`app:${appId}:${b.dataset.tab}`);
  });
  page.querySelector<HTMLElement>("#manage")!.onclick = () => manage(appId);

  const content = page.querySelector<HTMLElement>(".app-content")!;
  let cleanup: Cleanup;
  let stale = false;

  if (!active) {
    content.innerHTML = `<p class="muted">Cette app n'a aucun module. Clique sur ⚙ pour en ajouter.</p>`;
  } else if (active === "overview") {
    cleanup = renderBoard(content, {
      id: `app.${appId}`,
      appId,
      modules: () => appModuleIds(appId).map((id) => getModule(id)!),
      defaults: defaultLayout(ids),
    });
  } else {
    const m = getModule(active)!;
    Promise.resolve(m.full!(content, createContext(m, "full", appId)))
      .then((c) => {
        if (stale && typeof c === "function") c();
        else cleanup = c;
      })
      .catch((e) => (content.innerHTML += `<p class="error">Erreur : ${esc(String(e))}</p>`));
  }

  return () => {
    stale = true;
    if (typeof cleanup === "function") cleanup();
    page.classList.remove("app-page");
  };
}

/** Fenêtre « Modules de l'app » : ajouter / retirer / réordonner. */
function manage(appId: string) {
  const app = getApp(appId)!;
  const draw = () => {
    const inApp = appModuleIds(appId);
    const others = installedModules().filter((m) => !inApp.includes(m.id));
    body.innerHTML = `
      <h3>Dans l'app</h3>
      ${inApp.map((id) => {
        const m = getModule(id)!;
        return `<div class="picker-row"><span class="picker-icon">${esc(m.icon)}</span>
          <div class="grow"><strong>${esc(m.name)}</strong><div class="sub">${esc(m.description)}</div></div>
          <button class="chip danger" data-rm="${m.id}">Retirer</button></div>`;
      }).join("") || `<p class="muted">Aucun module.</p>`}
      <h3>Ajouter un module installé</h3>
      ${others.map((m) => `<div class="picker-row"><span class="picker-icon">${esc(m.icon)}</span>
          <div class="grow"><strong>${esc(m.name)}</strong><div class="sub">${esc(m.description)}</div></div>
          <button class="chip" data-add="${m.id}">Ajouter</button></div>`).join("") || `<p class="muted">Tous les modules installés sont déjà dans l'app.</p>`}
      <p class="sub mt">D'autres modules sont disponibles dans la <a href="#" id="lib">Bibliothèque</a>.</p>`;
    body.querySelectorAll<HTMLElement>("[data-rm]").forEach((b) => (b.onclick = () => (removeModuleFromApp(appId, b.dataset.rm!), draw())));
    body.querySelectorAll<HTMLElement>("[data-add]").forEach((b) => (b.onclick = () => (addModuleToApp(appId, b.dataset.add!), draw())));
    body.querySelector<HTMLElement>("#lib")!.onclick = (e) => {
      e.preventDefault();
      close();
      navigate("library");
    };
  };
  const { el: body, close } = modal(`Modules de « ${app.name} »`, "");
  draw();
  // À la fermeture, on redessine l'app pour refléter les changements.
  const obs = new MutationObserver(() => {
    if (!body.isConnected) {
      obs.disconnect();
      navigate(`app:${appId}`);
    }
  });
  obs.observe(document.body, { childList: true });
}
