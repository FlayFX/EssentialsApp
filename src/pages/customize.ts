/**
 * Page « Personnaliser » : disposition de la barre, apps affichées et leur
 * ordre, taille et densité de l'interface, apparence des modules, fonds
 * d'écran, page de démarrage, sauvegarde des réglages. Tout s'applique en direct.
 */

import { icon } from "../core/icons";
import { invoke } from "@tauri-apps/api/core";
import { open, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { getModule, installApp, installModule, installedApps, navigate, uninstallApp } from "../core/registry";
import { HOME_PRESETS } from "../core/defaults";
import { allThemes, currentTheme, setCurrentTheme } from "../core/themes";
import { load, save } from "../core/storage";
import { getDesks } from "./desks";
import { renderSettings } from "./settings";
import { renderAccounts } from "./accounts";
import { renderAllApps } from "./allapps";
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

/** Ordre des thèmes Bento : les clairs puis les sombres (thèmes perso à la fin). */
const THEME_ORDER = ["bento", "lavande", "menthe", "peche", "ciel", "bento-nuit", "graphite", "ocean", "foret", "cerise"];

const TABS: [string, string][] = [["barre", "Barre et apps"], ["accueil", "Page d'accueil"], ["apparence", "Apparence"], ["comptes", "Comptes"], ["systeme", "Système et raccourcis"]];

export function renderCustomize(page: HTMLElement, initialTab?: string): Cleanup {
  let tab = TABS.some(([t]) => t === initialTab) ? initialTab! : load<string>("customize.tab", "barre");
  let sysCleanup: Cleanup = undefined;
  function draw() {
    if (typeof sysCleanup === "function") sysCleanup();
    sysCleanup = undefined;
    const s = getSettings();
    const apps = installedApps();
    const ordered = [...navApps(apps, { ...s, nav: { ...s.nav, hidden: [] } })];
    const inBar = ordered.filter((a) => !s.nav.hidden.includes(a.id));
    const fixed: [keyof UiSettings["nav"], string, string][] = [
      ["showHome", "home", "Accueil"], ["showDesk", "desk", "Bureau"], ["showAllApps", "allapps", "Toutes les apps"],
      ["showLibrary", "library", "Bibliothèque"], ["showThemes", "themes", "Thèmes"],
    ];

    page.innerHTML =
      pageHeader("Personnaliser", "Organise l'interface à ton goût : tout s'applique immédiatement",
        `<button class="btn secondary" id="export">Exporter mes réglages</button>
         <button class="btn secondary" id="import">Importer</button>
         <button class="btn secondary" id="reset">Tout réinitialiser</button>`) +
      `<div class="cz-tabs" role="tablist">${TABS.map(([t, l]) => `<button role="tab" class="cz-tab ${t === tab ? "on" : ""}" aria-selected="${t === tab}" data-cz="${t}">${l}</button>`).join("")}</div>` +
      `<section class="panel th-panel" data-tab="apparence"><h2>Thème de couleur</h2>
        <p class="sub">Dix ambiances pour la direction Bento : cinq claires, cinq sombres.</p>
        <div class="th-grid">${[...allThemes()].sort((a, b) => ((THEME_ORDER.indexOf(a.id) + 99) % 99) - ((THEME_ORDER.indexOf(b.id) + 99) % 99)).map((t) => `<button class="th-card ${t.id === currentTheme().id ? "on" : ""}" data-theme="${esc(t.id)}" aria-pressed="${t.id === currentTheme().id}">
          <span class="th-prev" style="background:${t.colors.bg}">
            <span class="th-bar" style="background:${t.colors.bar ?? t.colors.surface}"><i style="background:${t.colors.accent}"></i><i style="background:${t.colors.text}"></i></span>
            <span class="th-tiles"><i style="background:${t.colors.surface}"></i><i style="background:${t.colors.player ?? t.colors.accent}"></i><i style="background:${t.colors.note ?? t.colors.surface}"></i></span>
          </span>
          <b>${esc(t.name)}</b><span class="sub">${t.mode === "dark" ? "Sombre" : "Clair"}</span></button>`).join("")}</div>
      </section>
      <section class="panel" data-tab="apparence"><h2>Styles rapides</h2><div class="preset-grid">${PRESETS
        .map((p, i) => `<button class="preset" data-preset="${i}"><b>${p.name}</b><span class="sub">${p.desc}</span></button>`).join("")}</div></section>
        <section class="panel nav-apps-panel" data-tab="barre">
          <div class="nav-apps-head">
            <div><h2>Ta barre, à 100 %</h2>
            <p class="sub">Allume les apps à afficher dans la barre du haut. Cliquer sur une app pas encore installée l'installe.</p></div>
            <div class="nav-preview" aria-label="Aperçu de la barre">${fixed.filter(([k]) => s.nav[k]).slice(0, 2).map(([, i, l]) => `<span title="${l}">${icon(i, 18)}</span>`).join("")}${
              inBar.map((a) => `<span title="${esc(a.name)}">${icon(a.id, 18, esc(a.icon))}</span>`).join("")}</div>
          </div>
          <h3 class="cz-sub">Boutons fixes</h3>
          <div class="nav-fixed">${fixed.map(([k, i, l]) => `<label class="nav-chip ${s.nav[k] ? "on" : ""}"><input type="checkbox" data-path="nav.${k}" data-type="check" ${s.nav[k] ? "checked" : ""} />${icon(i, 16)}<span>${l}</span></label>`).join("")}
            <span class="nav-chip on locked" title="Toujours présent">${icon("settings", 16)}<span>Personnaliser</span></span></div>
          <div class="cz-allapps"></div>
          <h3 class="cz-sub">Ordre dans la barre <span class="sub">— glisse les lignes</span></h3>
          <div class="nav-apps" data-sortable>${ordered.map((a, i) => `<div class="nav-app ${s.nav.hidden.includes(a.id) ? "off" : ""}" draggable="true" data-idx="${i}" ${s.nav.hidden.includes(a.id) ? "hidden" : ""}>
            <span class="nav-grip" aria-hidden="true">⋮⋮</span>
            <span class="nav-app-main"><span class="nav-app-ico">${icon(a.id, 20, esc(a.icon))}</span><span class="grow ellipsis">${esc(a.name)}</span></span>
            <button class="icon-btn" data-move="${i}" data-dir="-1" ${i === 0 ? "disabled" : ""} title="Monter" aria-label="Monter ${esc(a.name)}">↑</button>
            <button class="icon-btn" data-move="${i}" data-dir="1" ${i === ordered.length - 1 ? "disabled" : ""} title="Descendre" aria-label="Descendre ${esc(a.name)}">↓</button>
          </div>`).join("")}</div>
        </section>



      <div class="customize">
        <section class="panel" data-tab="barre"><h2>Position et style de la barre</h2>
          <div class="nav-pos">${(["float", "left", "top", "right", "bottom"] as const).map((p) => `<button class="nav-pos-btn ${s.nav.position === p ? "active" : ""}" data-pos="${p}">
            <span class="np np-${p}"><i></i></span>${{ float: "Flottante", left: "Gauche", top: "Haut", right: "Droite", bottom: "Bas" }[p]}</button>`).join("")}</div>
          ${field(s, { path: "nav.style", label: "Affichage", type: "select", options: [["full", "Icônes et noms"], ["icons", "Icônes seules"], ["labels", "Noms seuls"]] })}
          ${field(s, { path: "nav.size", label: "Taille des boutons", type: "range", min: 0.8, max: 1.4, step: 0.05 })}
          ${field(s, { path: "nav.showSectionTitle", label: "Afficher le titre « Apps »", type: "check" })}
        </section>

        <section class="panel" data-tab="apparence"><h2>Interface</h2>
          ${field(s, { path: "fontScale", label: "Taille de l'interface", type: "range", min: 0.8, max: 1.4, step: 0.05 })}
          ${field(s, { path: "density", label: "Espacement", type: "select", options: [["compact", "Serré"], ["normal", "Normal"], ["comfortable", "Aéré"]] })}
          ${field(s, { path: "font", label: "Police", type: "select", options: FONTS })}
          ${field(s, { path: "accent", label: "Couleur d'accent", type: "color" })}
          <label class="field"><span>Arrondi des coins : <b data-out="radius">${s.radius ?? "thème"}</b></span>
            <div class="row"><input type="range" data-path="radius" data-type="range" min="0" max="24" step="1" value="${s.radius ?? 12}" />
            <button class="chip" data-clear="radius">Celui du thème</button></div></label>
          ${field(s, { path: "animations", label: "Animations", type: "check" })}
        </section>

        <section class="panel glass-panel" data-tab="apparence"><h2>Verre (transparence de l'app)</h2>
          ${field(s, { path: "glass.mode", label: "Effet", type: "select", options: [["off", "Désactivé (fond opaque)"], ["mica", "Mica (Windows 11, reprend les couleurs du fond d'écran)"], ["acrylic", "Acrylique (verre dépoli, flou fort)"], ["clear", "Transparent (sans flou)"]] })}
          ${field(s, { path: "glass.opacity", label: "Opacité du fond", type: "range", min: 0.1, max: 1, step: 0.05 })}
          ${field(s, { path: "glass.panels", label: "Opacité des panneaux et cartes", type: "range", min: 0.3, max: 1, step: 0.05 })}
          <p class="sub">Mica demande Windows 11. Sous Windows 10, choisis Acrylique. Pour les modules de l'Accueil, règle aussi « Opacité du fond » juste en dessous.</p>
        </section>

        <section class="panel home-presets" data-tab="accueil">
          <div class="hp-head"><div><h2>Ta page d'accueil</h2><p class="sub">Choisis une disposition toute prête, puis ajuste-la : ajoute, déplace, agrandis, aligne les modules.</p></div>
            <button class="btn" id="edit-home">✎ Modifier la page d'accueil</button></div>
          <div class="hp-grid">${HOME_PRESETS.map((p) => `<button class="hp-card" data-hp="${p.id}">
            <span class="hp-prev">${p.items.map((i) => `<i style="left:${(i.x / 12) * 100}%;top:${(i.y / 8) * 100}%;width:${(i.w / 12) * 100}%;height:${(Math.min(i.h, 8 - i.y) / 8) * 100}%"><em>${esc(getModule(i.module)?.name ?? i.module)}</em></i>`).join("")}</span>
            <b>${esc(p.name)}</b><span class="sub">${esc(p.desc)}</span></button>`).join("")}</div>
        </section>

        <section class="panel" data-tab="accueil"><h2>Modules (Accueil et Bureau)</h2>
          ${field(s, { path: "modules.opacity", label: "Opacité du fond", type: "range", min: 0.2, max: 1, step: 0.05 })}
          ${field(s, { path: "modules.blur", label: "Flou derrière les modules", type: "range", min: 0, max: 30, step: 1, unit: " px" })}
          ${field(s, { path: "modules.gap", label: "Espace entre les modules", type: "range", min: 0, max: 24, step: 1, unit: " px" })}
          ${field(s, { path: "modules.header", label: "Barre de titre", type: "select", options: [["show", "Toujours visible"], ["hover", "Au survol"], ["hide", "Masquée"]] })}
          ${field(s, { path: "modules.border", label: "Bordure", type: "check" })}
          ${field(s, { path: "modules.shadow", label: "Ombre", type: "check" })}
        </section>

        <section class="panel" data-tab="accueil"><h2>Fonds d'écran</h2>
          ${(["home", "desk"] as const).map((w) => `<div class="field"><span>${w === "home" ? "Accueil" : "Bureau"}</span>
            <div class="wall-row"><div class="wall-thumb" data-thumb="${w}"></div>
              <button class="btn small secondary" data-wall="${w}">Choisir une image</button>
              ${s.wallpaper[w] ? `<button class="chip" data-wall-clear="${w}">Retirer</button>` : ""}</div></div>`).join("")}
          ${field(s, { path: "wallpaper.dim", label: "Assombrir l'image", type: "range", min: 0, max: 0.8, step: 0.05 })}
          ${field(s, { path: "wallpaper.blur", label: "Flouter l'image", type: "range", min: 0, max: 30, step: 1, unit: " px" })}
        </section>

        <section class="panel layer-panel" data-tab="accueil"><h2>Accueil sur le Bureau Windows</h2>
          <p class="sub">L'app devient transparente et se pose sur ton fond d'écran, sous toutes les fenêtres : tes modules restent utilisables directement sur le Bureau, et la petite barre en haut permet de passer de l'Accueil à un de tes Bureaux.</p>
          <label class="check"><input type="checkbox" id="layer-on" ${load<boolean>("layer.enabled", false) ? "checked" : ""} /> Afficher sur le Bureau Windows</label>
          <label class="field"><span>Espace affiché</span><select class="input" id="layer-board">${[["home", "Accueil"], ...getDesks().map((d) => [d.id, d.name])]
            .map(([v, l]) => `<option value="${esc(v)}" ${load<string>("layer.board", "home") === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
          <p class="sub">Astuce : la transparence des modules se règle juste au-dessus (« Opacité du fond »). Les zones vides laissent passer les clics vers tes icônes.</p>
        </section>

        <section class="panel" data-tab="accueil"><h2>Accueil et démarrage</h2>
          ${field(s, { path: "home.greeting", label: "Afficher le titre de l'accueil", type: "check" })}
          ${field(s, { path: "home.title", label: "Titre personnalisé (vide = Bonjour / Bonsoir)", type: "text", placeholder: "Salut Flay 👋" })}
          ${field(s, { path: "startPage", label: "Page ouverte au lancement", type: "select", options: [
            ["home", "Accueil"], ["desk", "Bureau"], ...apps.map((a) => [`app:${a.id}`, `${a.icon} ${a.name}`] as [string, string]),
          ] })}
          <p class="sub">Lancement avec Windows, raccourcis et mises à jour : onglet <b>Système</b>.</p>
        </section>

      </div>
      <div class="cz-system" data-tab="systeme"></div>
      <div class="cz-accounts" data-tab="comptes"></div>`;

    // Seul l'onglet choisi reste affiché.
    page.querySelectorAll<HTMLElement>("[data-tab]").forEach((el) => el.dataset.tab !== tab && el.remove());
    const preset = page.querySelector<HTMLElement>('[data-tab="apparence"] .preset-grid')?.closest("section");
    if (preset) page.querySelector(".customize")?.prepend(preset);
    const sys = page.querySelector<HTMLElement>(".cz-system");
    if (sys) sysCleanup = renderSettings(sys, false);
    const cards = page.querySelector<HTMLElement>(".cz-allapps");
    if (cards) renderAllApps(cards, navigate, true);
    const acc = page.querySelector<HTMLElement>(".cz-accounts");
    if (acc) sysCleanup = renderAccounts(acc, navigate);
    page.querySelectorAll<HTMLElement>("[data-cz]").forEach((b) => {
      b.onclick = () => {
        tab = b.dataset.cz!;
        save("customize.tab", tab);
        draw();
      };
    });

    bind(s, ordered.map((a) => a.id));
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
        commit(t === "check" && el.dataset.path!.startsWith("nav."));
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

    page.querySelectorAll<HTMLElement>("[data-install]").forEach((b) => {
      b.onclick = () => {
        installApp(b.dataset.install!);
        s.nav.hidden = s.nav.hidden.filter((x) => x !== b.dataset.install);
        commit(true);
        toast("App ajoutée à la barre");
      };
    });
    page.querySelectorAll<HTMLElement>("[data-uninstall]").forEach((b) => {
      b.onclick = () => {
        uninstallApp(b.dataset.uninstall!);
        draw();
        toast("App retirée (réinstallable plus bas)");
      };
    });
    // Glisser-déposer pour l'ordre des apps.
    let dragFrom = -1;
    page.querySelectorAll<HTMLElement>(".nav-app[draggable]").forEach((row) => {
      row.ondragstart = (e) => {
        dragFrom = Number(row.dataset.idx);
        row.classList.add("dragging");
        e.dataTransfer?.setData("text/plain", row.dataset.idx!);
      };
      row.ondragend = () => row.classList.remove("dragging");
      row.ondragover = (e) => (e.preventDefault(), row.classList.add("drop"));
      row.ondragleave = () => row.classList.remove("drop");
      row.ondrop = (e) => {
        e.preventDefault();
        const to = Number(row.dataset.idx);
        if (dragFrom < 0 || dragFrom === to) return;
        const [moved] = order.splice(dragFrom, 1);
        order.splice(to, 0, moved);
        s.nav.order = order;
        commit(true);
      };
    });
    page.querySelectorAll<HTMLElement>("[data-theme]").forEach((b) => {
      b.onclick = () => {
        setCurrentTheme(b.dataset.theme!);
        draw();
      };
    });
    page.querySelector<HTMLElement>("#edit-home")?.addEventListener("click", () => navigate("home:edit"));
    page.querySelectorAll<HTMLElement>("[data-hp]").forEach((b) => {
      b.onclick = () => {
        const p = HOME_PRESETS.find((x) => x.id === b.dataset.hp)!;
        if (!confirm(`Remplacer ta page d'accueil par « ${p.name} » ?`)) return;
        p.items.forEach((i) => installModule(i.module));
        save("board.home.layout", p.items.map((i, n) => ({ ...i, id: `p${n}${Date.now().toString(36)}` })));
        toast(`Page d'accueil « ${p.name} » appliquée`);
        navigate("home");
      };
    });
    // Accueil sur le Bureau Windows.
    const layerOn = page.querySelector<HTMLInputElement>("#layer-on");
    if (layerOn) {
      layerOn.onchange = () => {
        save("layer.enabled", layerOn.checked);
        invoke(layerOn.checked ? "desktop_layer_show" : "desktop_layer_hide")
          .then(() => toast(layerOn.checked ? "Ton Accueil est sur le Bureau Windows" : "Retiré du Bureau Windows"))
          .catch((e) => toast(String(e), true));
      };
      page.querySelector<HTMLSelectElement>("#layer-board")!.onchange = (e) => save("layer.board", (e.target as HTMLSelectElement).value);
    }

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
  return () => {
    if (typeof sysCleanup === "function") sysCleanup();
  };
}
