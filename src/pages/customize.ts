/**
 * Page « Personnaliser » : disposition de la barre, apps affichées et leur
 * ordre, taille et densité de l'interface, apparence des modules, fonds
 * d'écran, page de démarrage, sauvegarde des réglages. Tout s'applique en direct.
 */

import { getVersion } from "@tauri-apps/api/app";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { checkForUpdates } from "../shared/updater";
import { icon } from "../core/icons";
import { APP_SHORTCUTS, GLOBAL_SHORTCUTS, appShortcut, captureCombo, globalDefaults, globalShortcuts, pretty, setAppShortcut, setGlobalShortcut } from "../core/shortcuts";
import { invoke } from "@tauri-apps/api/core";
import { open, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { installedApps } from "../core/registry";
import { DEFAULT_SETTINGS, getSettings, navApps, resetSettings, setSettings, type UiSettings } from "../core/settings";
import type { Cleanup } from "../core/types";
import { esc, pageHeader, toast } from "../core/ui";

type Field =
  | { path: string; label: string; type: "select"; options: [string, string][] }
  | { path: string; label: string; type: "range"; min: number; max: number; step: number; unit?: string }
  | { path: string; label: string; type: "check" }
  | { path: string; label: string; type: "color" }
  | { path: string; label: string; type: "text"; placeholder?: string };

/** Lecture / écriture d'un réglage par chemin (« nav.position »). */
function getPath(s: UiSettings, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], s);
}
function setPath(s: UiSettings, path: string, value: unknown) {
  const keys = path.split(".");
  const last = keys.pop()!;
  const obj = keys.reduce<Record<string, unknown>>((o, k) => o[k] as Record<string, unknown>, s as unknown as Record<string, unknown>);
  obj[last] = value;
}

function field(s: UiSettings, f: Field): string {
  const v = getPath(s, f.path);
  const attr = `data-path="${f.path}" data-type="${f.type}"`;
  switch (f.type) {
    case "select":
      return `<label class="field"><span>${f.label}</span><select class="input" ${attr}>${f.options
        .map(([val, l]) => `<option value="${val}" ${String(v) === val ? "selected" : ""}>${l}</option>`).join("")}</select></label>`;
    case "range":
      return `<label class="field"><span>${f.label} : <b data-out="${f.path}">${v}${f.unit ?? ""}</b></span>
        <input type="range" ${attr} min="${f.min}" max="${f.max}" step="${f.step}" value="${v}" data-unit="${f.unit ?? ""}" /></label>`;
    case "check":
      return `<label class="check"><input type="checkbox" ${attr} ${v ? "checked" : ""} /> ${f.label}</label>`;
    case "color":
      return `<label class="field"><span>${f.label}</span><div class="row"><input type="color" ${attr} value="${v || "#4f8cff"}" />
        <button class="chip" data-clear="${f.path}">Celle du thème</button></div></label>`;
    case "text":
      return `<label class="field"><span>${f.label}</span><input class="input" ${attr} value="${esc(String(v ?? ""))}" placeholder="${esc(f.placeholder ?? "")}" /></label>`;
  }
}

const FONTS: [string, string][] = [
  ["", "Celle du thème"], [`"Segoe UI", sans-serif`, "Segoe UI"], [`Inter, sans-serif`, "Inter"],
  [`Roboto, sans-serif`, "Roboto"], [`"Trebuchet MS", sans-serif`, "Trebuchet"], [`Verdana, sans-serif`, "Verdana"],
  [`Georgia, serif`, "Georgia"], [`Consolas, "Courier New", monospace`, "Monospace"],
];

