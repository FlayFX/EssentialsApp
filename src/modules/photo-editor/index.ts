/**
 * Retouche photo : réglages (luminosité, contraste, saturation…), filtres,
 * recadrage, rotation, miroir, redimensionnement, dessin et texte, export
 * PNG / JPEG / WebP. Tout se fait sur un canvas, sans envoyer l'image nulle part.
 */

import { open, save as saveDialog } from "@tauri-apps/plugin-dialog";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";
import { type Annotator, bindToolbar, createAnnotator, type Tool, toolbarHtml } from "../../shared/annotate";

interface Adjust { brightness: number; contrast: number; saturate: number; hue: number; blur: number; sepia: number; grayscale: number; invert: number }
const NEUTRAL: Adjust = { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, sepia: 0, grayscale: 0, invert: 0 };

const SLIDERS: [keyof Adjust, string, number, number][] = [
  ["brightness", "Luminosité", 0, 200], ["contrast", "Contraste", 0, 200], ["saturate", "Saturation", 0, 300],
  ["hue", "Teinte", -180, 180], ["sepia", "Sépia", 0, 100], ["grayscale", "Noir et blanc", 0, 100],
  ["blur", "Flou", 0, 20], ["invert", "Inverser", 0, 100],
];

const PRESETS: [string, Partial<Adjust>][] = [
  ["Original", {}], ["Vif", { saturate: 150, contrast: 115 }], ["Noir & blanc", { grayscale: 100, contrast: 120 }],
  ["Vintage", { sepia: 55, contrast: 90, brightness: 105, saturate: 80 }], ["Chaud", { sepia: 25, saturate: 125, hue: -8 }],
  ["Froid", { hue: 15, saturate: 90, brightness: 102 }], ["Doux", { contrast: 85, brightness: 110, saturate: 90 }],
  ["Dramatique", { contrast: 150, brightness: 90, saturate: 120 }], ["Rétro", { sepia: 35, hue: -15, contrast: 110 }],
];

const DRAW_TOOLS: Tool[] = ["arrow", "rect", "ellipse", "line", "pen", "highlight", "text", "counter", "pixelate"];

const filterCss = (a: Adjust) =>
  `brightness(${a.brightness}%) contrast(${a.contrast}%) saturate(${a.saturate}%) hue-rotate(${a.hue}deg) sepia(${a.sepia}%) grayscale(${a.grayscale}%) blur(${a.blur}px) invert(${a.invert}%)`;

/**
 * Réglages appliqués pixel par pixel, avec les mêmes formules que les filtres
 * CSS de l'aperçu (le filtre de canvas n'existe pas dans tous les moteurs web).
 */
function applyAdjust(img: ImageData, a: Adjust) {
  const d = img.data;
  const b = a.brightness / 100;
  const c = a.contrast / 100;
  // Matrice couleur : saturation, teinte, sépia, noir et blanc (spécification Filter Effects).
  const mul = (m1: number[], m2: number[]) => {
    const r: number[] = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(m1[i * 3] * m2[j] + m1[i * 3 + 1] * m2[3 + j] + m1[i * 3 + 2] * m2[6 + j]);
    return r;
  };
  const s = a.saturate / 100;
  const sat = [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s];
  const h = (a.hue * Math.PI) / 180;
  const cos = Math.cos(h), sin = Math.sin(h);
  const hue = [
    0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928,
    0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.14, 0.072 - cos * 0.072 - sin * 0.283,
    0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072,
  ];
  const p = a.sepia / 100;
  const sep = [0.393 + 0.607 * (1 - p), 0.769 - 0.769 * (1 - p), 0.189 - 0.189 * (1 - p), 0.349 - 0.349 * (1 - p), 0.686 + 0.314 * (1 - p), 0.168 - 0.168 * (1 - p), 0.272 - 0.272 * (1 - p), 0.534 - 0.534 * (1 - p), 0.131 + 0.869 * (1 - p)];
  const g = a.grayscale / 100;
  const gray = [0.2126 + 0.7874 * (1 - g), 0.7152 - 0.7152 * (1 - g), 0.0722 - 0.0722 * (1 - g), 0.2126 - 0.2126 * (1 - g), 0.7152 + 0.2848 * (1 - g), 0.0722 - 0.0722 * (1 - g), 0.2126 - 0.2126 * (1 - g), 0.7152 - 0.7152 * (1 - g), 0.0722 + 0.9278 * (1 - g)];
  // Même ordre que l'aperçu CSS : luminosité, contraste, saturation, teinte, sépia, gris, inversion.
  const m = mul(gray, mul(sep, mul(hue, sat)));
  const inv = a.invert / 100;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] / 255, gg = d[i + 1] / 255, bb = d[i + 2] / 255;
    r = (r * b - 0.5) * c + 0.5;
    gg = (gg * b - 0.5) * c + 0.5;
    bb = (bb * b - 0.5) * c + 0.5;
    r = Math.min(1, Math.max(0, r));
    gg = Math.min(1, Math.max(0, gg));
    bb = Math.min(1, Math.max(0, bb));
    let nr = m[0] * r + m[1] * gg + m[2] * bb;
    let ng = m[3] * r + m[4] * gg + m[5] * bb;
    let nb = m[6] * r + m[7] * gg + m[8] * bb;
    if (inv) {
      nr = nr * (1 - inv) + (1 - nr) * inv;
      ng = ng * (1 - inv) + (1 - ng) * inv;
      nb = nb * (1 - inv) + (1 - nb) * inv;
    }
    d[i] = Math.min(255, Math.max(0, nr * 255));
    d[i + 1] = Math.min(255, Math.max(0, ng * 255));
    d[i + 2] = Math.min(255, Math.max(0, nb * 255));
  }
}

