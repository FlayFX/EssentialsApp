import type { EssentialsModule } from "../../core/types";
import { pageHeader } from "../../core/ui";
import { bindSettings, DEFAULT_CONFIG, loadConfig, overlayButton, saveConfig, settingsForm } from "../../shared/overlay";

const module: EssentialsModule = {
  id: "game-stats",
  name: "Infos à l'écran",
  description: "Heure, processeur et mémoire affichés dans un coin de l'écran pendant tes parties.",
  icon: "📈",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["gaming"],
  category: "jeu",
  permissions: ["overlay"],

  full: (el, ctx) => {
    let stop = () => {};
    const draw = () => {
      el.innerHTML =
        pageHeader("Infos à l'écran", "Ce qui s'affiche dans un coin pendant le jeu", `<button class="btn" id="ov"></button>`) +
        `<div class="gaming">
          <section class="panel">
            ${settingsForm("stats", [
              { key: "enabled", label: "Afficher les infos", type: "check" },
              { key: "clock", label: "Heure", type: "check" },
              { key: "cpu", label: "Processeur", type: "check" },
              { key: "ram", label: "Mémoire", type: "check" },
              { key: "background", label: "Fond semi-transparent", type: "check" },
            ])}
            <p class="sub mt">Le compteur d'images par seconde (FPS) des jeux arrivera dans une prochaine version.</p>
          </section>
          <section class="panel">
            ${settingsForm("stats", [
              { key: "corner", label: "Position", type: "select", options: [["top-left", "Haut gauche"], ["top-right", "Haut droite"], ["bottom-left", "Bas gauche"], ["bottom-right", "Bas droite"]] },
              { key: "color", label: "Couleur", type: "color" },
              { key: "fontSize", label: "Taille du texte", type: "range", min: 10, max: 32 },
            ])}
            <button class="btn secondary" id="reset">Réinitialiser</button>
          </section>
        </div>`;
      bindSettings(el);
      el.querySelector<HTMLElement>("#reset")!.onclick = () => {
        saveConfig({ ...loadConfig(), stats: DEFAULT_CONFIG.stats });
        stop();
        draw();
      };
      stop = overlayButton(el.querySelector<HTMLButtonElement>("#ov")!, ctx);
    };
    draw();
    return () => stop();
  },

  widgets: {
    small: (el, ctx) => {
      el.innerHTML = `<div class="overlay-toggle"><div class="sub">Infos : ${loadConfig().stats.enabled ? "affichées" : "masquées"}</div>
        <button class="btn small"></button></div>`;
      return overlayButton(el.querySelector("button")!, ctx);
    },
  },
};

export default module;
