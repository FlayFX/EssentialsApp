import { convertFileSrc } from "@tauri-apps/api/core";
import { isModuleInstalled } from "../../core/registry";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";

interface Shot { path: string; width: number; height: number }
interface FileEntry { name: string; path: string; modified: number }
interface WindowInfo { id: number; title: string; app: string }
type Tool = "pen" | "rect" | "arrow" | "highlight" | "text" | "crop";

const TOOLS: [Tool, string, string][] = [
  ["pen", "✏️", "Crayon"], ["highlight", "🖍️", "Surligneur"], ["rect", "▭", "Rectangle"],
  ["arrow", "➚", "Flèche"], ["text", "T", "Texte"], ["crop", "✂️", "Recadrer"],
];

async function capture(ctx: ModuleContext, windowId?: number, delayMs = 0): Promise<string | null> {
  try {
    const shot = await ctx.invoke<Shot>("screenshot_capture", { windowId, delayMs });
    ctx.storage.set("last", shot.path);
    return shot.path;
  } catch (e) {
    ctx.toast(`Capture impossible : ${e}`, true);
    return null;
  }
}

async function share(ctx: ModuleContext, path: string, toDiscord = false) {
  try {
    await ctx.invoke("screenshot_copy", { path });
    if (toDiscord && isModuleInstalled("discord")) {
      ctx.toast("Image copiée : colle-la (Ctrl+V) dans la conversation Discord");
      ctx.openModule("discord");
    } else {
      ctx.toast("Image copiée : colle-la (Ctrl+V) où tu veux la partager");
    }
  } catch (e) {
    ctx.toast(String(e), true);
  }
}