/** Styles prêts à l'emploi, point de départ avant d'ajuster. */
const PRESETS: { name: string; desc: string; apply: (s: UiSettings) => void }[] = [
  { name: "Flottante", desc: "Barre flottante en haut (par défaut)", apply: (s) => Object.assign(s.nav, { position: "float", style: "full" }) },
  { name: "Classique", desc: "Barre à gauche, tout visible", apply: (s) => Object.assign(s.nav, { position: "left", style: "full" }) },
  { name: "Compact", desc: "Icônes seules, interface serrée", apply: (s) => (Object.assign(s.nav, { position: "left", style: "icons" }), (s.density = "compact")) },
  { name: "Barre en haut", desc: "Navigation horizontale", apply: (s) => Object.assign(s.nav, { position: "top", style: "full" }) },
  { name: "Minimal", desc: "En haut, icônes, modules sans cadre", apply: (s) => (Object.assign(s.nav, { position: "top", style: "icons" }), Object.assign(s.modules, { border: false, header: "hover", opacity: 0.6 })) },
  { name: "Verre", desc: "Modules transparents et flous", apply: (s) => Object.assign(s.modules, { opacity: 0.45, blur: 18, border: true, shadow: true }) },
];

export function renderCustomize(page: HTMLElement): Cleanup {
  function draw() {
    const s = getSettings();
    const apps = installedApps();
    const ordered = [...navApps(apps, { ...s, nav: { ...s.nav, hidden: [] } })];

    page.innerHTML =
      pageHeader("Personnaliser", "Organise l'interface à ton goût : tout s'applique immédiatement",
        `<button class="btn secondary" id="export">Exporter mes réglages</button>
         <button class="btn secondary" id="import">Importer</button>
         <button class="btn secondary" id="reset">Tout réinitialiser</button>`) +
      `<section class="panel"><h2>Styles rapides</h2><div class="preset-grid">${PRESETS
        .map((p, i) => `<button class="preset" data-preset="${i}"><b>${p.name}</b><span class="sub">${p.desc}</span></button>`).join("")}</div></section>
        <section class="panel nav-apps-panel">
          <div class="nav-apps-head">
            <div><h2>Apps dans la barre</h2>
            <p class="sub">Coche les apps à afficher en haut et range-les avec les flèches. Les apps masquées restent installées.</p></div>
            <div class="nav-preview" aria-label="Aperçu de la barre">${ordered.filter((a) => !s.nav.hidden.includes(a.id)).map((a) => `<span title="${esc(a.name)}">${icon(a.id, 18, esc(a.icon))}</span>`).join("")}</div>
          </div>
          <div class="nav-apps">${ordered.map((a, i) => `<div class="nav-app ${s.nav.hidden.includes(a.id) ? "off" : ""}">
            <label class="nav-app-main"><input type="checkbox" data-show="${a.id}" ${s.nav.hidden.includes(a.id) ? "" : "checked"} />
            <span class="nav-app-ico">${icon(a.id, 20, esc(a.icon))}</span><span class="grow ellipsis">${esc(a.name)}</span></label>
            <button class="icon-btn" data-move="${i}" data-dir="-1" ${i === 0 ? "disabled" : ""} title="Monter" aria-label="Monter ${esc(a.name)}">↑</button>
            <button class="icon-btn" data-move="${i}" data-dir="1" ${i === ordered.length - 1 ? "disabled" : ""} title="Descendre" aria-label="Descendre ${esc(a.name)}">↓</button>
          </div>`).join("") || `<p class="muted">Aucune app installée.</p>`}</div>
        </section>



      <div class="customize">
        <section class="panel"><h2>Barre de navigation</h2>
          <div class="nav-pos">${(["float", "left", "top", "right", "bottom"] as const).map((p) => `<button class="nav-pos-btn ${s.nav.position === p ? "active" : ""}" data-pos="${p}">
            <span class="np np-${p}"><i></i></span>${{ float: "Flottante", left: "Gauche", top: "Haut", right: "Droite", bottom: "Bas" }[p]}</button>`).join("")}</div>
          ${field(s, { path: "nav.style", label: "Affichage", type: "select", options: [["full", "Icônes et noms"], ["icons", "Icônes seules"], ["labels", "Noms seuls"]] })}
          ${field(s, { path: "nav.size", label: "Taille des boutons", type: "range", min: 0.8, max: 1.4, step: 0.05 })}
          ${field(s, { path: "nav.showHome", label: "Afficher « Accueil »", type: "check" })}
          ${field(s, { path: "nav.showDesk", label: "Afficher « Bureau »", type: "check" })}
          ${field(s, { path: "nav.showSectionTitle", label: "Afficher le titre « Apps »", type: "check" })}
        </section>

        <section class="panel"><h2>Interface</h2>
          ${field(s, { path: "fontScale", label: "Taille de l'interface", type: "range", min: 0.8, max: 1.4, step: 0.05 })}
          ${field(s, { path: "density", label: "Espacement", type: "select", options: [["compact", "Serré"], ["normal", "Normal"], ["comfortable", "Aéré"]] })}
          ${field(s, { path: "font", label: "Police", type: "select", options: FONTS })}
          ${field(s, { path: "accent", label: "Couleur d'accent", type: "color" })}
          <label class="field"><span>Arrondi des coins : <b data-out="radius">${s.radius ?? "thème"}</b></span>
            <div class="row"><input type="range" data-path="radius" data-type="range" min="0" max="24" step="1" value="${s.radius ?? 12}" />
            <button class="chip" data-clear="radius">Celui du thème</button></div></label>
          ${field(s, { path: "animations", label: "Animations", type: "check" })}
        </section>

        <section class="panel"><h2>Modules (Accueil et Bureau)</h2>
          ${field(s, { path: "modules.opacity", label: "Opacité du fond", type: "range", min: 0.2, max: 1, step: 0.05 })}
          ${field(s, { path: "modules.blur", label: "Flou derrière les modules", type: "range", min: 0, max: 30, step: 1, unit: " px" })}
          ${field(s, { path: "modules.gap", label: "Espace entre les modules", type: "range", min: 0, max: 24, step: 1, unit: " px" })}
          ${field(s, { path: "modules.header", label: "Barre de titre", type: "select", options: [["show", "Toujours visible"], ["hover", "Au survol"], ["hide", "Masquée"]] })}
          ${field(s, { path: "modules.border", label: "Bordure", type: "check" })}
          ${field(s, { path: "modules.shadow", label: "Ombre", type: "check" })}
        </section>

        <section class="panel"><h2>Fonds d'écran</h2>
          ${(["home", "desk"] as const).map((w) => `<div class="field"><span>${w === "home" ? "Accueil" : "Bureau"}</span>
            <div class="wall-row"><div class="wall-thumb" data-thumb="${w}"></div>
              <button class="btn small secondary" data-wall="${w}">Choisir une image</button>
              ${s.wallpaper[w] ? `<button class="chip" data-wall-clear="${w}">Retirer</button>` : ""}</div></div>`).join("")}
          ${field(s, { path: "wallpaper.dim", label: "Assombrir l'image", type: "range", min: 0, max: 0.8, step: 0.05 })}
          ${field(s, { path: "wallpaper.blur", label: "Flouter l'image", type: "range", min: 0, max: 30, step: 1, unit: " px" })}
        </section>

        <section class="panel"><h2>Accueil et démarrage</h2>
          ${field(s, { path: "home.greeting", label: "Afficher le titre de l'accueil", type: "check" })}
          ${field(s, { path: "home.title", label: "Titre personnalisé (vide = Bonjour / Bonsoir)", type: "text", placeholder: "Salut Flay 👋" })}
          ${field(s, { path: "startPage", label: "Page ouverte au lancement", type: "select", options: [
            ["home", "Accueil"], ["desk", "Bureau"], ...apps.map((a) => [`app:${a.id}`, `${a.icon} ${a.name}`] as [string, string]),
          ] })}
          <label class="check"><input type="checkbox" id="autostart" /> Lancer EssentialsApp au démarrage de l'ordinateur</label>
        </section>

        <section class="panel shortcuts-panel"><h2>Raccourcis clavier</h2>
          <p class="sub">Dans l'app : quand EssentialsApp est au premier plan.</p>
          <div id="keys-app"></div>
          <p class="sub mt">Partout dans Windows (même en jeu).</p>
          <div id="keys-global"></div>
          <p class="sub">Chaque setup peut aussi avoir son raccourci, dans l'app Setups.</p>
        </section>

        <section class="panel"><h2>Mises à jour</h2>
          ${field(s, { path: "autoUpdate", label: "Installer les nouvelles versions automatiquement", type: "check" })}
          <p class="sub">L'app vérifie au démarrage puis toutes les 6 heures. Version actuelle : <b id="app-version">…</b></p>
          <button class="btn secondary small" id="check-update">Vérifier maintenant</button>
        </section>
      </div>`;

    bind(s, ordered.map((a) => a.id));
    page.querySelector<HTMLElement>("#check-update")!.onclick = () => checkForUpdates(true);
    drawShortcuts();
    const auto = page.querySelector<HTMLInputElement>("#autostart")!;
    isEnabled().then((on) => (auto.checked = on)).catch(() => (auto.disabled = true));
    auto.onchange = () =>
      (auto.checked ? enable() : disable())
        .then(() => toast(auto.checked ? "EssentialsApp se lancera au démarrage" : "Lancement au démarrage désactivé"))
        .catch((e) => ((auto.checked = !auto.checked), toast(String(e), true)));
    getVersion().then((v) => (page.querySelector("#app-version")!.textContent = v)).catch(() => (page.querySelector("#app-version")!.textContent = "démo"));
  }

  /** Liste des raccourcis avec « Changer » et « Par défaut ». */
  async function drawShortcuts() {
    const keyRow = (label: string, accel: string, attrs: string) => `<div class="key-row">
        <span class="grow">${esc(label)}</span><kbd>${esc(pretty(accel))}</kbd>
        <button class="chip" data-change ${attrs}>Changer</button><button class="chip" data-reset ${attrs}>Par défaut</button></div>`;
    const appBox = page.querySelector<HTMLElement>("#keys-app");
    const globalBox = page.querySelector<HTMLElement>("#keys-global");
    if (!appBox || !globalBox) return;
    appBox.innerHTML = APP_SHORTCUTS.map((k) => keyRow(k.label, appShortcut(k.id), `data-app="${k.id}"`)).join("");
    const [current, defaults] = await Promise.all([globalShortcuts(), globalDefaults()]);
    globalBox.innerHTML = GLOBAL_SHORTCUTS.map((k) => keyRow(k.label, current[k.id] ?? "", `data-global="${k.id}"`)).join("");
    page.querySelectorAll<HTMLElement>(".key-row [data-change]").forEach((b) => {
      b.onclick = async () => {
        const combo = await captureCombo(b.closest(".key-row")!.querySelector("span")!.textContent!);
        if (!combo) return;
        if (b.dataset.app) {
          const clash = APP_SHORTCUTS.find((k) => k.id !== b.dataset.app && appShortcut(k.id) === combo);
          if (clash) return toast(`Déjà utilisé par « ${clash.label} ».`, true);
          setAppShortcut(b.dataset.app, combo);
        } else if (!(await setGlobalShortcut(b.dataset.global!, combo))) return;
        toast("Raccourci enregistré");
        drawShortcuts();
      };
    });
    page.querySelectorAll<HTMLElement>(".key-row [data-reset]").forEach((b) => {
      b.onclick = async () => {
        if (b.dataset.app) setAppShortcut(b.dataset.app, null);
        else if (defaults[b.dataset.global!]) await setGlobalShortcut(b.dataset.global!, defaults[b.dataset.global!]);
        drawShortcuts();
      };
    });
  }

  function bind(s: UiSettings, order: string[]) {
    const commit = (redraw = false) => {
      setSettings(s);
      if (redraw) draw();
    };

    page.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-path]").forEach((el) => {
      const ev = el.dataset.type === "range" || el.dataset.type === "text" || el.dataset.type === "color" ? "input" : "change";
      el.addEventListener(ev, () => {
        const t = el.dataset.type;
        const v = t === "check" ? (el as HTMLInputElement).checked : t === "range" ? Number(el.value) : el.value;
        setPath(s, el.dataset.path!, v);
        const out = page.querySelector(`[data-out="${el.dataset.path}"]`);
        if (out) out.textContent = `${v}${(el as HTMLInputElement).dataset.unit ?? ""}`;
        commit();
      });
    });
    page.querySelectorAll<HTMLElement>("[data-clear]").forEach((b) => {
      b.onclick = () => {
        const p = b.dataset.clear!;
        setPath(s, p, structuredClone(getPath(DEFAULT_SETTINGS, p)));
        commit(true);
      };
    });
    page.querySelectorAll<HTMLElement>("[data-pos]").forEach((b) => {
      b.onclick = () => ((s.nav.position = b.dataset.pos as UiSettings["nav"]["position"]), commit(true));
    });
    page.querySelectorAll<HTMLElement>("[data-preset]").forEach((b) => {
      b.onclick = () => {
        PRESETS[Number(b.dataset.preset)].apply(s);
        commit(true);
        toast(`Style « ${PRESETS[Number(b.dataset.preset)].name} » appliqué`);
      };
    });
    page.querySelectorAll<HTMLInputElement>("[data-show]").forEach((c) => {
      c.onchange = () => {
        const id = c.dataset.show!;
        s.nav.hidden = c.checked ? s.nav.hidden.filter((x) => x !== id) : [...s.nav.hidden, id];
        commit(true);
      };
    });
    page.querySelectorAll<HTMLElement>("[data-move]").forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.move);
        const j = i + Number(b.dataset.dir);
        [order[i], order[j]] = [order[j], order[i]];
        s.nav.order = order;
        commit(true);
      };
    });

    // Fonds d'écran : l'image est copiée dans le dossier de l'app.
    page.querySelectorAll<HTMLElement>("[data-thumb]").forEach((t) => {
      const w = t.dataset.thumb as "home" | "desk";
      t.style.backgroundImage = getComputedStyle(document.documentElement).getPropertyValue(`--wall-${w}`);
    });
    page.querySelectorAll<HTMLElement>("[data-wall]").forEach((b) => {
      b.onclick = async () => {
        const path = await open({ filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] }] });
        if (typeof path !== "string") return;
        try {
          s.wallpaper[b.dataset.wall as "home" | "desk"] = await invoke<string>("wallpaper_import", { path });
          commit(true);
        } catch (e) {
          toast(String(e), true);
        }
      };
    });
    page.querySelectorAll<HTMLElement>("[data-wall-clear]").forEach((b) => {
      b.onclick = () => ((s.wallpaper[b.dataset.wallClear as "home" | "desk"] = ""), commit(true));
    });

    // Sauvegarde complète : réglages, thèmes, dispositions, apps installées…
    page.querySelector<HTMLElement>("#export")!.onclick = async () => {
      const path = await saveDialog({ defaultPath: "essentialsapp-reglages.json", filters: [{ name: "Réglages", extensions: ["json"] }] });
      if (!path) return;
      const data: Record<string, string> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)!;
        // Les clés API et jetons de connexion ne sont jamais exportés.
        if (k.startsWith("essentials.") && !/apiKey|tokens|clientId/i.test(k)) data[k] = localStorage.getItem(k)!;
      }
      await invoke("write_text_file", { path, contents: JSON.stringify({ app: "EssentialsApp", version: 1, data }, null, 2) });
      toast("Réglages exportés");
    };
    page.querySelector<HTMLElement>("#import")!.onclick = async () => {
      const path = await open({ filters: [{ name: "Réglages", extensions: ["json"] }] });
      if (typeof path !== "string") return;
      try {
        const json = JSON.parse(await invoke<string>("read_text_file", { path }));
        if (json.app !== "EssentialsApp" || typeof json.data !== "object") throw new Error("Ce fichier n'est pas une sauvegarde d'EssentialsApp.");
        for (const [k, v] of Object.entries(json.data as Record<string, string>)) {
          if (k.startsWith("essentials.") && typeof v === "string") localStorage.setItem(k, v);
        }
        location.reload();
      } catch (e) {
        toast(String(e instanceof Error ? e.message : e), true);
      }
    };
    page.querySelector<HTMLElement>("#reset")!.onclick = () => {
      resetSettings();
      toast("Réglages de l'interface réinitialisés");
      draw();
    };
  }

  draw();
}
