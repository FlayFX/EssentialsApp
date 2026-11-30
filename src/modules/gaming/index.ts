import { emitTo } from "@tauri-apps/api/event";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { pageHeader } from "../../core/ui";
import {
  type Corner,
  crosshairSvg,
  DEFAULT_CONFIG,
  EVENT_NAME,
  loadConfig,
  type OverlayConfig,
} from "./overlay-config";

const isOn = (ctx: ModuleContext) => ctx.storage.get<boolean>("active", false);

async function setOverlay(ctx: ModuleContext, on: boolean) {
  try {
    await ctx.invoke(on ? "overlay_show" : "overlay_hide");
    ctx.storage.set("active", on);
    if (on) await emitTo("overlay", EVENT_NAME, loadConfig()).catch(() => {});
  } catch (e) {
    ctx.toast(String(e), true);
  }
}

function toggleWidget(el: HTMLElement, ctx: ModuleContext) {
  const draw = () => {
    const on = isOn(ctx);
    el.innerHTML = `<div class="overlay-toggle">
      <div class="xh-preview small">${crosshairSvg(loadConfig().crosshair)}</div>
      <button class="btn small ${on ? "danger" : ""}">${on ? "Désactiver l'overlay" : "Activer l'overlay"}</button></div>`;
    el.querySelector("button")!.onclick = async () => {
      await setOverlay(ctx, !isOn(ctx));
      draw();
    };
  };
  draw();
}

const CORNERS: [Corner, string][] = [
  ["top-left", "Haut gauche"], ["top-right", "Haut droite"], ["bottom-left", "Bas gauche"], ["bottom-right", "Bas droite"],
];

function page(el: HTMLElement, ctx: ModuleContext) {
  const cfg: OverlayConfig = loadConfig();

  const num = (path: string, label: string, min: number, max: number, step = 1) => {
    const [g, k] = path.split(".") as [keyof OverlayConfig, string];
    const v = (cfg[g] as Record<string, unknown>)[k] as number;
    return `<label class="field"><span>${label} : <b data-v="${path}">${v}</b></span>
      <input type="range" data-k="${path}" min="${min}" max="${max}" step="${step}" value="${v}" /></label>`;
  };
  const check = (path: string, label: string) => {
    const [g, k] = path.split(".") as [keyof OverlayConfig, string];
    return `<label class="check"><input type="checkbox" data-k="${path}" ${(cfg[g] as Record<string, unknown>)[k] ? "checked" : ""} /> ${label}</label>`;
  };

  el.innerHTML =
    pageHeader(
      "Outils de jeu",
      "Un overlay par-dessus tes jeux : viseur et infos à l'écran, entièrement personnalisables",
      `<button class="btn" id="toggle"></button>`,
    ) +
    `<p class="note">L'overlay fonctionne avec les jeux en mode <b>fenêtré plein écran / sans bordure</b>.
      En plein écran exclusif, Windows ne permet pas d'afficher une fenêtre par-dessus.</p>
    <div class="gaming">
      <section class="panel">
        <div class="row"><h2>🎯 Viseur</h2>${check("crosshair.enabled", "Activé")}</div>
        <div class="xh-stage"><div class="xh-preview">${crosshairSvg(cfg.crosshair)}</div></div>
        <label class="field"><span>Style</span><select class="input" data-k="crosshair.style">
          <option value="cross">Croix</option><option value="cross-dot">Croix + point</option>
          <option value="dot">Point</option><option value="circle">Cercle</option><option value="t">T</option></select></label>
        <label class="field"><span>Couleur</span><input type="color" data-k="crosshair.color" value="${cfg.crosshair.color}" /></label>
        ${num("crosshair.size", "Longueur", 1, 40)}
        ${num("crosshair.thickness", "Épaisseur", 1, 10)}
        ${num("crosshair.gap", "Écart", 0, 20)}
        ${num("crosshair.opacity", "Opacité", 0.1, 1, 0.05)}
        ${num("crosshair.offsetX", "Décalage horizontal", -200, 200)}
        ${num("crosshair.offsetY", "Décalage vertical", -200, 200)}
        ${check("crosshair.outline", "Contour noir")}
      </section>
      <section class="panel">
        <div class="row"><h2>📈 Infos à l'écran</h2>${check("stats.enabled", "Activé")}</div>
        <label class="field"><span>Position</span><select class="input" data-k="stats.corner">
          ${CORNERS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
        <label class="field"><span>Couleur</span><input type="color" data-k="stats.color" value="${cfg.stats.color}" /></label>
        ${num("stats.fontSize", "Taille du texte", 10, 32)}
        ${check("stats.background", "Fond semi-transparent")}
        ${check("stats.clock", "Heure")}
        ${check("stats.cpu", "Processeur")}
        ${check("stats.ram", "Mémoire")}
        <p class="sub mt">Le compteur d'images par seconde (FPS) des jeux arrivera dans une prochaine version.</p>
      </section>
    </div>
    <div class="actions"><button class="btn secondary" id="reset">Réinitialiser</button></div>`;

  el.querySelector<HTMLSelectElement>('[data-k="crosshair.style"]')!.value = cfg.crosshair.style;
  el.querySelector<HTMLSelectElement>('[data-k="stats.corner"]')!.value = cfg.stats.corner;

  const toggle = el.querySelector<HTMLButtonElement>("#toggle")!;
  const drawToggle = () => {
    toggle.textContent = isOn(ctx) ? "Désactiver l'overlay" : "Activer l'overlay";
    toggle.classList.toggle("danger", isOn(ctx));
  };
  drawToggle();
  toggle.onclick = async () => {
    await setOverlay(ctx, !isOn(ctx));
    drawToggle();
  };

  el.querySelector(".gaming")!.addEventListener("input", (e) => {
    const input = e.target as HTMLInputElement;
    const path = input.dataset.k;
    if (!path) return;
    const [g, k] = path.split(".") as [keyof OverlayConfig, string];
    const value = input.type === "checkbox" ? input.checked : input.type === "range" ? Number(input.value) : input.value;
    (cfg[g] as Record<string, unknown>)[k] = value;
    const label = el.querySelector(`[data-v="${path}"]`);
    if (label) label.textContent = String(value);
    el.querySelector(".xh-stage .xh-preview")!.innerHTML = crosshairSvg(cfg.crosshair);
    ctx.storage.set("config", cfg);
    emitTo("overlay", EVENT_NAME, cfg).catch(() => {});
  });

  el.querySelector<HTMLElement>("#reset")!.onclick = () => {
    ctx.storage.set("config", DEFAULT_CONFIG);
    emitTo("overlay", EVENT_NAME, DEFAULT_CONFIG).catch(() => {});
    page(el, ctx);
  };
}

const module: EssentialsModule = {
  id: "gaming",
  name: "Outils de jeu",
  description: "Viseur personnalisé et infos système affichés par-dessus tes jeux.",
  icon: "🎮",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "jeu",
  permissions: ["overlay", "system.info"],
  page,
  widgets: { small: toggleWidget },
};

export default module;
