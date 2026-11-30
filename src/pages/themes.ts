/** Galerie de thèmes + éditeur intégré (créer, modifier, importer, exporter). */

import { invoke } from "@tauri-apps/api/core";
import { open, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  allThemes,
  applyTheme,
  currentTheme,
  deleteCustomTheme,
  isBuiltin,
  saveCustomTheme,
  setCurrentTheme,
  validateTheme,
} from "../core/themes";
import type { Cleanup, ThemeDefinition } from "../core/types";
import { esc, pageHeader, toast } from "../core/ui";

const COLOR_LABELS: Record<keyof ThemeDefinition["colors"], string> = {
  bg: "Fond",
  sidebar: "Barre latérale",
  surface: "Cartes",
  border: "Bordures",
  text: "Texte",
  muted: "Texte secondaire",
  accent: "Accent",
  accentText: "Texte sur accent",
  ok: "Succès",
  warn: "Avertissement",
  danger: "Danger",
  bar: "Barre flottante",
  barText: "Texte de la barre",
  barMuted: "Icônes de la barre",
  barChip: "Recherche (barre)",
  player: "Lecteur de musique",
  playerText: "Texte du lecteur",
  playerMuted: "Texte secondaire du lecteur",
  playerChip: "Détails du lecteur",
  note: "Pense-bête",
  noteText: "Texte du pense-bête",
  chip: "Boutons doux",
};

/** Couleur de repli d'une couleur facultative absente du thème. */
const FALLBACK: Partial<Record<keyof ThemeDefinition["colors"], keyof ThemeDefinition["colors"]>> = {
  bar: "sidebar", barText: "text", barMuted: "muted", barChip: "border",
  player: "surface", playerText: "text", playerMuted: "muted", playerChip: "border",
  note: "warn", noteText: "text", chip: "border",
};
const colorOf = (t: ThemeDefinition, k: keyof ThemeDefinition["colors"]): string =>
  t.colors[k] ?? t.colors[FALLBACK[k]!] ?? "#888888";

const FONTS = [
  ["", "Par défaut"],
  [`"Segoe UI", sans-serif`, "Segoe UI"],
  [`Inter, sans-serif`, "Inter"],
  [`Roboto, sans-serif`, "Roboto"],
  [`"Trebuchet MS", sans-serif`, "Trebuchet"],
  [`Consolas, "Courier New", monospace`, "Monospace"],
  [`Georgia, serif`, "Georgia"],
];

function swatches(t: ThemeDefinition): string {
  const c = t.colors;
  return `<div class="theme-preview" style="background:${c.bg};border-radius:${t.radius}px">
    <div style="background:${c.sidebar};border-right:1px solid ${c.border}"></div>
    <div class="tp-main">
      <div style="background:${c.surface};border:1px solid ${c.border};border-radius:${t.radius / 2}px">
        <i style="background:${c.text}"></i><i style="background:${c.muted};width:40%"></i>
      </div>
      <span style="background:${c.accent};border-radius:${t.radius / 2}px"></span>
    </div>
  </div>`;
}

function toHex(color: string): string {
  // <input type=color> n'accepte que #rrggbb.
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.fillStyle = color;
  return ctx.fillStyle.startsWith("#") ? ctx.fillStyle : "#000000";
}

