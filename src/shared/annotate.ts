/**
 * Outils d'annotation sur un canvas (façon Greenshot / Lightshot) :
 * crayon, surligneur, ligne, flèche, rectangle, ellipse, texte, numéros,
 * floutage (pixelisation) et recadrage. Annulation illimitée (30 étapes).
 */

export type Tool = "pen" | "highlight" | "line" | "arrow" | "rect" | "ellipse" | "text" | "counter" | "pixelate" | "crop";

export const TOOL_INFO: Record<Tool, [string, string]> = {
  pen: ["✏️", "Crayon"],
  highlight: ["🖍️", "Surligneur"],
  line: ["╱", "Ligne"],
  arrow: ["➚", "Flèche"],
  rect: ["▭", "Rectangle"],
  ellipse: ["◯", "Ellipse"],
  text: ["T", "Texte"],
  counter: ["①", "Numéros"],
  pixelate: ["▦", "Flouter"],
  crop: ["✂️", "Recadrer"],
};

export const COLORS = ["#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#0a84ff", "#af52de", "#ffffff", "#000000"];

export interface Annotator {
  tool: Tool;
  color: string;
  size: number;
  edited: boolean;
  undo(): void;
  /** Recadrage en attente (outil « crop ») ; renvoie vrai si appliqué. */
  applyCrop(): boolean;
  toDataURL(): string;
  destroy(): void;
}

