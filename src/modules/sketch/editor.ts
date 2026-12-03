/**
 * Dessin : l'éditeur (barre d'outils à gauche, barre de style en haut,
 * pages en bas, zoom en bas à droite). Enregistrement automatique.
 */

import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import type { ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { icon } from "../../core/icons";
import { showMenu } from "../../shared/filegrid";
import { Board, ZMAX, ZMIN, type Prefs, type SizeKey, type Style, type Tool } from "./engine";
import { INK, newPage, translate, uid, withNewId, type Bg, type Drawing, type ImageItem, type Item, type Page, type ShapeKind } from "./model";
import { BACKGROUNDS, bgLabel, palette, renderPage, toSvg } from "./render";
import type { DrawingStore } from "./store";

export const COLORS: [string, string][] = [
  [INK, "Encre (s'adapte au fond)"], ["#E0234F", "Rouge"], ["#FF8A00", "Orange"], ["#FFD84D", "Jaune"], ["#34A853", "Vert"],
  ["#0EA5E9", "Bleu ciel"], ["#2557C7", "Bleu"], ["#7B3FF2", "Violet"], ["#E5397A", "Rose"], ["#64748B", "Gris"],
];
export const NOTE_COLORS: [string, string][] = [
  ["#FFE58A", "Jaune"], ["#FFC9A3", "Orange"], ["#FFC2D4", "Rose"], ["#DCCBFF", "Violet"], ["#BFE3FF", "Bleu"], ["#C7F0B5", "Vert"],
];
const SIZES: Record<SizeKey, number[]> = {
  pen: [2, 4, 6, 10, 16, 24],
  pencil: [1, 2, 3, 5, 8, 12],
  marker: [8, 12, 18, 24, 32, 48],
  shape: [1, 2, 3, 5, 8, 12],
  eraser: [8, 16, 24, 36, 56, 80],
  text: [14, 18, 24, 32, 48, 72],
};
const SIZE_MAX: Record<SizeKey, number> = { pen: 48, pencil: 24, marker: 80, shape: 24, eraser: 160, text: 160 };

export const DEFAULT_STYLE: Style = {
  color: INK, markerColor: "#FFD84D", opacity: 1, sizes: { pen: 4, pencil: 3, marker: 18, shape: 3, eraser: 24, text: 24 },
  dash: false, fill: false, shape: "rect", bold: false, eraser: "object", noteColor: "#FFE58A",
};
export const DEFAULT_PREFS: Prefs = { penOnly: false, simPressure: true, curve: "normal", recognize: true, perfect: false };

interface ToolDef { id: Tool; label: string; key: string; icon: string }
const TOOLS: (ToolDef | "-")[] = [
  { id: "select", label: "Sélection et lasso", key: "V", icon: "sk-select" },
  { id: "hand", label: "Main (se déplacer)", key: "H", icon: "sk-hand" },
  "-",
  { id: "pen", label: "Stylo", key: "P", icon: "sk-pen" },
  { id: "pencil", label: "Crayon", key: "B", icon: "sk-pencil" },
  { id: "marker", label: "Surligneur", key: "M", icon: "sk-marker" },
  { id: "eraser", label: "Gomme", key: "E", icon: "sk-eraser" },
  "-",
  { id: "shape", label: "Formes", key: "R", icon: "sk-shapes" },
  { id: "text", label: "Texte", key: "T", icon: "sk-text" },
  { id: "note", label: "Post-it", key: "N", icon: "sk-note" },
  "-",
  { id: "fill", label: "Remplissage", key: "F", icon: "sk-fill" },
  { id: "picker", label: "Pipette", key: "I", icon: "sk-picker" },
];
const SHAPES: [ShapeKind, string, string][] = [
  ["rect", "Rectangle", "R"], ["ellipse", "Ellipse", "O"], ["line", "Ligne", "L"], ["arrow", "Flèche", "A"], ["triangle", "Triangle", "Y"],
];
const TOOL_HINT: Partial<Record<Tool, string>> = {
  hand: "Glisse pour te déplacer · Ctrl + molette ou pince pour zoomer",
  picker: "Clique sur un trait ou une couleur pour la reprendre",
};

/** Éléments copiés (Ctrl+C), partagés entre les dessins. */
let clipboard: Item[] = [];

export function renderEditor(root: HTMLElement, ctx: ModuleContext, doc: Drawing, store: DrawingStore, onBack: () => void): () => void {
  const style: Style = { ...DEFAULT_STYLE, ...ctx.storage.get<Partial<Style>>("style", {}) };
  style.sizes = { ...DEFAULT_STYLE.sizes, ...style.sizes };
  const prefs: Prefs = { ...DEFAULT_PREFS, ...ctx.storage.get<Partial<Prefs>>("prefs", {}) };
  let recent = ctx.storage.get<string[]>("recent", []);
  let pageIdx = 0;
  let lastDrawTool: Tool = "pen";

  root.innerHTML = `<div class="sk-ed">
    <header class="sk-head">
      <button class="sk-pill sk-back" data-act="back" title="Retour à Mes dessins">${icon("chevl", 16)}<span>Mes dessins</span></button>
      <input class="sk-name" value="${esc(doc.name)}" aria-label="Nom du dessin" maxlength="120" spellcheck="false">
      <span class="sk-saved mono" aria-live="polite"></span>
      <span class="grow"></span>
      <div class="sk-group">
        <button class="sk-icon" data-act="undo" title="Annuler (Ctrl+Z)" aria-label="Annuler">${icon("undo", 18)}</button>
        <button class="sk-icon" data-act="redo" title="Rétablir (Ctrl+Y)" aria-label="Rétablir">${icon("redo", 18)}</button>
      </div>
      <button class="sk-pill" data-act="bg" aria-haspopup="true" title="Fond de la page">${icon("grid", 16)}<span class="sk-bg-label"></span></button>
      <button class="sk-pill" data-act="prefs" aria-haspopup="true" title="Réglages du stylet et de la souris">${icon("stylus", 16)}<span>Stylet</span></button>
      <button class="sk-pill sk-primary" data-act="export" aria-haspopup="true">${icon("share", 16)}<span>Exporter</span></button>
    </header>
    <div class="sk-stage">
      <div class="sk-host"></div>
      <div class="sk-empty" hidden>
        <span class="sk-empty-ico">${icon("dessin", 30)}</span>
        <strong>Page blanche, à toi de jouer</strong>
        <span>Dessine à la souris, au stylet ou au doigt. Espace + glisser pour te déplacer, Ctrl + molette pour zoomer.</span>
      </div>
      <div class="sk-tools" role="toolbar" aria-label="Outils" aria-orientation="vertical">
        ${TOOLS.map((t) => (t === "-" ? `<span class="sk-sep" aria-hidden="true"></span>` : `<button class="sk-tool" data-tool="${t.id}" title="${esc(t.label)} (${t.key})" aria-label="${esc(t.label)}" aria-keyshortcuts="${t.key}">${icon(t.icon, 20)}</button>`)).join("")}
        <span class="sk-sep" aria-hidden="true"></span>
        <button class="sk-tool" data-act="image" title="Importer une image (G)" aria-label="Importer une image">${icon("pictures", 20)}</button>
      </div>
      <div class="sk-style" role="toolbar" aria-label="Style"></div>
      <div class="sk-pages" role="tablist" aria-label="Pages"></div>
      <div class="sk-zoom">
        <button class="sk-icon sm" data-act="zout" title="Zoom arrière (−)" aria-label="Zoom arrière">${icon("minus", 16)}</button>
        <button class="sk-zval mono" data-act="zmenu" aria-haspopup="true" title="Niveau de zoom"></button>
        <button class="sk-icon sm" data-act="zin" title="Zoom avant (+)" aria-label="Zoom avant">${icon("plus", 16)}</button>
        <button class="sk-icon sm" data-act="fit" title="Ajuster (Maj+1)" aria-label="Ajuster à l'écran">${icon("fit", 16)}</button>
      </div>
    </div>
  </div>`;

  const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const stage = $(".sk-stage");
  const savedEl = $(".sk-saved");
  const styleBar = $(".sk-style");
  const pagesEl = $(".sk-pages");

  // ---------- Enregistrement automatique ----------

  let saveTimer = 0;
  let thumbTimer = 0;
  let dirty = false;
  const setSaved = (t: string) => (savedEl.textContent = t);
  const flush = async () => {
    clearTimeout(saveTimer);
    if (!dirty) return;
    dirty = false;
    board.rememberView();
    setSaved("Enregistrement…");
    try {
      await store.save(doc);
      setSaved("Enregistré");
    } catch (e) {
      dirty = true;
      setSaved("Pas enregistré");
      ctx.toast(`Impossible d'enregistrer : ${String(e)}`, true);
    }
  };
  const markDirty = () => {
    dirty = true;
    setSaved("Modifié");
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(flush, 900);
    clearTimeout(thumbTimer);
    thumbTimer = window.setTimeout(drawPages, 500);
  };

  // ---------- Tableau ----------

  const board = new Board($(".sk-host"), {
    style: () => style,
    prefs: () => prefs,
    onChange: () => {
      markDirty();
      syncUndo();
      syncEmpty();
    },
    onSelection: () => drawStyle(),
    onView: () => syncZoom(),
    onPick: (c) => {
      setColor(c);
      setTool(lastDrawTool);
      ctx.toast("Couleur reprise");
    },
    onContext: (x, y, it) => contextMenu(x, y, it),
    onToast: (m, err) => ctx.toast(m, err),
  });

  const page = () => doc.pages[pageIdx];
  const persistStyle = () => ctx.storage.set("style", style);

  function setColor(c: string) {
    if (board.tool === "marker") style.markerColor = c;
    else style.color = c;
    if (c !== INK && !COLORS.some(([x]) => x.toLowerCase() === c.toLowerCase())) {
      recent = [c, ...recent.filter((x) => x.toLowerCase() !== c.toLowerCase())].slice(0, 4);
      ctx.storage.set("recent", recent);
    }
    persistStyle();
    if (board.tool === "select" && board.sel.size) board.recolorSelection(c);
    drawStyle();
    board.redrawOverlay();
  }

  function setTool(t: Tool) {
    if (t === "pen" || t === "pencil" || t === "marker" || t === "shape" || t === "text") lastDrawTool = t;
    board.setTool(t);
    root.querySelectorAll<HTMLElement>("[data-tool]").forEach((b) => {
      const on = b.dataset.tool === t;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    ctx.storage.set("tool", t);
    drawStyle();
  }

  // ---------- Barre de style ----------

  const swatch = (c: string, label: string, on: boolean, attr = "data-color") => {
    const fill = c === INK ? board.inkColor() : c;
    return `<button class="sk-sw ${on ? "on" : ""} ${c === INK ? "ink" : ""}" ${attr}="${esc(c)}" title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${on}" style="--sw:${esc(fill)}"><i></i></button>`;
  };

  function colorsHtml(current: string): string {
    const cur = current.toLowerCase();
    const recentOnes = recent.filter((r) => !COLORS.some(([x]) => x.toLowerCase() === r.toLowerCase()));
    return `<div class="sk-row" role="group" aria-label="Couleur">
      ${COLORS.map(([c, n]) => swatch(c, n, c.toLowerCase() === cur)).join("")}
      ${recentOnes.length ? `<span class="sk-vsep"></span>${recentOnes.map((c) => swatch(c, `Récente ${c}`, c.toLowerCase() === cur)).join("")}` : ""}
      <label class="sk-sw sk-custom" title="Autre couleur" aria-label="Autre couleur"><i></i><input type="color" value="${esc(current.startsWith("#") ? current.slice(0, 7) : "#5b5bf6")}"></label>
    </div>`;
  }

  function sizesHtml(key: SizeKey): string {
    const v = style.sizes[key];
    const max = SIZES[key][5];
    return `<span class="sk-vsep"></span><div class="sk-row" role="group" aria-label="Taille">
      ${SIZES[key].map((s) => `<button class="sk-size ${s === v ? "on" : ""}" data-size="${s}" title="${s} px" aria-label="Taille ${s}" aria-pressed="${s === v}"><i style="--d:${Math.max(3, Math.round((s / max) * 18))}px"></i></button>`).join("")}
      <button class="sk-chip mono" data-act="size-more" aria-haspopup="true" title="Taille précise">${key === "text" ? v : v} px</button>
    </div>`;
  }

  const opacityHtml = () => `<button class="sk-chip mono" data-act="opacity" aria-haspopup="true" title="Opacité">${icon("eye", 14)}${Math.round(style.opacity * 100)} %</button>`;
  const seg = (items: [string, string, boolean, string?][], attr: string, label: string) =>
    `<div class="sk-seg" role="group" aria-label="${esc(label)}">${items.map(([v, t, on, ico]) => `<button data-${attr}="${v}" class="${on ? "on" : ""}" aria-pressed="${on}" title="${esc(t)}" ${ico ? `aria-label="${esc(t)}"` : ""}>${ico ? icon(ico, 18) : esc(t)}</button>`).join("")}</div>`;

  function drawStyle() {
    const t = board.tool;
    let html = "";
    if (t === "select") {
      const n = board.sel.size;
      html = n
        ? `${colorsHtml(style.color)}<span class="sk-vsep"></span>
           <span class="sk-count mono">${n} élément${n > 1 ? "s" : ""}</span>
           <button class="sk-chip" data-act="dup" title="Dupliquer (Ctrl+D)">${icon("copy", 15)}Dupliquer</button>
           <button class="sk-chip danger" data-act="del" title="Supprimer (Suppr)">${icon("trash", 15)}Supprimer</button>`
        : `<span class="sk-hint">Clique sur un élément, ou entoure-en plusieurs pour les sélectionner. Maj pour en ajouter.</span>`;
    } else if (t === "pen" || t === "pencil" || t === "marker") {
      html = colorsHtml(t === "marker" ? style.markerColor : style.color) + sizesHtml(t) + (t === "marker" ? "" : `<span class="sk-vsep"></span>${opacityHtml()}`);
    } else if (t === "eraser") {
      html = seg([["object", "Effacer des traits entiers", style.eraser === "object"], ["precise", "Gomme précise", style.eraser === "precise"]], "eraser", "Type de gomme") + sizesHtml("eraser") +
        `<span class="sk-hint">Les images et post-it ne s'effacent pas : sélectionne-les et appuie sur Suppr.</span>`;
    } else if (t === "shape") {
      html = seg(SHAPES.map(([k, n, key]) => [k, `${n} (${key})`, style.shape === k, `sk-${k}`]), "shape", "Forme") + `<span class="sk-vsep"></span>` + colorsHtml(style.color) + sizesHtml("shape") +
        `<span class="sk-vsep"></span>` + seg([["0", "Plein", !style.dash], ["1", "Tirets", style.dash]], "dash", "Trait") +
        `<button class="sk-chip ${style.fill ? "on" : ""}" data-act="fill-toggle" aria-pressed="${style.fill}" title="Remplir les formes fermées">Remplir</button>`;
    } else if (t === "text") {
      html = colorsHtml(style.color) + sizesHtml("text") + `<button class="sk-chip sk-bold ${style.bold ? "on" : ""}" data-act="bold" aria-pressed="${style.bold}" title="Gras">G</button>`;
    } else if (t === "note") {
      html = `<div class="sk-row" role="group" aria-label="Couleur du post-it">${NOTE_COLORS.map(([c, n]) => swatch(c, n, c === style.noteColor, "data-note")).join("")}</div><span class="sk-hint">Clique sur le tableau pour poser un post-it.</span>`;
    } else if (t === "fill") {
      html = colorsHtml(style.color) + `<span class="sk-vsep"></span>${opacityHtml()}<span class="sk-hint">Clique dans une forme fermée pour la remplir.</span>`;
    } else html = `<span class="sk-hint">${esc(TOOL_HINT[t] ?? "")}</span>`;
    styleBar.innerHTML = html;
    styleBar.hidden = !html;
    bindStyle();
  }

  function bindStyle() {
    styleBar.querySelectorAll<HTMLElement>("[data-color]").forEach((b) => (b.onclick = () => setColor(b.dataset.color!)));
    styleBar.querySelectorAll<HTMLElement>("[data-note]").forEach((b) => (b.onclick = () => {
      style.noteColor = b.dataset.note!;
      persistStyle();
      if (board.sel.size) board.updateSelection((i) => (i.type === "note" ? { ...i, color: style.noteColor } : i));
      drawStyle();
    }));
    const custom = styleBar.querySelector<HTMLInputElement>(".sk-custom input");
    if (custom) custom.onchange = () => setColor(custom.value.toUpperCase());
    styleBar.querySelectorAll<HTMLElement>("[data-size]").forEach((b) => (b.onclick = () => setSize(Number(b.dataset.size))));
    styleBar.querySelectorAll<HTMLElement>("[data-eraser]").forEach((b) => (b.onclick = () => ((style.eraser = b.dataset.eraser as Style["eraser"]), persistStyle(), drawStyle())));
    styleBar.querySelectorAll<HTMLElement>("[data-shape]").forEach((b) => (b.onclick = () => ((style.shape = b.dataset.shape as ShapeKind), persistStyle(), drawStyle())));
    styleBar.querySelectorAll<HTMLElement>("[data-dash]").forEach((b) => (b.onclick = () => {
      style.dash = b.dataset.dash === "1";
      persistStyle();
      if (board.sel.size) board.updateSelection((i) => (i.type === "shape" ? { ...i, dash: style.dash } : i));
      drawStyle();
    }));
    const act = (a: string, fn: (b: HTMLElement) => void) => {
      const b = styleBar.querySelector<HTMLElement>(`[data-act="${a}"]`);
      if (b) b.onclick = () => fn(b);
    };
    act("fill-toggle", () => ((style.fill = !style.fill), persistStyle(), drawStyle()));
    act("bold", () => ((style.bold = !style.bold), persistStyle(), drawStyle()));
    act("dup", () => board.duplicateSelection());
    act("del", () => board.deleteSelection());
    act("size-more", (b) => {
      const key = sizeKey();
      sliderPop(b, "Taille", 1, SIZE_MAX[key], style.sizes[key], (v) => `${v} px`, (v) => setSize(v, false));
    });
    act("opacity", (b) => sliderPop(b, "Opacité", 10, 100, Math.round(style.opacity * 100), (v) => `${v} %`, (v) => {
      style.opacity = v / 100;
      persistStyle();
      const chip = styleBar.querySelector<HTMLElement>('[data-act="opacity"]');
      if (chip) chip.innerHTML = `${icon("eye", 14)}${v} %`;
    }));
  }

  const sizeKey = (): SizeKey => {
    const t = board.tool;
    return t === "pen" || t === "pencil" || t === "marker" || t === "eraser" || t === "shape" || t === "text" ? t : "pen";
  };

  function setSize(v: number, redraw = true) {
    style.sizes[sizeKey()] = v;
    persistStyle();
    if (redraw) drawStyle();
    else {
      const chip = styleBar.querySelector<HTMLElement>('[data-act="size-more"]');
      if (chip) chip.textContent = `${v} px`;
      styleBar.querySelectorAll<HTMLElement>("[data-size]").forEach((b) => b.classList.toggle("on", Number(b.dataset.size) === v));
    }
    board.redrawOverlay();
  }

  // ---------- Petites fenêtres ----------

  let closePop: (() => void) | null = null;
  function popover(anchor: HTMLElement, html: string, bind: (el: HTMLElement) => void, cls = "") {
    closePop?.();
    const el = document.createElement("div");
    el.className = `sk-pop ${cls}`;
    el.setAttribute("role", "dialog");
    el.innerHTML = html;
    root.querySelector(".sk-ed")!.appendChild(el);
    const a = anchor.getBoundingClientRect();
    const host = root.querySelector(".sk-ed")!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(a.left - host.left, host.width - r.width - 8))}px`;
    // Sous le bouton (barre du haut) ou au-dessus (zoom, en bas) ; défile si la place manque.
    const below = a.bottom - host.top + 8;
    const above = a.top - host.top - 8;
    if (above > host.height / 2) {
      el.style.maxHeight = `${above - 8}px`;
      el.style.top = `${Math.max(8, above - Math.min(r.height, above - 8))}px`;
    } else {
      el.style.maxHeight = `${Math.max(160, host.height - below - 8)}px`;
      el.style.top = `${below}px`;
    }
    const out = (e: Event) => !el.contains(e.target as Node) && !anchor.contains(e.target as Node) && close();
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), close(), anchor.focus());
    const close = () => {
      el.remove();
      window.removeEventListener("pointerdown", out, true);
      window.removeEventListener("keydown", key, true);
      closePop = null;
    };
    setTimeout(() => (window.addEventListener("pointerdown", out, true), window.addEventListener("keydown", key, true)));
    closePop = close;
    bind(el);
    el.querySelector<HTMLElement>("button, input")?.focus();
  }

  function sliderPop(anchor: HTMLElement, label: string, min: number, max: number, value: number, fmt: (v: number) => string, on: (v: number) => void) {
    popover(anchor, `<label class="sk-slider"><span>${esc(label)}</span><input type="range" min="${min}" max="${max}" value="${value}"><b class="mono">${esc(fmt(value))}</b></label>`, (el) => {
      const r = el.querySelector<HTMLInputElement>("input")!;
      r.oninput = () => {
        el.querySelector("b")!.textContent = fmt(Number(r.value));
        on(Number(r.value));
      };
    });
  }

  function bgPop(anchor: HTMLElement) {
    popover(anchor, `<div class="sk-pop-title">Fond de la page</div><div class="sk-bgs">${BACKGROUNDS.map(([b]) => [b, bgLabel(b)] as const).map(([b, n]) => `<button class="sk-bgopt ${page().bg === b ? "on" : ""}" data-bg="${b}" aria-pressed="${page().bg === b}"><span class="sk-bgprev bg-${b}" style="--paper:${palette(b).paper};--ink:${palette(b).grid}"></span>${esc(n)}</button>`).join("")}</div>`, (el) => {
      el.querySelectorAll<HTMLElement>("[data-bg]").forEach((b) => (b.onclick = () => {
        setBg(b.dataset.bg as Bg);
        closePop?.();
      }));
    });
  }

  function setBg(bg: Bg) {
    page().bg = bg;
    ctx.storage.set("bg", bg);
    board.refreshPalette();
    syncBg();
    drawStyle();
    markDirty();
  }

  function prefsPop(anchor: HTMLElement) {
    const tg = (k: keyof Prefs, t: string, sub: string) => `<label class="sk-toggle"><input type="checkbox" data-pref="${k}" ${prefs[k] ? "checked" : ""}><span><strong>${esc(t)}</strong><small>${esc(sub)}</small></span></label>`;
    popover(anchor, `<div class="sk-pop-title">Stylet et souris</div>
      ${tg("penOnly", "Stylet seulement", "Le doigt et la paume déplacent le tableau au lieu de dessiner.")}
      ${tg("simPressure", "Pression simulée à la souris", "Le trait s'affine quand tu vas vite.")}
      ${tg("recognize", "Reconnaissance des formes", "Garde le stylo immobile à la fin d'un trait pour en faire une forme nette.")}
      ${tg("perfect", "Formes parfaites", "Carrés, cercles et angles droits par défaut (Maj inverse).")}
      <div class="sk-pop-sub">Courbe de pression du stylet</div>
      ${seg([["soft", "Douce", prefs.curve === "soft"], ["normal", "Normale", prefs.curve === "normal"], ["firm", "Ferme", prefs.curve === "firm"]], "curve", "Courbe de pression")}
      <p class="sk-pop-note">Douce : un trait épais même en appuyant peu. Ferme : il faut appuyer plus fort.</p>`, (el) => {
      el.querySelectorAll<HTMLInputElement>("[data-pref]").forEach((i) => (i.onchange = () => {
        (prefs as unknown as Record<string, boolean>)[i.dataset.pref!] = i.checked;
        ctx.storage.set("prefs", prefs);
      }));
      el.querySelectorAll<HTMLElement>("[data-curve]").forEach((b) => (b.onclick = () => {
        prefs.curve = b.dataset.curve as Prefs["curve"];
        ctx.storage.set("prefs", prefs);
        el.querySelectorAll<HTMLElement>("[data-curve]").forEach((x) => (x.classList.toggle("on", x === b), x.setAttribute("aria-pressed", String(x === b))));
      }));
    }, "sk-pop-prefs");
  }

  let transparent = ctx.storage.get("transparent", false);
  function exportPop(anchor: HTMLElement) {
    const sel = board.selected();
    popover(anchor, `<div class="sk-pop-title">Exporter ${sel.length ? "la sélection" : "la page"}</div>
      <button class="sk-menu-btn" data-x="png">${icon("pictures", 18)}<span><strong>Image PNG</strong><small>${sel.length ? `${sel.length} élément${sel.length > 1 ? "s" : ""} sélectionné${sel.length > 1 ? "s" : ""}` : `Page ${pageIdx + 1}, en haute définition`}</small></span></button>
      <button class="sk-menu-btn" data-x="svg">${icon("documents", 18)}<span><strong>Image SVG</strong><small>Vectoriel, net à toutes les tailles</small></span></button>
      <button class="sk-menu-btn" data-x="copy">${icon("copy", 18)}<span><strong>Copier l'image</strong><small>À coller dans un message ou un document</small></span></button>
      <label class="sk-toggle"><input type="checkbox" data-x-t ${transparent ? "checked" : ""}><span><strong>Fond transparent</strong></span></label>`, (el) => {
      el.querySelector<HTMLInputElement>("[data-x-t]")!.onchange = (e) => ctx.storage.set("transparent", (transparent = (e.target as HTMLInputElement).checked));
      el.querySelectorAll<HTMLElement>("[data-x]").forEach((b) => (b.onclick = () => {
        closePop?.();
        const what = b.dataset.x;
        if (what === "png") exportPng();
        else if (what === "svg") exportSvg();
        else copyImage();
      }));
    });
  }

  function zoomPop(anchor: HTMLElement) {
    popover(anchor, `<div class="sk-zlist">${[25, 50, 75, 100, 150, 200, 300, 400].map((z) => `<button data-z="${z}" class="mono ${Math.round(board.view.z * 100) === z ? "on" : ""}">${z} %</button>`).join("")}<button data-z="fit">Ajuster</button></div>`, (el) => {
      el.querySelectorAll<HTMLElement>("[data-z]").forEach((b) => (b.onclick = () => {
        closePop?.();
        if (b.dataset.z === "fit") board.fit();
        else board.zoomAt(Number(b.dataset.z) / 100);
      }));
    });
  }

  // ---------- Export ----------

  const exportItems = () => (board.selected().length ? board.selected() : page().items);
  const fileBase = () => (doc.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Dessin") + (doc.pages.length > 1 ? ` - page ${pageIdx + 1}` : "");
  const pngCanvas = () => renderPage(page(), { maxW: 0, maxH: 0, items: exportItems(), transparent, scale: 2, pad: 32 });

  async function exportPng() {
    if (!exportItems().length) return ctx.toast("Rien à exporter : la page est vide.", true);
    try {
      const path = await saveDialog({ defaultPath: `${fileBase()}.png`, filters: [{ name: "Image PNG", extensions: ["png"] }] });
      if (!path) return;
      await ctx.invoke("image_save", { path, dataUrl: pngCanvas().toDataURL("image/png") });
      ctx.toast("Image enregistrée");
    } catch (e) {
      ctx.toast(`Export impossible : ${String(e)}`, true);
    }
  }

  async function exportSvg() {
    if (!exportItems().length) return ctx.toast("Rien à exporter : la page est vide.", true);
    try {
      const path = await saveDialog({ defaultPath: `${fileBase()}.svg`, filters: [{ name: "Image SVG", extensions: ["svg"] }] });
      if (!path) return;
      await ctx.invoke("write_text_file", { path, contents: toSvg(page(), exportItems(), transparent) });
      ctx.toast("SVG enregistré");
    } catch (e) {
      ctx.toast(`Export impossible : ${String(e)}`, true);
    }
  }

  async function copyImage() {
    if (!exportItems().length) return ctx.toast("Rien à copier : la page est vide.", true);
    try {
      const blob = new Promise<Blob>((ok, ko) => pngCanvas().toBlob((b) => (b ? ok(b) : ko(new Error("PNG"))), "image/png"));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      ctx.toast("Image copiée");
    } catch {
      ctx.toast("Copie impossible ici. Exporte en PNG à la place.", true);
    }
  }

  // ---------- Images ----------

  function placeImage(src: string, w: number, h: number) {
    const { w: vw, h: vh } = board.size;
    const v = board.view;
    const k = Math.min(1, (vw * 0.6) / v.z / w, (vh * 0.6) / v.z / h);
    const c = board.screenToWorld(vw / 2, vh / 2);
    const it: ImageItem = { id: uid(), type: "image", x: Math.round(c.x - (w * k) / 2), y: Math.round(c.y - (h * k) / 2), w: Math.round(w * k), h: Math.round(h * k), src };
    board.insert([it]);
    setTool("select");
  }

  /** Réduit les très grandes images (document léger, enregistrement rapide). */
  function loadImage(src: string): Promise<void> {
    return new Promise((ok, ko) => {
      const im = new Image();
      im.onload = () => {
        const max = 2400;
        const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
        let out = src;
        if (k < 1 || src.length > 3_000_000) {
          const c = document.createElement("canvas");
          c.width = Math.round(im.naturalWidth * k);
          c.height = Math.round(im.naturalHeight * k);
          c.getContext("2d")!.drawImage(im, 0, 0, c.width, c.height);
          out = src.startsWith("data:image/png") && k === 1 ? src : c.toDataURL("image/jpeg", 0.9);
          if (src.startsWith("data:image/png") && k < 1) out = c.toDataURL("image/png");
        }
        placeImage(out, im.naturalWidth * k, im.naturalHeight * k);
        ok();
      };
      im.onerror = () => ko(new Error("Image illisible"));
      im.src = src;
    });
  }

  async function importImage() {
    try {
      const path = await openDialog({ multiple: false, filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] }] });
      if (!path || Array.isArray(path)) return;
      const src = await ctx.invoke<string>("image_read", { path });
      await loadImage(src);
    } catch (e) {
      ctx.toast(`Impossible d'importer l'image : ${String(e)}`, true);
    }
  }

  const onPaste = (e: ClipboardEvent) => {
    if (isTyping(e.target)) return;
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
    if (file) {
      e.preventDefault();
      const r = new FileReader();
      r.onload = () => loadImage(String(r.result)).catch((err) => ctx.toast(String(err), true));
      r.readAsDataURL(file);
      return;
    }
    if (clipboard.length) {
      e.preventDefault();
      pasteItems();
    }
  };

  function pasteItems() {
    if (!clipboard.length) return;
    const copies = clipboard.map((i) => translate(withNewId(i), 24, 24));
    clipboard = copies;
    board.insert(copies);
  }

  // ---------- Pages ----------

  const pageThumbs = new Map<string, string>();
  function drawPages() {
    const thumbs = doc.pages.map((p) => {
      try {
        const url = renderPage(p, { maxW: 112, maxH: 80, pad: 24 }).toDataURL("image/png");
        pageThumbs.set(p.id, url);
      } catch {
        /* miniature indisponible */
      }
      return pageThumbs.get(p.id) ?? "";
    });
    pagesEl.innerHTML = `${doc.pages.map((_p, i) => `<button class="sk-page ${i === pageIdx ? "on" : ""}" data-page="${i}" role="tab" aria-selected="${i === pageIdx}" title="Page ${i + 1}" aria-label="Page ${i + 1}">
        <img src="${thumbs[i]}" alt="" draggable="false"><span class="mono">${i + 1}</span></button>`).join("")}
      <button class="sk-page sk-page-add" data-act="add-page" title="Nouvelle page" aria-label="Nouvelle page">${icon("plus", 18)}</button>`;
    pagesEl.querySelectorAll<HTMLElement>("[data-page]").forEach((b) => {
      const i = Number(b.dataset.page);
      b.onclick = () => goPage(i);
      b.oncontextmenu = (e) => {
        e.preventDefault();
        showMenu(e.clientX, e.clientY, [
          ["Dupliquer la page", () => dupPage(i)],
          ...(i > 0 ? ([["Déplacer à gauche", () => movePage(i, -1)]] as [string, () => void][]) : []),
          ...(i < doc.pages.length - 1 ? ([["Déplacer à droite", () => movePage(i, 1)]] as [string, () => void][]) : []),
          "-",
          ...(doc.pages.length > 1 ? ([["Supprimer la page", () => delPage(i)]] as [string, () => void][]) : []),
        ]);
      };
    });
    pagesEl.querySelector<HTMLElement>("[data-act='add-page']")!.onclick = addPage;
  }

  function goPage(i: number) {
    if (i < 0 || i >= doc.pages.length) return;
    board.rememberView();
    pageIdx = i;
    board.setPage(page());
    syncAll();
  }

  function addPage() {
    board.rememberView();
    doc.pages.splice(pageIdx + 1, 0, newPage(page().bg));
    markDirty();
    goPage(pageIdx + 1);
  }

  function dupPage(i: number) {
    const p = doc.pages[i];
    const copy: Page = { id: uid(), bg: p.bg, items: p.items.map(withNewId), view: p.view };
    doc.pages.splice(i + 1, 0, copy);
    markDirty();
    goPage(i + 1);
  }

  function movePage(i: number, d: number) {
    const [p] = doc.pages.splice(i, 1);
    doc.pages.splice(i + d, 0, p);
    if (pageIdx === i) pageIdx = i + d;
    else if (pageIdx === i + d) pageIdx = i;
    markDirty();
    drawPages();
  }

  function delPage(i: number) {
    if (doc.pages.length < 2) return;
    if (!confirm(`Supprimer la page ${i + 1} ? Tu ne pourras pas l'annuler.`)) return;
    doc.pages.splice(i, 1);
    pageIdx = Math.min(pageIdx >= i && pageIdx > 0 ? pageIdx - 1 : pageIdx, doc.pages.length - 1);
    markDirty();
    board.setPage(page());
    syncAll();
  }

  // ---------- Menus ----------

  function contextMenu(x: number, y: number, it: Item | null) {
    if (it || board.sel.size) {
      showMenu(x, y, [
        ["Copier", copySel, "Ctrl+C"],
        ["Couper", () => (copySel(), board.deleteSelection()), "Ctrl+X"],
        ["Dupliquer", () => board.duplicateSelection(), "Ctrl+D"],
        "-",
        ["Premier plan", () => board.arrange(true), "Ctrl+]"],
        ["Arrière-plan", () => board.arrange(false), "Ctrl+["],
        "-",
        ["Exporter la sélection en PNG", exportPng],
        ["Copier comme image", copyImage],
        "-",
        ["Supprimer", () => board.deleteSelection(), "Suppr"],
      ]);
    } else {
      showMenu(x, y, [
        ...(clipboard.length ? ([["Coller", pasteItems, "Ctrl+V"]] as [string, () => void, string][]) : []),
        ["Tout sélectionner", () => board.selectAll(), "Ctrl+A"],
        ["Ajuster la vue", () => board.fit(), "Maj+1"],
        ["Importer une image…", importImage],
        "-",
        "#Fond",
        ...BACKGROUNDS.map(([b]) => [`${page().bg === b ? "• " : ""}${bgLabel(b)}`, () => setBg(b)] as [string, () => void]),
        "-",
        ["Exporter la page en PNG", exportPng],
      ]);
    }
  }

  function copySel() {
    clipboard = board.selected();
    if (clipboard.length) ctx.toast(`${clipboard.length} élément${clipboard.length > 1 ? "s copiés" : " copié"}`);
  }

  // ---------- Synchronisation de l'interface ----------

  function syncUndo() {
    $<HTMLButtonElement>("[data-act='undo']").disabled = !board.canUndo();
    $<HTMLButtonElement>("[data-act='redo']").disabled = !board.canRedo();
  }
  function syncZoom() {
    $(".sk-zval").textContent = `${Math.round(board.view.z * 100)} %`;
  }
  function syncBg() {
    $(".sk-bg-label").textContent = bgLabel(page().bg);
    stage.dataset.bg = page().bg;
  }
  function syncEmpty() {
    $(".sk-empty").hidden = page().items.length > 0;
  }
  function syncAll() {
    syncUndo();
    syncZoom();
    syncBg();
    syncEmpty();
    drawPages();
    drawStyle();
  }

  // ---------- Boutons ----------

  root.querySelectorAll<HTMLElement>("[data-tool]").forEach((b) => (b.onclick = () => setTool(b.dataset.tool as Tool)));
  root.querySelector<HTMLElement>(".sk-ed")!.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!b || styleBar.contains(b) || pagesEl.contains(b)) return;
    switch (b.dataset.act) {
      case "back": return leave();
      case "undo": return board.undo();
      case "redo": return board.redo();
      case "bg": return bgPop(b);
      case "prefs": return prefsPop(b);
      case "export": return exportPop(b);
      case "image": return void importImage();
      case "zin": return board.zoomAt(board.view.z * 1.25);
      case "zout": return board.zoomAt(board.view.z / 1.25);
      case "zmenu": return zoomPop(b);
      case "fit": return board.fit();
    }
  });

  const nameInput = $<HTMLInputElement>(".sk-name");
  nameInput.onchange = () => {
    doc.name = nameInput.value.trim() || "Sans titre";
    nameInput.value = doc.name;
    markDirty();
  };
  nameInput.onkeydown = (e) => e.key === "Enter" && nameInput.blur();

  // Stylet détecté : on propose une fois le mode « Stylet seulement ».
  const penHint = (e: PointerEvent) => {
    if (e.pointerType !== "pen" || prefs.penOnly || ctx.storage.get("penHint", false)) return;
    ctx.storage.set("penHint", true);
    ctx.toast("Stylet détecté. Active « Stylet seulement » (bouton Stylet, en haut) pour poser ta main sur l’écran sans dessiner.");
  };
  stage.addEventListener("pointerdown", penHint, true);

  // ---------- Clavier ----------

  const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  const KEYS: Record<string, () => void> = {
    v: () => setTool("select"), h: () => setTool("hand"), p: () => setTool("pen"), b: () => setTool("pencil"), m: () => setTool("marker"),
    e: () => setTool("eraser"), t: () => setTool("text"), n: () => setTool("note"), f: () => setTool("fill"), i: () => setTool("picker"),
    g: () => void importImage(),
  };
  const SHAPE_KEYS: Record<string, ShapeKind> = { r: "rect", o: "ellipse", l: "line", a: "arrow", y: "triangle" };

  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected || isTyping(e.target) || document.querySelector(".modal-backdrop, .modal.open")) return;
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    const stop = () => (e.preventDefault(), e.stopPropagation());
    if (mod) {
      if (k === "z" && !e.shiftKey) return stop(), board.undo();
      if (k === "y" || (k === "z" && e.shiftKey)) return stop(), board.redo();
      if (k === "a") return stop(), board.selectAll();
      if (k === "d") return stop(), board.duplicateSelection();
      if (k === "c" && e.shiftKey) return stop(), void copyImage();
      if (k === "c") return board.sel.size ? (stop(), copySel()) : undefined;
      if (k === "x" && board.sel.size) return stop(), copySel(), board.deleteSelection();
      if (k === "s") return stop(), void flush().then(() => ctx.toast("Enregistré"));
      if (k === "e" && e.shiftKey) return stop(), void exportPng();
      if (k === "0") return stop(), board.zoomAt(1);
      if (k === "=" || k === "+") return stop(), board.zoomAt(board.view.z * 1.25);
      if (k === "-") return stop(), board.zoomAt(board.view.z / 1.25);
      if (k === "]") return stop(), board.arrange(true);
      if (k === "[") return stop(), board.arrange(false);
      return;
    }
    if (e.altKey) return;
    if (e.key === " ") {
      stop();
      if (!board.space) (board.space = true, board.updateCursor(), board.redrawOverlay());
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") return board.sel.size ? (stop(), board.deleteSelection()) : undefined;
    if (e.key === "Escape") {
      if (board.sel.size) return stop(), board.select([]);
      return;
    }
    if (e.key === "PageDown") return stop(), goPage(pageIdx + 1);
    if (e.key === "PageUp") return stop(), goPage(pageIdx - 1);
    if (e.key.startsWith("Arrow") && board.sel.size) {
      const d = e.shiftKey ? 10 : 1;
      stop();
      return board.nudge(e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0, e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0);
    }
    if (e.key === "!" || (e.shiftKey && e.code === "Digit1")) return stop(), board.fit();
    if (k === "+" || k === "=") return stop(), board.zoomAt(board.view.z * 1.25);
    if (k === "-") return stop(), board.zoomAt(board.view.z / 1.25);
    if (k === "[" || k === "]") {
      const key = sizeKey();
      const list = SIZES[key];
      const cur = style.sizes[key];
      const next = k === "]" ? list.find((s) => s > cur) ?? Math.min(SIZE_MAX[key], cur + 8) : [...list].reverse().find((s) => s < cur) ?? Math.max(1, cur - 1);
      stop();
      return setSize(next);
    }
    if (e.shiftKey) return;
    if (SHAPE_KEYS[k]) {
      stop();
      style.shape = SHAPE_KEYS[k];
      persistStyle();
      return setTool("shape");
    }
    if (KEYS[k]) return stop(), KEYS[k]();
    if (/^[1-6]$/.test(k)) {
      const key = sizeKey();
      if (board.tool === "select" || board.tool === "hand") return;
      stop();
      return setSize(SIZES[key][Number(k) - 1]);
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === " " && board.space) {
      board.space = false;
      board.updateCursor();
      board.redrawOverlay();
    }
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("paste", onPaste);
  const onUnload = () => void flush();
  window.addEventListener("beforeunload", onUnload);

  // ---------- Départ ----------

  let left = false;
  function leave() {
    if (left) return;
    left = true;
    cleanup();
    onBack();
  }

  board.setPage(page());
  setTool(ctx.storage.get<Tool>("tool", "pen"));
  syncAll();
  setSaved("Enregistré");

  function cleanup() {
    closePop?.();
    clearTimeout(thumbTimer);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("paste", onPaste);
    window.removeEventListener("beforeunload", onUnload);
    board.commitText();
    void flush();
    board.destroy();
  }

  return () => {
    if (!left) {
      left = true;
      cleanup();
    }
  };
}

export { ZMIN, ZMAX };
