/** Bibliothèque : installer / retirer des apps et des modules. */

import { PERMISSION_LABELS } from "../core/permissions";
import {
  ALL_APPS, ALL_MODULES, getApp, getModule, installApp, installModule, isAppInstalled, isModuleInstalled, isSupported,
  uninstallApp, uninstallModule,
} from "../core/registry";
import type { AppDefinition, Cleanup, EssentialsModule } from "../core/types";
import { esc, modal, pageHeader, toast } from "../core/ui";

const PLATFORM_LABELS = { windows: "Windows", macos: "macOS", linux: "Linux" };
type Kind = "apps" | "modules";
type Filter = "all" | "installed" | "available";

let kind: Kind = "apps";
let filter: Filter = "all";

function badge(x: { status?: string }) {
  return x.status === "preview" ? `<span class="badge">En développement</span>` : "";
}

function appCard(a: AppDefinition): string {
  const inst = isAppInstalled(a.id);
  const mods = a.modules.map((id) => getModule(id)).filter(Boolean) as EssentialsModule[];
  return `<article class="lib-card">
    <div class="lib-top"><span class="lib-icon">${esc(a.icon)}</span>
      <div class="grow"><h3>${esc(a.name)}</h3><div class="sub">App · ${esc(a.author)} · v${esc(a.version)}</div></div>${badge(a)}</div>
    <p>${esc(a.description)}</p>
    <div class="chips">${mods.map((m) => `<span class="mini-chip">${esc(m.icon)} ${esc(m.name)}</span>`).join("")}</div>
    <div class="lib-actions">
      <button class="chip" data-info="app:${a.id}">Détails</button>
      ${!isSupported(a) ? `<span class="muted">Non disponible sur ce système</span>`
        : inst ? `<button class="btn secondary" data-un-app="${a.id}">Retirer</button>`
        : `<button class="btn" data-in-app="${a.id}">Installer</button>`}
    </div>
  </article>`;
}

function moduleCard(m: EssentialsModule): string {
  const inst = isModuleInstalled(m.id);
  const sizes = Object.keys(m.widgets ?? {}).length;
  const apps = (m.apps ?? []).map((id) => getApp(id)?.name).filter(Boolean);
  return `<article class="lib-card">
    <div class="lib-top"><span class="lib-icon">${esc(m.icon)}</span>
      <div class="grow"><h3>${esc(m.name)}</h3><div class="sub">Module · ${esc(m.author)} · v${esc(m.version)}</div></div>${badge(m)}</div>
    <p>${esc(m.description)}</p>
    <div class="sub">${[m.full ? "Vue complète" : "", sizes ? `${sizes} format${sizes > 1 ? "s" : ""} pour l'accueil` : ""].filter(Boolean).join(" + ")}
      · ${apps.length ? `Dans : ${apps.map((a) => esc(a!)).join(", ")}` : "Autonome (accueil)"}</div>
    <div class="lib-actions">
      <button class="chip" data-info="module:${m.id}">Détails</button>
      ${!isSupported(m) ? `<span class="muted">Non disponible sur ce système</span>`
        : inst ? `<button class="btn secondary" data-un-mod="${m.id}">Retirer</button>`
        : `<button class="btn" data-in-mod="${m.id}">Installer</button>`}
    </div>
  </article>`;
}

export function renderLibrary(page: HTMLElement): Cleanup {
  function draw() {
    const pass = (installed: boolean) => (filter === "all" ? true : filter === "installed" ? installed : !installed);
    const cards =
      kind === "apps"
        ? ALL_APPS.filter((a) => pass(isAppInstalled(a.id))).map(appCard)
        : ALL_MODULES.filter((m) => pass(isModuleInstalled(m.id))).map(moduleCard);
    page.innerHTML =
      pageHeader("Bibliothèque", "Une app est un onglet qui regroupe des modules. Un module est un conteneur que tu peux placer dans une app ou sur l'accueil.") +
      `<div class="tabs">
        <button class="tab ${kind === "apps" ? "active" : ""}" data-kind="apps">Apps (${ALL_APPS.length})</button>
        <button class="tab ${kind === "modules" ? "active" : ""}" data-kind="modules">Modules (${ALL_MODULES.length})</button>
        <span class="tab-sep"></span>
        ${(["all", "installed", "available"] as const).map((f) =>
          `<button class="tab small ${filter === f ? "active" : ""}" data-f="${f}">${{ all: "Tous", installed: "Installés", available: "Disponibles" }[f]}</button>`).join("")}
      </div>
      <div class="lib-grid">${cards.join("") || `<p class="muted">Rien à afficher.</p>`}</div>
      <p class="note">Tu veux créer ta propre app ou ton propre module ? Tout est expliqué dans <code>docs/APPS.md</code> et
      <code>docs/MODULES.md</code> du dépôt GitHub. Les contributions de la communauté arrivent ici après vérification par l'équipe.</p>`;

    page.querySelectorAll<HTMLElement>("[data-kind]").forEach((b) => (b.onclick = () => ((kind = b.dataset.kind as Kind), draw())));
    page.querySelectorAll<HTMLElement>("[data-f]").forEach((b) => (b.onclick = () => ((filter = b.dataset.f as Filter), draw())));
    const act = (sel: string, fn: (id: string) => void, msg: (id: string) => string) =>
      page.querySelectorAll<HTMLElement>(`[${sel}]`).forEach((b) => {
        b.onclick = () => {
          const id = b.getAttribute(sel)!;
          fn(id);
          toast(msg(id));
          draw();
        };
      });
    act("data-in-app", installApp, (id) => `${getApp(id)!.name} installée`);
    act("data-un-app", uninstallApp, (id) => `${getApp(id)!.name} retirée`);
    act("data-in-mod", installModule, (id) => `${getModule(id)!.name} installé`);
    act("data-un-mod", uninstallModule, (id) => `${getModule(id)!.name} retiré`);
    page.querySelectorAll<HTMLElement>("[data-info]").forEach((b) => (b.onclick = () => details(b.dataset.info!)));
  }

  draw();
}

function details(ref: string) {
  const [type, id] = ref.split(":");
  if (type === "app") {
    const a = getApp(id)!;
    modal(`${a.icon} ${a.name}`, `<p>${esc(a.description)}</p><p class="sub">App · ${esc(a.author)} · v${esc(a.version)}</p>
      <h3>Modules inclus</h3><ul>${a.modules.map((mid) => {
        const m = getModule(mid);
        return m ? `<li>${esc(m.icon)} <b>${esc(m.name)}</b> : ${esc(m.description)}</li>` : "";
      }).join("")}</ul>
      ${a.platforms ? `<p class="sub">Systèmes : ${a.platforms.map((p) => PLATFORM_LABELS[p]).join(", ")}</p>` : ""}`);
  } else {
    const m = getModule(id)!;
    modal(`${m.icon} ${m.name}`, `<p>${esc(m.description)}</p><p class="sub">Module · ${esc(m.author)} · v${esc(m.version)}</p>
      <h3>Permissions demandées</h3>
      ${m.permissions?.length ? `<ul>${m.permissions.map((p) => `<li>${PERMISSION_LABELS[p]}</li>`).join("")}</ul>`
        : `<p class="muted">Aucune : ce module n'accède pas à ton système.</p>`}`);
  }
}
