import type { EssentialsModule } from "../../core/types";
import { pageHeader } from "../../core/ui";
import { bindSettings, crosshairSvg, DEFAULT_CONFIG, loadConfig, overlayButton, saveConfig, settingsForm } from "../../shared/overlay";

const module: EssentialsModule = {
  id: "crosshair",
  name: "Viseur",
  description: "Un viseur personnalisé affiché au centre de l'écran, par-dessus tes jeux.",
  icon: "🎯",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["gaming"],
  category: "jeu",
  permissions: ["overlay"],

  full: (el, ctx) => {
    const draw = () => {
      el.innerHTML =
        pageHeader("Viseur", "Forme, couleur, taille et position", `<button class="btn" id="ov"></button>`) +
        `<p class="note">L'overlay fonctionne avec les jeux en mode <b>fenêtré plein écran / sans bordure</b>.</p>
        <div class="gaming">
          <section class="panel"><div class="xh-stage"><div class="xh-preview">${crosshairSvg(loadConfig().crosshair)}</div></div>
            ${settingsForm("crosshair", [{ key: "enabled", label: "Afficher le viseur", type: "check" }, { key: "outline", label: "Contour noir", type: "check" }])}
          </section>
          <section class="panel">
            ${settingsForm("crosshair", [
              { key: "style", label: "Style", type: "select", options: [["cross", "Croix"], ["cross-dot", "Croix + point"], ["dot", "Point"], ["circle", "Cercle"], ["t", "T"]] },
              { key: "color", label: "Couleur", type: "color" },
              { key: "size", label: "Longueur", type: "range", min: 1, max: 40 },
              { key: "thickness", label: "Épaisseur", type: "range", min: 1, max: 10 },
              { key: "gap", label: "Écart", type: "range", min: 0, max: 20 },
              { key: "opacity", label: "Opacité", type: "range", min: 0.1, max: 1, step: 0.05 },
              { key: "offsetX", label: "Décalage horizontal", type: "range", min: -300, max: 300 },
              { key: "offsetY", label: "Décalage vertical", type: "range", min: -300, max: 300 },
            ])}
            <button class="btn secondary" id="reset">Réinitialiser</button>
          </section>
        </div>`;
      bindSettings(el, (cfg) => (el.querySelector(".xh-stage .xh-preview")!.innerHTML = crosshairSvg(cfg.crosshair)));
      el.querySelector<HTMLElement>("#reset")!.onclick = () => {
        saveConfig({ ...loadConfig(), crosshair: DEFAULT_CONFIG.crosshair });
        stop();
        draw();
      };
      stop = overlayButton(el.querySelector<HTMLButtonElement>("#ov")!, ctx);
    };
    let stop = () => {};
    draw();
    return () => stop();
  },

  widgets: {
    small: (el, ctx) => {
      el.innerHTML = `<div class="overlay-toggle"><div class="xh-preview small">${crosshairSvg(loadConfig().crosshair)}</div>
        <button class="btn small"></button></div>`;
      return overlayButton(el.querySelector("button")!, ctx);
    },
  },
};

export default module;