export function createAnnotator(
  canvas: HTMLCanvasElement,
  opts: { onCropChange?: (has: boolean) => void; cropBox?: HTMLElement } = {},
): Annotator {
  const c = canvas.getContext("2d")!;
  const history: ImageData[] = [];
  let counter = 1;
  let start: { x: number; y: number } | null = null;
  let base: ImageData | null = null;
  let crop: { x: number; y: number; w: number; h: number } | null = null;
  let textInput: HTMLInputElement | null = null;

  const a: Annotator = {
    tool: "arrow",
    color: COLORS[0],
    size: 4,
    edited: false,
    undo() {
      const prev = history.pop();
      if (!prev) return;
      if (prev.width !== canvas.width || prev.height !== canvas.height) {
        canvas.width = prev.width;
        canvas.height = prev.height;
      }
      c.putImageData(prev, 0, 0);
    },
    applyCrop() {
      if (!crop || crop.w < 5 || crop.h < 5) return false;
      snapshot();
      const d = c.getImageData(Math.round(crop.x), Math.round(crop.y), Math.round(crop.w), Math.round(crop.h));
      canvas.width = d.width;
      canvas.height = d.height;
      c.putImageData(d, 0, 0);
      crop = null;
      if (opts.cropBox) opts.cropBox.hidden = true;
      opts.onCropChange?.(false);
      a.edited = true;
      return true;
    },
    toDataURL: () => canvas.toDataURL("image/png"),
    destroy() {
      canvas.onpointerdown = canvas.onpointermove = canvas.onpointerup = null;
      textInput?.remove();
    },
  };

  /** Rapport pixels du canvas / pixels affichés (les tailles suivent l'écran). */
  const k = () => canvas.width / canvas.getBoundingClientRect().width;
  const pos = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height };
  };
  function snapshot() {
    history.push(c.getImageData(0, 0, canvas.width, canvas.height));
    if (history.length > 30) history.shift();
  }

  function arrowHead(x1: number, y1: number, x2: number, y2: number, w: number) {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.max(12, w * 4);
    c.beginPath();
    c.moveTo(x2, y2);
    c.lineTo(x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45));
    c.lineTo(x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45));
    c.closePath();
    c.fill();
  }

  function pixelate(x: number, y: number, w: number, h: number) {
    const rx = Math.max(0, Math.round(Math.min(x, x + w)));
    const ry = Math.max(0, Math.round(Math.min(y, y + h)));
    const rw = Math.min(canvas.width - rx, Math.round(Math.abs(w)));
    const rh = Math.min(canvas.height - ry, Math.round(Math.abs(h)));
    if (rw < 2 || rh < 2) return;
    const block = Math.max(6, Math.round(10 * k()));
    const d = c.getImageData(rx, ry, rw, rh);
    for (let by = 0; by < rh; by += block) {
      for (let bx = 0; bx < rw; bx += block) {
        const i = (by * rw + bx) * 4;
        c.fillStyle = `rgb(${d.data[i]},${d.data[i + 1]},${d.data[i + 2]})`;
        c.fillRect(rx + bx, ry + by, Math.min(block, rw - bx), Math.min(block, rh - by));
      }
    }
  }

  function placeText(p: { x: number; y: number }, e: PointerEvent) {
    textInput?.remove();
    const input = document.createElement("input");
    input.className = "annot-text";
    const fontPx = Math.round(a.size * 5 + 8);
    Object.assign(input.style, {
      left: `${e.clientX}px`, top: `${e.clientY - fontPx / 2}px`, color: a.color, fontSize: `${fontPx}px`,
    });
    document.body.appendChild(input);
    textInput = input;
    setTimeout(() => input.focus(), 0);
    const commit = () => {
      if (!input.isConnected) return;
      const text = input.value;
      input.remove();
      textInput = null;
      if (!text.trim()) return;
      snapshot();
      c.font = `bold ${Math.round(fontPx * k())}px "Segoe UI", sans-serif`;
      c.textBaseline = "middle";
      c.lineWidth = Math.max(2, fontPx * k() * 0.12);
      c.strokeStyle = a.color === "#000000" ? "#ffffff" : "#000000";
      c.strokeText(text, p.x, p.y);
      c.fillStyle = a.color;
      c.fillText(text, p.x, p.y);
      a.edited = true;
    };
    input.onkeydown = (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") commit();
      if (ev.key === "Escape") (input.remove(), (textInput = null));
    };
    input.onblur = commit;
  }

  function drawCounter(p: { x: number; y: number }) {
    snapshot();
    const r = (a.size * 2.5 + 10) * k();
    c.beginPath();
    c.arc(p.x, p.y, r, 0, Math.PI * 2);
    c.fillStyle = a.color;
    c.fill();
    c.lineWidth = 2 * k();
    c.strokeStyle = "#fff";
    c.stroke();
    c.fillStyle = a.color === "#ffffff" || a.color === "#ffcc00" ? "#000" : "#fff";
    c.font = `bold ${Math.round(r * 1.1)}px "Segoe UI", sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(String(counter++), p.x, p.y + 1);
    c.textAlign = "start";
    a.edited = true;
  }

  canvas.onpointerdown = (e) => {
    const p = pos(e);
    if (a.tool === "text") return placeText(p, e);
    if (a.tool === "counter") return drawCounter(p);
    canvas.setPointerCapture(e.pointerId);
    start = p;
    if (a.tool === "crop") return;
    snapshot();
    base = c.getImageData(0, 0, canvas.width, canvas.height);
    const w = a.size * k();
    c.strokeStyle = c.fillStyle = a.color;
    c.lineWidth = a.tool === "highlight" ? w * 4 : w;
    c.lineCap = c.lineJoin = "round";
    c.globalAlpha = a.tool === "highlight" ? 0.35 : 1;
    if (a.tool === "pen" || a.tool === "highlight") {
      c.beginPath();
      c.moveTo(p.x, p.y);
    }
  };

  canvas.onpointermove = (e) => {
    if (!start) return;
    const p = pos(e);
    if (a.tool === "crop") {
      const r = canvas.getBoundingClientRect();
      const s = r.width / canvas.width;
      crop = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
      if (opts.cropBox) {
        Object.assign(opts.cropBox.style, { left: `${crop.x * s}px`, top: `${crop.y * s}px`, width: `${crop.w * s}px`, height: `${crop.h * s}px` });
        opts.cropBox.hidden = false;
      }
      opts.onCropChange?.(true);
      return;
    }
    if (a.tool === "pen" || a.tool === "highlight") {
      c.lineTo(p.x, p.y);
      c.stroke();
    } else if (base) {
      c.putImageData(base, 0, 0);
      const { x, y } = start;
      if (a.tool === "rect") c.strokeRect(x, y, p.x - x, p.y - y);
      if (a.tool === "ellipse") {
        c.beginPath();
        c.ellipse((x + p.x) / 2, (y + p.y) / 2, Math.abs(p.x - x) / 2, Math.abs(p.y - y) / 2, 0, 0, Math.PI * 2);
        c.stroke();
      }
      if (a.tool === "line" || a.tool === "arrow") {
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(p.x, p.y);
        c.stroke();
        if (a.tool === "arrow") arrowHead(x, y, p.x, p.y, c.lineWidth);
      }
      if (a.tool === "pixelate") pixelate(x, y, p.x - x, p.y - y);
    }
    a.edited = true;
  };

  canvas.onpointerup = () => {
    start = null;
    base = null;
    c.globalAlpha = 1;
  };

  return a;
}

/** Barre d'outils HTML standard ; `tools` limite les outils proposés. */
export function toolbarHtml(tools: Tool[], a: Pick<Annotator, "tool" | "color" | "size">): string {
  return `<div class="annot-tools">
    ${tools.map((t) => `<button class="annot-btn ${t === a.tool ? "active" : ""}" data-tool="${t}" title="${TOOL_INFO[t][1]}">${TOOL_INFO[t][0]}</button>`).join("")}
    <span class="annot-sep"></span>
    ${COLORS.map((col) => `<button class="annot-color ${col === a.color ? "active" : ""}" data-color="${col}" style="background:${col}" title="${col}"></button>`).join("")}
    <input type="range" class="annot-size" min="1" max="16" value="${a.size}" title="Épaisseur" />
    <button class="annot-btn" data-undo title="Annuler (Ctrl+Z)">↶</button>
  </div>`;
}

/** Branche une barre produite par `toolbarHtml` sur un annotateur. */
export function bindToolbar(root: HTMLElement, a: Annotator, onTool?: (t: Tool) => void) {
  root.querySelectorAll<HTMLElement>("[data-tool]").forEach((b) => {
    b.onclick = () => {
      a.tool = b.dataset.tool as Tool;
      root.querySelectorAll("[data-tool]").forEach((x) => x.classList.toggle("active", x === b));
      onTool?.(a.tool);
    };
  });
  root.querySelectorAll<HTMLElement>("[data-color]").forEach((b) => {
    b.onclick = () => {
      a.color = b.dataset.color!;
      root.querySelectorAll("[data-color]").forEach((x) => x.classList.toggle("active", x === b));
    };
  });
  root.querySelector<HTMLInputElement>(".annot-size")!.oninput = (e) => (a.size = Number((e.target as HTMLInputElement).value));
  root.querySelector<HTMLElement>("[data-undo]")!.onclick = () => a.undo();
}