export function renderThemes(page: HTMLElement): Cleanup {
  function gallery() {
    const cur = currentTheme().id;
    page.innerHTML =
      pageHeader(
        "Thèmes",
        "Change l'apparence de l'app ou crée ton propre thème",
        `<button class="btn secondary" id="import">Importer</button>
         <button class="btn" id="create">＋ Créer un thème</button>`,
      ) +
      `<div class="theme-grid">${allThemes()
        .map(
          (t) => `<article class="theme-card ${t.id === cur ? "active" : ""}">
            ${swatches(t)}
            <div class="theme-info">
              <strong>${esc(t.name)}</strong>
              <div class="sub">${esc(t.author)}${isBuiltin(t.id) ? "" : " · personnalisé"}</div>
            </div>
            <div class="theme-actions">
              ${t.id === cur ? `<span class="chip active">Actif</span>` : `<button class="chip" data-apply="${t.id}">Appliquer</button>`}
              <button class="chip" data-edit="${t.id}">${isBuiltin(t.id) ? "Dupliquer" : "Modifier"}</button>
              <button class="chip" data-export="${t.id}">Exporter</button>
              ${isBuiltin(t.id) ? "" : `<button class="chip danger" data-del="${t.id}">Supprimer</button>`}
            </div>
          </article>`,
        )
        .join("")}</div>
      <p class="note">Pour partager un thème avec tout le monde : exporte-le, puis propose le fichier dans le dossier
      <code>themes/</code> du dépôt GitHub (voir <code>docs/THEMES.md</code>).</p>`;

    const find = (id: string) => allThemes().find((t) => t.id === id)!;
    page.querySelectorAll<HTMLElement>("[data-apply]").forEach(
      (b) => (b.onclick = () => (setCurrentTheme(b.dataset.apply!), gallery())),
    );
    page.querySelectorAll<HTMLElement>("[data-edit]").forEach((b) => {
      b.onclick = () => {
        const t = find(b.dataset.edit!);
        if (isBuiltin(t.id)) editor({ ...structuredClone(t), name: `${t.name} (perso)`, author: "Moi" }, true);
        else editor(structuredClone(t), false);
      };
    });
    page.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => {
      b.onclick = () => (deleteCustomTheme(b.dataset.del!), gallery());
    });
    page.querySelectorAll<HTMLElement>("[data-export]").forEach((b) => {
      b.onclick = async () => {
        const t = find(b.dataset.export!);
        const path = await saveDialog({ defaultPath: `${t.id}.json`, filters: [{ name: "Thème", extensions: ["json"] }] });
        if (!path) return;
        const { $schema: _s, ...clean } = t as ThemeDefinition & { $schema?: string };
        await invoke("write_text_file", { path, contents: JSON.stringify(clean, null, 2) });
        toast("Thème exporté");
      };
    });
    page.querySelector<HTMLElement>("#create")!.onclick = () =>
      editor({ ...structuredClone(currentTheme()), name: "Mon thème", author: "Moi", version: "1.0.0" }, true);
    page.querySelector<HTMLElement>("#import")!.onclick = async () => {
      const path = await open({ filters: [{ name: "Thème", extensions: ["json"] }] });
      if (typeof path !== "string") return;
      try {
        const data = JSON.parse(await invoke<string>("read_text_file", { path }));
        const err = validateTheme(data);
        if (err) return toast(`Thème invalide : ${err}`, true);
        if (isBuiltin(data.id)) data.id = `${data.id}-import`;
        saveCustomTheme(data);
        setCurrentTheme(data.id);
        toast(`Thème « ${data.name} » importé`);
        gallery();
      } catch (e) {
        toast(`Impossible de lire le fichier : ${e}`, true);
      }
    };
  }

  function editor(t: ThemeDefinition, isNew: boolean) {
    const original = currentTheme();
    page.innerHTML =
      pageHeader(
        "Éditeur de thème",
        "Les changements s'appliquent en direct",
        `<button class="btn secondary" id="cancel">Annuler</button><button class="btn" id="save">Enregistrer</button>`,
      ) +
      `<div class="editor">
        <section class="panel">
          <h2>Général</h2>
          <label class="field"><span>Nom</span><input class="input" id="name" value="${esc(t.name)}" maxlength="40" /></label>
          <label class="field"><span>Auteur</span><input class="input" id="author" value="${esc(t.author)}" maxlength="40" /></label>
          <label class="field"><span>Mode</span>
            <select class="input" id="mode"><option value="dark">Sombre</option><option value="light">Clair</option></select></label>
          <label class="field"><span>Arrondi : <b id="radius-v">${t.radius}</b> px</span>
            <input type="range" id="radius" min="0" max="24" value="${t.radius}" /></label>
          <label class="field"><span>Police</span>
            <select class="input" id="font">${FONTS.map(([v, l]) => `<option value='${v}'>${l}</option>`).join("")}</select></label>
          <label class="field"><span>Fond de l'accueil (couleur ou dégradé CSS)</span>
            <input class="input" id="wallpaper" value="${esc(t.wallpaper ?? "")}" placeholder="linear-gradient(135deg, #222 0%, #000 100%)" /></label>
        </section>
        <section class="panel">
          <h2>Couleurs</h2>
          <div class="color-grid">${(Object.keys(COLOR_LABELS) as (keyof ThemeDefinition["colors"])[])
            .map(
              (k) => `<label class="color-field"><input type="color" data-color="${k}" value="${toHex(colorOf(t, k))}" /><span>${COLOR_LABELS[k]}</span></label>`,
            )
            .join("")}</div>
        </section>
      </div>`;

    const $ = <T extends HTMLElement>(id: string) => page.querySelector<T>(`#${id}`)!;
    $<HTMLSelectElement>("mode").value = t.mode;
    $<HTMLSelectElement>("font").value = t.font ?? "";

    const update = () => {
      t.name = $<HTMLInputElement>("name").value.trim() || "Sans nom";
      t.author = $<HTMLInputElement>("author").value.trim() || "Anonyme";
      t.mode = $<HTMLSelectElement>("mode").value as "dark" | "light";
      t.radius = Number($<HTMLInputElement>("radius").value);
      $("radius-v").textContent = String(t.radius);
      t.font = $<HTMLSelectElement>("font").value || undefined;
      const wp = $<HTMLInputElement>("wallpaper").value.trim();
      t.wallpaper = wp && !/url\s*\(/i.test(wp) ? wp : undefined;
      page.querySelectorAll<HTMLInputElement>("[data-color]").forEach((i) => {
        t.colors[i.dataset.color as keyof ThemeDefinition["colors"]] = i.value;
      });
      applyTheme(t);
    };
    page.querySelector(".editor")!.addEventListener("input", update);

    $("cancel").onclick = () => (applyTheme(original), gallery());
    $("save").onclick = () => {
      update();
      if (isNew) {
        const base = t.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "theme";
        const taken = new Set(allThemes().map((x) => x.id));
        let id = base;
        for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
        t.id = id;
      }
      saveCustomTheme(t);
      setCurrentTheme(t.id);
      toast(`Thème « ${t.name} » enregistré`);
      gallery();
    };
  }

  gallery();
  // Si on quitte la page en plein milieu d'une édition, on revient au thème enregistré.
  return () => applyTheme(currentTheme());
}