/** Flou : réduction puis agrandissement lissé (rapide et portable). */
function blurCanvas(cv: HTMLCanvasElement, radius: number) {
  const f = Math.max(1, radius / 2);
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(cv.width / f));
  small.height = Math.max(1, Math.round(cv.height / f));
  const s = small.getContext("2d")!;
  s.imageSmoothingQuality = "high";
  s.drawImage(cv, 0, 0, small.width, small.height);
  const c = cv.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  c.clearRect(0, 0, cv.width, cv.height);
  c.drawImage(small, 0, 0, cv.width, cv.height);
}

const isNeutral = (a: Adjust) => (Object.keys(NEUTRAL) as (keyof Adjust)[]).every((k) => a[k] === NEUTRAL[k]);

function full(el: HTMLElement, ctx: ModuleContext) {
  let canvas: HTMLCanvasElement | null = null;
  let ann: Annotator | null = null;
  let adjust: Adjust = { ...NEUTRAL };
  let tab: "adjust" | "geometry" | "draw" | "export" = "adjust";
  let fileName = "image";
  const history: ImageData[] = [];

  const c2d = () => canvas!.getContext("2d")!;
  const snapshot = () => {
    history.push(c2d().getImageData(0, 0, canvas!.width, canvas!.height));
    if (history.length > 25) history.shift();
  };

  /** Applique pour de bon les réglages en cours (avant toute autre opération). */
  function bake() {
    if (!canvas || isNeutral(adjust)) return;
    snapshot();
    const data = c2d().getImageData(0, 0, canvas.width, canvas.height);
    applyAdjust(data, adjust);
    c2d().putImageData(data, 0, 0);
    if (adjust.blur > 0) blurCanvas(canvas, adjust.blur);
    adjust = { ...NEUTRAL };
    canvas.style.filter = "";
  }

  /** Remplace le contenu du canvas par une nouvelle image (rotation, taille…).
   *  L'appelant a déjà copié l'image actuelle et appliqué les réglages. */
  function replace(w: number, h: number, draw: (t: CanvasRenderingContext2D) => void) {
    snapshot();
    canvas!.width = w;
    canvas!.height = h;
    draw(c2d());
    sizeLabel();
  }

  const sizeLabel = () => {
    const l = el.querySelector("#size-label");
    if (l && canvas) l.textContent = `${canvas.width} × ${canvas.height} px`;
  };

  async function load(path: string) {
    try {
      const data = await ctx.invoke<string>("image_read", { path });
      const img = new Image();
      img.src = data;
      await img.decode();
      fileName = (path.split(/[\\/]/).pop() ?? "image").replace(/\.\w+$/, "");
      ctx.storage.set("recent", [path, ...ctx.storage.get<string[]>("recent", []).filter((p) => p !== path)].slice(0, 8));
      editor(img);
    } catch (e) {
      ctx.toast(String(e), true);
    }
  }

  async function pick() {
    const path = await open({ filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif", "avif"] }] });
    if (typeof path === "string") load(path);
  }

  function welcome() {
    const recent = ctx.storage.get<string[]>("recent", []);
    el.innerHTML =
      pageHeader("Retouche photo", "Réglages, filtres, recadrage, dessin et texte, export dans le format de ton choix") +
      `<section class="panel photo-welcome">
        <div class="photo-drop">🖼️<p>Ouvre une image pour commencer</p><button class="btn" id="open">Ouvrir une image</button></div>
        ${recent.length ? `<h2 class="mt">Récentes</h2><div class="file-list">${recent.map((p) => `<div class="file-row" data-path="${esc(p)}">🖼️ <span class="grow ellipsis">${esc(p)}</span></div>`).join("")}</div>` : ""}
      </section>`;
    el.querySelector<HTMLElement>("#open")!.onclick = pick;
    el.querySelectorAll<HTMLElement>("[data-path]").forEach((r) => (r.onclick = () => load(r.dataset.path!)));
  }

  function editor(img: HTMLImageElement) {
    history.length = 0;
    adjust = { ...NEUTRAL };
    el.innerHTML = `<div class="photo-editor">
      <div class="photo-top">
        <button class="btn small secondary" id="open">📂 Ouvrir</button>
        <span class="sub" id="size-label"></span>
        <span class="grow"></span>
        <button class="btn small secondary" id="undo">↶ Annuler</button>
        <button class="btn small secondary" id="compare" title="Maintenir pour voir l'original">👁 Avant</button>
      </div>
      <div class="photo-body">
        <div class="photo-stage"><div class="photo-canvas-wrap"><canvas></canvas><div class="crop-box" hidden></div></div></div>
        <aside class="photo-side">
          <div class="tabs">${(["adjust", "geometry", "draw", "export"] as const).map((t) => `<button class="tab ${t === tab ? "active" : ""}" data-tab="${t}">${{ adjust: "Réglages", geometry: "Cadrage", draw: "Dessin", export: "Exporter" }[t]}</button>`).join("")}</div>
          <div id="panel"></div>
        </aside>
      </div>
    </div>`;
    canvas = el.querySelector("canvas")!;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    c2d().drawImage(img, 0, 0);
    const original = c2d().getImageData(0, 0, canvas.width, canvas.height);
    sizeLabel();
    ann = createAnnotator(canvas, {
      cropBox: el.querySelector<HTMLElement>(".crop-box")!,
      onCropChange: (has) => {
        const b = el.querySelector<HTMLButtonElement>("#crop-apply");
        if (b) b.disabled = !has;
      },
    });

    el.querySelector<HTMLElement>("#open")!.onclick = pick;
    el.querySelector<HTMLElement>("#undo")!.onclick = () => {
      if (!isNeutral(adjust)) {
        adjust = { ...NEUTRAL };
        canvas!.style.filter = "";
        return showPanel();
      }
      const prev = history.pop();
      if (prev) {
        canvas!.width = prev.width;
        canvas!.height = prev.height;
        c2d().putImageData(prev, 0, 0);
        sizeLabel();
      } else ann?.undo();
    };
    // « Avant » : montre l'image d'origine tant que le bouton est enfoncé.
    const cmp = el.querySelector<HTMLElement>("#compare")!;
    let saved: ImageData | null = null;
    cmp.onpointerdown = () => {
      saved = c2d().getImageData(0, 0, canvas!.width, canvas!.height);
      const f = canvas!.style.filter;
      canvas!.dataset.f = f;
      canvas!.style.filter = "";
      canvas!.width = original.width;
      canvas!.height = original.height;
      c2d().putImageData(original, 0, 0);
    };
    cmp.onpointerup = cmp.onpointerleave = () => {
      if (!saved) return;
      canvas!.width = saved.width;
      canvas!.height = saved.height;
      c2d().putImageData(saved, 0, 0);
      canvas!.style.filter = canvas!.dataset.f ?? "";
      saved = null;
    };
    el.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => {
      b.onclick = () => {
        if (tab === "adjust") bake();
        tab = b.dataset.tab as typeof tab;
        el.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("active", x === b));
        showPanel();
      };
    });
    showPanel();
  }

  function showPanel() {
    const panel = el.querySelector<HTMLElement>("#panel")!;
    // Le dessin et le recadrage ne réagissent à la souris que dans leurs onglets.
    canvas!.style.pointerEvents = tab === "draw" || tab === "geometry" ? "auto" : "none";
    el.querySelector<HTMLElement>(".crop-box")!.hidden = true;
    if (tab === "adjust") {
      panel.innerHTML = `<h3>Filtres</h3><div class="filter-grid">${PRESETS.map(([n], i) => `<button class="chip" data-preset="${i}">${n}</button>`).join("")}</div>
        <h3>Réglages</h3>${SLIDERS.map(([k, label, min, max]) => `<label class="field"><span>${label} : <b data-v="${k}">${adjust[k]}</b></span>
          <input type="range" data-adj="${k}" min="${min}" max="${max}" value="${adjust[k]}" /></label>`).join("")}
        <button class="btn small secondary" id="reset-adj">Réinitialiser</button>`;
      const update = () => (canvas!.style.filter = isNeutral(adjust) ? "" : filterCss(adjust));
      panel.querySelectorAll<HTMLInputElement>("[data-adj]").forEach((i) => {
        i.oninput = () => {
          const k = i.dataset.adj as keyof Adjust;
          adjust[k] = Number(i.value);
          panel.querySelector(`[data-v="${k}"]`)!.textContent = i.value;
          update();
        };
      });
      panel.querySelectorAll<HTMLElement>("[data-preset]").forEach((b) => {
        b.onclick = () => ((adjust = { ...NEUTRAL, ...PRESETS[Number(b.dataset.preset)][1] }), update(), showPanel());
      });
      panel.querySelector<HTMLElement>("#reset-adj")!.onclick = () => ((adjust = { ...NEUTRAL }), update(), showPanel());
    } else if (tab === "geometry") {
      ann!.tool = "crop";
      panel.innerHTML = `<h3>Recadrer</h3><p class="sub">Trace la zone à garder sur l'image.</p>
        <button class="btn small" id="crop-apply" disabled>✂️ Appliquer le recadrage</button>
        <h3>Pivoter et retourner</h3><div class="filter-grid">
          <button class="chip" data-rot="-90">⟲ 90°</button><button class="chip" data-rot="90">⟳ 90°</button>
          <button class="chip" data-flip="h">⇋ Miroir</button><button class="chip" data-flip="v">⇵ Retourner</button></div>
        <h3>Taille</h3><div class="row"><input class="input" type="number" id="w" value="${canvas!.width}" min="1" style="width:90px" />×
          <input class="input" type="number" id="h" value="${canvas!.height}" min="1" style="width:90px" /></div>
        <label class="check"><input type="checkbox" id="ratio" checked /> Garder les proportions</label>
        <button class="btn small secondary mt" id="resize">Redimensionner</button>`;
      panel.querySelector<HTMLElement>("#crop-apply")!.onclick = () => (bake(), snapshot(), ann!.applyCrop(), sizeLabel(), showPanel());
      panel.querySelectorAll<HTMLElement>("[data-rot]").forEach((b) => {
        b.onclick = () => {
          const deg = Number(b.dataset.rot);
          const src = document.createElement("canvas");
          src.width = canvas!.width;
          src.height = canvas!.height;
          bake();
          src.getContext("2d")!.drawImage(canvas!, 0, 0);
          replace(canvas!.height, canvas!.width, (t) => {
            t.translate(canvas!.width / 2, canvas!.height / 2);
            t.rotate((deg * Math.PI) / 180);
            t.drawImage(src, -src.width / 2, -src.height / 2);
            t.setTransform(1, 0, 0, 1, 0, 0);
          });
          showPanel();
        };
      });
      panel.querySelectorAll<HTMLElement>("[data-flip]").forEach((b) => {
        b.onclick = () => {
          const src = document.createElement("canvas");
          src.width = canvas!.width;
          src.height = canvas!.height;
          bake();
          src.getContext("2d")!.drawImage(canvas!, 0, 0);
          replace(canvas!.width, canvas!.height, (t) => {
            if (b.dataset.flip === "h") t.setTransform(-1, 0, 0, 1, canvas!.width, 0);
            else t.setTransform(1, 0, 0, -1, 0, canvas!.height);
            t.drawImage(src, 0, 0);
            t.setTransform(1, 0, 0, 1, 0, 0);
          });
        };
      });
      const w = panel.querySelector<HTMLInputElement>("#w")!;
      const h = panel.querySelector<HTMLInputElement>("#h")!;
      const ratio = canvas!.width / canvas!.height;
      const keep = () => panel.querySelector<HTMLInputElement>("#ratio")!.checked;
      w.oninput = () => keep() && (h.value = String(Math.round(Number(w.value) / ratio)));
      h.oninput = () => keep() && (w.value = String(Math.round(Number(h.value) * ratio)));
      panel.querySelector<HTMLElement>("#resize")!.onclick = () => {
        const nw = Math.max(1, Math.min(12000, Number(w.value)));
        const nh = Math.max(1, Math.min(12000, Number(h.value)));
        const src = document.createElement("canvas");
        src.width = canvas!.width;
        src.height = canvas!.height;
        bake();
        src.getContext("2d")!.drawImage(canvas!, 0, 0);
        replace(nw, nh, (t) => {
          t.imageSmoothingQuality = "high";
          t.drawImage(src, 0, 0, nw, nh);
        });
        showPanel();
      };
    } else if (tab === "draw") {
      if (ann!.tool === "crop") ann!.tool = "arrow";
      panel.innerHTML = `<p class="sub">Flèches, formes, texte, numéros, floutage pour masquer une information…</p>${toolbarHtml(DRAW_TOOLS, ann!)}`;
      bindToolbar(panel, ann!);
    } else {
      panel.innerHTML = `<label class="field"><span>Format</span><select class="input" id="fmt">
          <option value="png">PNG (sans perte)</option><option value="jpeg">JPEG (léger)</option><option value="webp">WebP (moderne)</option></select></label>
        <label class="field"><span>Qualité : <b id="qv">90</b> %</span><input type="range" id="q" min="40" max="100" value="90" /></label>
        <button class="btn" id="save">💾 Enregistrer sous…</button>
        <button class="btn secondary mt" id="copy">📋 Copier l'image</button>`;
      const q = panel.querySelector<HTMLInputElement>("#q")!;
      q.oninput = () => (panel.querySelector("#qv")!.textContent = q.value);
      panel.querySelector<HTMLElement>("#save")!.onclick = async () => {
        bake();
        const fmt = panel.querySelector<HTMLSelectElement>("#fmt")!.value;
        const ext = fmt === "jpeg" ? "jpg" : fmt;
        const path = await saveDialog({ defaultPath: `${fileName}-retouche.${ext}`, filters: [{ name: "Image", extensions: [ext] }] });
        if (!path) return;
        const data = canvas!.toDataURL(`image/${fmt}`, Number(q.value) / 100);
        await ctx.invoke("image_save", { path, dataUrl: data }).then(() => ctx.toast("Image enregistrée"), (e) => ctx.toast(String(e), true));
      };
      panel.querySelector<HTMLElement>("#copy")!.onclick = async () => {
        bake();
        await ctx.invoke("screenshot_copy_data", { dataUrl: canvas!.toDataURL("image/png") }).then(
          () => ctx.toast("Image copiée"), (e) => ctx.toast(String(e), true));
      };
    }
  }

  welcome();
}

const module: EssentialsModule = {
  id: "photo-editor",
  name: "Retouche photo",
  description: "Réglages, filtres, recadrage, rotation, redimensionnement, dessin et texte ; export PNG, JPEG ou WebP.",
  icon: "🎨",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["photo"],
  category: "médias",
  permissions: ["media", "screenshot"],
  full,
  widgets: {
    small: (el, ctx) => {
      el.innerHTML = `<button class="web-shortcut" style="--brand:#e0457b"><span class="web-shortcut-icon">🎨</span><span>Retoucher une photo</span></button>`;
      el.querySelector("button")!.onclick = () => ctx.openModule("photo-editor");
    },
  },
};

export default module;