/** Éditeur sur canvas : annotations, recadrage, annulation. */
async function editor(box: HTMLElement, ctx: ModuleContext, path: string, onSaved: (p: string) => void) {
  const dataUrl = await ctx.invoke<string>("screenshot_read", { path });
  const img = new Image();
  img.src = dataUrl;
  await img.decode();

  let tool: Tool = "arrow";
  let color = ctx.storage.get("color", "#ff3b30");
  let size = ctx.storage.get("size", 4);
  let edited = false;
  const history: ImageData[] = [];

  box.innerHTML = `
    <div class="shot-toolbar">
      ${TOOLS.map(([t, i, l]) => `<button class="chip ${t === tool ? "active" : ""}" data-tool="${t}" title="${l}">${i} ${l}</button>`).join("")}
      <input type="color" id="color" value="${color}" title="Couleur" />
      <label class="sub">Taille <input type="range" id="size" min="2" max="20" value="${size}" /></label>
      <button class="chip" id="undo" title="Annuler">↶ Annuler</button>
      <span class="grow"></span>
      <button class="btn secondary small" id="save">💾 Enregistrer</button>
      <button class="btn small" id="copy">📋 Copier</button>
      ${isModuleInstalled("discord") ? `<button class="btn small" id="discord">💬 Envoyer sur Discord</button>` : ""}
    </div>
    <div class="shot-stage"><canvas></canvas><div class="crop-box" hidden></div></div>
    <div class="sub" id="crop-hint" hidden>Trace la zone à garder, puis <button class="chip" id="crop-apply">Appliquer le recadrage</button></div>`;

  const canvas = box.querySelector("canvas")!;
  const c = canvas.getContext("2d")!;
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  c.drawImage(img, 0, 0);
  const cropBox = box.querySelector<HTMLElement>(".crop-box")!;
  const cropHint = box.querySelector<HTMLElement>("#crop-hint")!;
  let crop: { x: number; y: number; w: number; h: number } | null = null;

  const pos = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height };
  };
  const scale = () => canvas.width / canvas.getBoundingClientRect().width;
  const snapshot = () => {
    history.push(c.getImageData(0, 0, canvas.width, canvas.height));
    if (history.length > 30) history.shift();
  };

  function arrow(x1: number, y1: number, x2: number, y2: number) {
    const w = size * scale();
    const a = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.max(12, w * 4);
    c.lineWidth = w;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
    c.beginPath();
    c.moveTo(x2, y2);
    c.lineTo(x2 - head * Math.cos(a - 0.45), y2 - head * Math.sin(a - 0.45));
    c.lineTo(x2 - head * Math.cos(a + 0.45), y2 - head * Math.sin(a + 0.45));
    c.closePath();
    c.fill();
  }

  let start: { x: number; y: number } | null = null;
  let base: ImageData | null = null;

  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    start = pos(e);
    if (tool === "text") {
      const text = prompt("Texte à ajouter :");
      if (text) {
        snapshot();
        c.fillStyle = color;
        c.font = `bold ${Math.round(size * 5 * scale())}px "Segoe UI", sans-serif`;
        c.fillText(text, start.x, start.y);
        edited = true;
      }
      start = null;
      return;
    }
    if (tool === "crop") return;
    snapshot();
    base = c.getImageData(0, 0, canvas.width, canvas.height);
    c.strokeStyle = c.fillStyle = color;
    c.lineWidth = size * scale() * (tool === "highlight" ? 4 : 1);
    c.lineCap = c.lineJoin = "round";
    c.globalAlpha = tool === "highlight" ? 0.35 : 1;
    if (tool === "pen" || tool === "highlight") {
      c.beginPath();
      c.moveTo(start.x, start.y);
    }
  };

  canvas.onpointermove = (e) => {
    if (!start) return;
    const p = pos(e);
    if (tool === "crop") {
      const r = canvas.getBoundingClientRect();
      const k = r.width / canvas.width;
      crop = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
      Object.assign(cropBox.style, { left: `${crop.x * k}px`, top: `${crop.y * k}px`, width: `${crop.w * k}px`, height: `${crop.h * k}px` });
      cropBox.hidden = false;
      cropHint.hidden = false;
      return;
    }
    if (tool === "pen" || tool === "highlight") {
      c.lineTo(p.x, p.y);
      c.stroke();
    } else if (base) {
      c.putImageData(base, 0, 0);
      if (tool === "rect") c.strokeRect(start.x, start.y, p.x - start.x, p.y - start.y);
      if (tool === "arrow") arrow(start.x, start.y, p.x, p.y);
    }
    edited = true;
  };

  canvas.onpointerup = () => {
    start = null;
    base = null;
    c.globalAlpha = 1;
  };

  box.querySelector<HTMLElement>("#crop-apply")!.onclick = () => {
    if (!crop || crop.w < 5 || crop.h < 5) return;
    snapshot();
    const data = c.getImageData(Math.round(crop.x), Math.round(crop.y), Math.round(crop.w), Math.round(crop.h));
    canvas.width = data.width;
    canvas.height = data.height;
    c.putImageData(data, 0, 0);
    crop = null;
    cropBox.hidden = cropHint.hidden = true;
    edited = true;
  };

  box.querySelectorAll<HTMLElement>("[data-tool]").forEach((b) => {
    b.onclick = () => {
      tool = b.dataset.tool as Tool;
      box.querySelectorAll("[data-tool]").forEach((x) => x.classList.toggle("active", x === b));
      cropBox.hidden = cropHint.hidden = true;
    };
  });
  box.querySelector<HTMLInputElement>("#color")!.oninput = (e) => ctx.storage.set("color", (color = (e.target as HTMLInputElement).value));
  box.querySelector<HTMLInputElement>("#size")!.oninput = (e) => ctx.storage.set("size", (size = Number((e.target as HTMLInputElement).value)));
  box.querySelector<HTMLElement>("#undo")!.onclick = () => {
    const prev = history.pop();
    if (!prev) return;
    canvas.width = prev.width;
    canvas.height = prev.height;
    c.putImageData(prev, 0, 0);
  };

  /** Enregistre si besoin et renvoie le fichier à utiliser. */
  const current = async (): Promise<string> => {
    if (!edited) return path;
    const saved = await ctx.invoke<string>("screenshot_save_edit", { dataUrl: canvas.toDataURL("image/png") });
    path = saved;
    edited = false;
    onSaved(saved);
    return saved;
  };
  box.querySelector<HTMLElement>("#save")!.onclick = async () => {
    await current();
    ctx.toast("Capture enregistrée");
  };
  box.querySelector<HTMLElement>("#copy")!.onclick = async () => share(ctx, await current());
  box.querySelector<HTMLElement>("#discord")?.addEventListener("click", async () => share(ctx, await current(), true));
}

