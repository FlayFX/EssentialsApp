/**
 * Fenêtre de capture (ouverte par la touche choisie, Impr. écran par défaut) :
 * l'écran est figé, on trace une zone (ou on prend l'écran entier), on annote
 * directement dessus, puis copier / enregistrer / lien temporaire / éditer.
 */

import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { applyTheme, currentTheme } from "./core/themes";
import { type Annotator, bindToolbar, createAnnotator, type Tool, toolbarHtml } from "./shared/annotate";

applyTheme(currentTheme());

const shot = document.getElementById("shot") as HTMLImageElement;
const shade = document.getElementById("shade")!;
const sel = document.getElementById("sel")!;
const canvas = document.getElementById("draw") as HTMLCanvasElement;
const dimLabel = document.getElementById("dim-label")!;
const hint = document.getElementById("hint")!;
const bar = document.getElementById("bar")!;

const TOOLS: Tool[] = ["arrow", "rect", "ellipse", "line", "pen", "highlight", "text", "counter", "pixelate"];
const EXPIRY_KEY = "essentials.module.screenshot.expiry";

let ann: Annotator | null = null;
let selecting: { x: number; y: number } | null = null;
let rect = { x: 0, y: 0, w: 0, h: 0 };

const close = (showApp = false) => invoke("capture_overlay_close", { showApp });

