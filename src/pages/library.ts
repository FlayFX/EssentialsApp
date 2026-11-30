/** Bibliothèque : installer / retirer des modules. */

import { PERMISSION_LABELS } from "../core/permissions";
import { ALL_MODULES, install, isInstalled, isSupported, uninstall } from "../core/registry";
import type { Cleanup } from "../core/types";
import { esc, modal, pageHeader, toast } from "../core/ui";

const PLATFORM_LABELS = { windows: "Windows", macos: "macOS", linux: "Linux" };

export function renderLibrary(page: HTMLElement): Cleanup {
  let filter: "all" | "installed" | "available" = "all";

  function draw() {
    const list = ALL_MODULES.filter((m) =>
      filter === "all" ? true : filter === "installed" ? isInstalled(m.id) : !isInstalled(m.id),
    );
    page.innerHTML =
      pageHeader(
        "Bibliothèque",
        "Ajoute ou retire des modules : ils apparaissent aussitôt dans le menu et l'accueil",
      ) +
      `<div class="tabs">
        ${(["all", "installed", "available"] as const)
          .map(
            (f) =>
              `<button class="tab ${filter === f ? "active" : ""}" data-f="${f}">${
                { all: "Tous", installed: "Installés", available: "Disponibles" }[f]
              }</button>`,
          )
          .join("")}
      </div>
      <div class="lib-grid">
        ${list
          .map((m) => {
            const inst = isInstalled(m.id);
            const ok = isSupported(m);
            const sizes = Object.keys(m.widgets ?? {}).length;
            return `<article class="lib-card">
              <div class="lib-top">
                <span class="lib-icon">${esc(m.icon)}</span>
                <div class="grow">
                  <h3>${esc(m.name)}</h3>
                  <div class="sub">${esc(m.author)} · v${esc(m.version)} · ${esc(m.category)}</div>
                </div>
                ${m.status === "preview" ? `<span class="badge">En développement</span>` : ""}
              </div>
              <p>${esc(m.description)}</p>
              <div class="sub">${sizes ? `Page + ${sizes} widget${sizes > 1 ? "s" : ""}` : "Page uniquement"}
                ${m.platforms ? ` · ${m.platforms.map((p) => PLATFORM_LABELS[p]).join(", ")}` : ""}</div>
              <div class="lib-actions">
                <button class="chip" data-info="${m.id}">Détails</button>
                ${
                  !ok
                    ? `<span class="muted">Non disponible sur ce système</span>`
                    : inst
                      ? `<button class="btn secondary" data-remove="${m.id}">Retirer</button>`
                      : `<button class="btn" data-install="${m.id}">Installer</button>`
                }
              </div>
            </article>`;
          })
          .join("")}
      </div>
      <p class="note">Tu veux créer ton propre module ? Tout est expliqué dans <code>docs/MODULES.md</code> du dépôt GitHub.
      Les modules de la communauté sont ajoutés ici après vérification par l'équipe.</p>`;

    page.querySelectorAll<HTMLElement>("[data-f]").forEach(
      (b) => (b.onclick = () => ((filter = b.dataset.f as typeof filter), draw())),
    );
    page.querySelectorAll<HTMLElement>("[data-install]").forEach((b) => {
      b.onclick = () => {
        const m = ALL_MODULES.find((x) => x.id === b.dataset.install)!;
        install(m.id);
        toast(`${m.name} installé`);
        draw();
      };
    });
    page.querySelectorAll<HTMLElement>("[data-remove]").forEach((b) => {
      b.onclick = () => {
        const m = ALL_MODULES.find((x) => x.id === b.dataset.remove)!;
        uninstall(m.id);
        toast(`${m.name} retiré`);
        draw();
      };
    });
    page.querySelectorAll<HTMLElement>("[data-info]").forEach((b) => {
      b.onclick = () => {
        const m = ALL_MODULES.find((x) => x.id === b.dataset.info)!;
        modal(
          `${m.icon} ${m.name}`,
          `<p>${esc(m.description)}</p>
          <p class="sub">Auteur : ${esc(m.author)} · Version ${esc(m.version)}</p>
          <h3>Permissions demandées</h3>
          ${
            m.permissions?.length
              ? `<ul>${m.permissions.map((p) => `<li>${PERMISSION_LABELS[p]}</li>`).join("")}</ul>`
              : `<p class="muted">Aucune : ce module n'accède pas à ton système.</p>`
          }`,
        );
      };
    });
  }

  draw();
}