function full(el: HTMLElement, ctx: ModuleContext) {
  let dir = "";
  const draw = async () => {
    dir = dir || (await ctx.invoke<string>("screenshot_dir"));
    const windows = await ctx.invoke<WindowInfo[]>("screenshot_windows").catch(() => []);
    const last = ctx.storage.get<string | null>("last", null);
    el.innerHTML =
      pageHeader("Captures d'écran", "Raccourci partout : Ctrl+Maj+S",
        `<button class="btn" id="screen">📸 Écran entier</button>
         <select class="input" id="win"><option value="">🪟 Capturer une fenêtre…</option>${windows
           .map((w) => `<option value="${w.id}">${esc(w.title.slice(0, 60))}${w.app ? ` (${esc(w.app)})` : ""}</option>`).join("")}</select>
         <select class="input" id="delay"><option value="0">Sans délai</option><option value="3000">Dans 3 s</option><option value="5000">Dans 5 s</option><option value="10000">Dans 10 s</option></select>
         <button class="btn secondary" id="folder">📁 Dossier</button>`) +
      `<section class="panel" id="editor">${last ? `<div class="loading">Chargement…</div>` : `<p class="muted">Fais ta première capture avec « Écran entier » ou Ctrl+Maj+S.</p>`}</section>
      <h2>Captures récentes</h2><div id="gallery" class="gallery"></div>`;

    const delay = () => Number((el.querySelector("#delay") as HTMLSelectElement).value);
    el.querySelector<HTMLElement>("#screen")!.onclick = async () => {
      if (await capture(ctx, undefined, delay())) draw();
    };
    el.querySelector<HTMLSelectElement>("#win")!.onchange = async (e) => {
      const id = Number((e.target as HTMLSelectElement).value);
      if (id && (await capture(ctx, id, delay()))) draw();
    };
    el.querySelector<HTMLElement>("#folder")!.onclick = () => ctx.invoke("launch_path", { path: dir });

    if (last) {
      editor(el.querySelector<HTMLElement>("#editor")!, ctx, last, (p) => (ctx.storage.set("last", p), gallery())).catch(() => {
        el.querySelector("#editor")!.innerHTML = `<p class="muted">La dernière capture est introuvable.</p>`;
      });
    }
    gallery();
  };

  async function gallery() {
    const list = await ctx.invoke<FileEntry[]>("list_images", { dir, limit: 60 }).catch(() => []);
    const g = el.querySelector<HTMLElement>("#gallery");
    if (!g) return;
    g.innerHTML = list.length
      ? list.map((f) => `<div class="shot-thumb"><button class="thumb" data-open="${esc(f.path)}" title="${esc(f.name)}"><img loading="lazy" src="${convertFileSrc(f.path)}" alt="" /></button>
          <div class="shot-thumb-actions"><button class="icon-btn" data-copy="${esc(f.path)}" title="Copier">📋</button>
          <button class="icon-btn" data-del="${esc(f.path)}" title="Supprimer">🗑</button></div></div>`).join("")
      : `<p class="muted">Aucune capture pour l'instant.</p>`;
    g.querySelectorAll<HTMLElement>("[data-open]").forEach((b) => (b.onclick = () => (ctx.storage.set("last", b.dataset.open), draw())));
    g.querySelectorAll<HTMLElement>("[data-copy]").forEach((b) => (b.onclick = () => share(ctx, b.dataset.copy!)));
    g.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => {
      b.onclick = async () => {
        await ctx.invoke("screenshot_delete", { path: b.dataset.del }).catch((e) => ctx.toast(String(e), true));
        if (ctx.storage.get("last", "") === b.dataset.del) ctx.storage.set("last", null);
        gallery();
      };
    });
  }

  draw();
}

const module: EssentialsModule = {
  id: "screenshot",
  name: "Captures d'écran",
  description: "Capture l'écran ou une fenêtre (Ctrl+Maj+S), annote, recadre, copie et partage en un clic.",
  icon: "📸",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["captures"],
  category: "productivité",
  permissions: ["screenshot", "fs.images", "apps.launch"],
  full,
  widgets: {
    small: (el, ctx) => {
      el.innerHTML = `<button class="web-shortcut" style="--brand:var(--accent)"><span class="web-shortcut-icon">📸</span><span>Capturer</span></button>
        <div class="sub center">Ctrl+Maj+S</div>`;
      el.querySelector("button")!.onclick = async () => {
        if (await capture(ctx)) ctx.openModule("screenshot");
      };
    },
    medium: (el, ctx) => {
      const last = ctx.storage.get<string | null>("last", null);
      el.innerHTML = `<div class="shot-widget">${last ? `<img src="${convertFileSrc(last)}" alt="" />` : `<div class="muted">Aucune capture</div>`}
        <div class="row"><button class="btn small" id="cap">📸 Capturer</button>${last ? `<button class="chip" id="cp">📋 Copier</button><button class="chip" id="ed">✏️ Modifier</button>` : ""}</div></div>`;
      el.querySelector<HTMLElement>("#cap")!.onclick = async () => {
        if (await capture(ctx)) ctx.openModule("screenshot");
      };
      el.querySelector<HTMLElement>("#cp")?.addEventListener("click", () => share(ctx, last!));
      el.querySelector<HTMLElement>("#ed")?.addEventListener("click", () => ctx.openModule("screenshot"));
    },
  },
};

export default module;