function toast(msg: string, error = false) {
  const t = document.createElement("div");
  t.className = `toast cap-toast${error ? " error" : ""}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

/** Assombrit tout sauf la zone choisie (4 bandes autour). */
function shadeAround(r: typeof rect | null) {
  const [top, bottom, left, right] = Array.from(shade.children) as HTMLElement[];
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (!r) {
    Object.assign(top.style, { left: "0", top: "0", width: `${W}px`, height: `${H}px` });
    [bottom, left, right].forEach((b) => (b.style.width = b.style.height = "0"));
    return;
  }
  Object.assign(top.style, { left: "0", top: "0", width: `${W}px`, height: `${r.y}px` });
  Object.assign(bottom.style, { left: "0", top: `${r.y + r.h}px`, width: `${W}px`, height: `${H - r.y - r.h}px` });
  Object.assign(left.style, { left: "0", top: `${r.y}px`, width: `${r.x}px`, height: `${r.h}px` });
  Object.assign(right.style, { left: `${r.x + r.w}px`, top: `${r.y}px`, width: `${W - r.x - r.w}px`, height: `${r.h}px` });
}
shadeAround(null);

function placeSel() {
  Object.assign(sel.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
  shadeAround(rect);
  const ratio = shot.naturalWidth / window.innerWidth;
  dimLabel.textContent = `${Math.round(rect.w * ratio)} × ${Math.round(rect.h * ratio)}`;
}

/** Fige la zone choisie dans le canvas d'annotation (en pleine résolution). */
function lockSelection() {
  if (rect.w < 6 || rect.h < 6) return;
  const ratio = shot.naturalWidth / window.innerWidth;
  canvas.width = Math.round(rect.w * ratio);
  canvas.height = Math.round(rect.h * ratio);
  canvas.getContext("2d")!.drawImage(shot, rect.x * ratio, rect.y * ratio, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  canvas.hidden = false;
  hint.hidden = true;
  sel.classList.add("locked");
  ann = createAnnotator(canvas);
  ann.tool = (localStorage.getItem("essentials.cap.tool") as Tool) || "arrow";
  ann.color = localStorage.getItem("essentials.cap.color") || ann.color;
  showBar();
}

function showBar() {
  const expiry = localStorage.getItem(EXPIRY_KEY) ?? "24h";
  bar.innerHTML = `${toolbarHtml(TOOLS, ann!)}
    <div class="cap-actions">
      <button class="annot-btn" id="a-copy" title="Copier (Ctrl+C)">📋</button>
      <button class="annot-btn" id="a-save" title="Enregistrer (Ctrl+S)">💾</button>
      <select class="annot-select" id="a-exp" title="Durée du lien">${["1h", "12h", "24h", "72h"].map((e) => `<option ${e === expiry ? "selected" : ""}>${e}</option>`).join("")}</select>
      <button class="annot-btn" id="a-up" title="Lien temporaire">🔗</button>
      <button class="annot-btn" id="a-edit" title="Ouvrir dans l'éditeur">⤢</button>
      <button class="annot-btn" id="a-redo" title="Nouvelle zone">⬚</button>
      <button class="annot-btn danger" id="a-close" title="Fermer (Échap)">✕</button>
    </div>`;
  bindToolbar(bar, ann!, (t) => localStorage.setItem("essentials.cap.tool", t));
  bar.querySelectorAll<HTMLElement>("[data-color]").forEach((b) =>
    b.addEventListener("click", () => localStorage.setItem("essentials.cap.color", b.dataset.color!)));
  bar.hidden = false;
  // Sous la zone si possible, sinon au-dessus, sinon à l'intérieur.
  const bh = bar.offsetHeight + 8;
  let top = rect.y + rect.h + 8;
  if (top + bh > window.innerHeight) top = rect.y - bh;
  if (top < 0) top = rect.y + 8;
  const left = Math.max(8, Math.min(rect.x + rect.w - bar.offsetWidth, window.innerWidth - bar.offsetWidth - 8));
  Object.assign(bar.style, { top: `${top}px`, left: `${left}px` });

  bar.querySelector<HTMLElement>("#a-copy")!.onclick = copy;
  bar.querySelector<HTMLElement>("#a-save")!.onclick = save;
  bar.querySelector<HTMLElement>("#a-up")!.onclick = upload;
  bar.querySelector<HTMLElement>("#a-edit")!.onclick = edit;
  bar.querySelector<HTMLElement>("#a-redo")!.onclick = reset;
  bar.querySelector<HTMLElement>("#a-close")!.onclick = () => close();
  bar.querySelector<HTMLSelectElement>("#a-exp")!.onchange = (e) => localStorage.setItem(EXPIRY_KEY, (e.target as HTMLSelectElement).value);
}

async function copy() {
  try {
    await invoke("screenshot_copy_data", { dataUrl: ann!.toDataURL() });
    close();
  } catch (e) {
    toast(String(e), true);
  }
}

async function save() {
  try {
    await invoke("screenshot_save_data", { dataUrl: ann!.toDataURL() });
    close();
  } catch (e) {
    toast(String(e), true);
  }
}

async function upload() {
  const btn = bar.querySelector<HTMLButtonElement>("#a-up")!;
  btn.disabled = true;
  btn.textContent = "⏳";
  try {
    const data = ann!.toDataURL();
    const url = await invoke<string>("screenshot_upload", { dataUrl: data, expiry: localStorage.getItem(EXPIRY_KEY) ?? "24h" });
    await invoke("screenshot_save_data", { dataUrl: data }).catch(() => {});
    await navigator.clipboard.writeText(url).catch(() => {});
    bar.querySelector(".cap-actions")!.insertAdjacentHTML("beforeend",
      `<span class="cap-link">Lien copié : <input class="annot-select" value="${url}" readonly /></span>`);
    toast("Lien copié dans le presse-papiers");
  } catch (e) {
    toast(String(e), true);
  } finally {
    btn.disabled = false;
    btn.textContent = "🔗";
  }
}

async function edit() {
  try {
    const path = await invoke<string>("screenshot_save_data", { dataUrl: ann!.toDataURL() });
    await emit("screenshot-taken", { path });
    close(true);
  } catch (e) {
    toast(String(e), true);
  }
}

function reset() {
  ann?.destroy();
  ann = null;
  canvas.hidden = true;
  sel.hidden = true;
  sel.classList.remove("locked");
  bar.hidden = true;
  shadeAround(null);
  hint.hidden = false;
}

function full() {
  rect = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight };
  sel.hidden = false;
  placeSel();
  lockSelection();
}

// ---------- Sélection à la souris ----------

document.addEventListener("pointerdown", (e) => {
  if (ann || (e.target as HTMLElement).closest("#hint, #bar") || e.button !== 0) return;
  selecting = { x: e.clientX, y: e.clientY };
  rect = { x: e.clientX, y: e.clientY, w: 0, h: 0 };
  sel.hidden = false;
  canvas.hidden = true;
  hint.hidden = true;
  placeSel();
});
document.addEventListener("pointermove", (e) => {
  if (!selecting) return;
  rect = {
    x: Math.min(selecting.x, e.clientX), y: Math.min(selecting.y, e.clientY),
    w: Math.abs(e.clientX - selecting.x), h: Math.abs(e.clientY - selecting.y),
  };
  placeSel();
});
document.addEventListener("pointerup", () => {
  if (!selecting) return;
  selecting = null;
  if (rect.w < 6 || rect.h < 6) return reset();
  lockSelection();
});
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (ann) reset();
  else close();
});

document.addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).tagName === "INPUT") return;
  if (e.key === "Escape") close();
  else if (e.key === "Enter" && !ann) full();
  else if (ann && e.ctrlKey && e.key.toLowerCase() === "c") copy();
  else if (ann && e.ctrlKey && e.key.toLowerCase() === "s") (e.preventDefault(), save());
  else if (ann && e.ctrlKey && e.key.toLowerCase() === "z") ann.undo();
});

document.getElementById("fullscreen")!.onclick = full;
document.getElementById("cancel")!.onclick = () => close();

(async () => {
  const data = await invoke<string | null>("capture_pending_image");
  if (!data) return close();
  shot.src = data;
  await shot.decode();
  document.body.classList.add("ready");
})();
