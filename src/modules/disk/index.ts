import { open } from "@tauri-apps/plugin-dialog";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, fmtBytes, meter, pageHeader } from "../../core/ui";

interface DiskNode { name: string; path: string; size: number; files: number; is_dir: boolean; grouped: boolean; children: DiskNode[] }
interface Disk { name: string; mount: string; total: number; available: number }
interface Rect { x: number; y: number; w: number; h: number }

// ---------- Treemap « squarified » ----------

function worst(row: number[], side: number): number {
  const sum = row.reduce((a, b) => a + b, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
}

function squarify(values: number[], rect: Rect): Rect[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return values.map(() => ({ x: rect.x, y: rect.y, w: 0, h: 0 }));
  const scale = (rect.w * rect.h) / total;
  const areas = values.map((v) => v * scale);
  const out: Rect[] = [];
  let r = { ...rect };
  let i = 0;
  while (i < areas.length) {
    const side = Math.min(r.w, r.h);
    const row = [areas[i]];
    let j = i + 1;
    while (j < areas.length && worst([...row, areas[j]], side) <= worst(row, side)) row.push(areas[j++]);
    const sum = row.reduce((a, b) => a + b, 0);
    if (r.w >= r.h) {
      const w = sum / r.h;
      let y = r.y;
      for (const a of row) {
        out.push({ x: r.x, y, w, h: a / w });
        y += a / w;
      }
      r = { x: r.x + w, y: r.y, w: r.w - w, h: r.h };
    } else {
      const h = sum / r.w;
      let x = r.x;
      for (const a of row) {
        out.push({ x, y: r.y, w: a / h, h });
        x += a / h;
      }
      r = { x: r.x, y: r.y + h, w: r.w, h: r.h - h };
    }
    i = j;
  }
  return out;
}

const PALETTE = ["#4f8cff", "#8b5cf6", "#ec4899", "#f59e0b", "#10b981", "#06b6d4", "#ef4444", "#84cc16", "#f97316", "#14b8a6"];

function extColor(name: string): string {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  let h = 0;
  for (const c of ext) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/** Dessine récursivement les nœuds dans `box` (coordonnées en %). */
function drawTreemap(node: DiskNode, box: HTMLElement, onOpen: (n: DiskNode) => void) {
  const W = box.clientWidth;
  const H = box.clientHeight;
  const html: string[] = [];
  const nodes: DiskNode[] = [];

  function place(n: DiskNode, rect: Rect, depth: number) {
    const kids = n.children.filter((c) => c.size > 0);
    if (!kids.length || depth > 3 || rect.w < 8 || rect.h < 8) return;
    const pad = depth === 0 ? 0 : 2;
    const head = depth === 0 ? 0 : 14;
    const inner = { x: rect.x + pad, y: rect.y + pad + head, w: rect.w - 2 * pad, h: rect.h - 2 * pad - head };
    if (inner.w < 4 || inner.h < 4) return;
    squarify(kids.map((k) => k.size), inner).forEach((r, i) => {
      const k = kids[i];
      const idx = nodes.push(k) - 1;
      const color = k.is_dir ? "var(--surface)" : k.grouped ? "var(--border)" : extColor(k.name);
      const label = r.w > 50 && r.h > 16 ? `<span>${esc(k.name)}</span>` : "";
      html.push(`<div class="tm-cell ${k.is_dir ? "dir" : "file"}" data-n="${idx}" title="${esc(k.name)} — ${fmtBytes(k.size)}"
        style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;background:${color}">${label}</div>`);
      if (k.is_dir) place(k, r, depth + 1);
    });
  }

  place(node, { x: 0, y: 0, w: W, h: H }, 0);
  box.innerHTML = html.join("");
  box.querySelectorAll<HTMLElement>(".tm-cell.dir").forEach((c) => {
    c.ondblclick = (e) => {
      e.stopPropagation();
      onOpen(nodes[Number(c.dataset.n)]);
    };
  });
}

// ---------- Vues ----------

function diskBars(disks: Disk[]): string {
  return disks
    .map((d) => {
      const used = d.total - d.available;
      return `<div class="disk"><div class="row"><strong>${esc(d.mount)}</strong><span>${fmtBytes(used)} / ${fmtBytes(d.total)}</span></div>${meter((used / d.total) * 100)}</div>`;
    })
    .join("");
}

function ring(pct: number, label: string): string {
  const deg = Math.round(pct * 3.6);
  return `<div class="ring" style="background:conic-gradient(var(--accent) ${deg}deg, var(--border) 0)"><div><b>${pct.toFixed(0)}%</b><span>${esc(label)}</span></div></div>`;
}

async function page(el: HTMLElement, ctx: ModuleContext) {
  const disks = await ctx.invoke<Disk[]>("list_disks");
  const history: string[] = [];

  el.innerHTML =
    pageHeader(
      "Disque",
      "Vois ce qui prend de la place. Double-clic sur un dossier pour y entrer.",
      `<select class="input" id="drive">${disks.map((d) => `<option value="${esc(d.mount)}">${esc(d.mount)} (${fmtBytes(d.total)})</option>`).join("")}</select>
       <button class="btn secondary" id="folder">Choisir un dossier</button>
       <button class="btn" id="scan">Analyser</button>`,
    ) +
    `<div class="disk-layout">
      <section class="panel disk-side">
        <div class="crumbs"><button class="chip" id="up" disabled>↑ Remonter</button><span id="path" class="sub"></span></div>
        <div id="list" class="disk-list"><p class="muted">Choisis un disque ou un dossier puis « Analyser ».</p></div>
      </section>
      <section class="panel treemap-panel"><div id="treemap" class="treemap"></div></section>
    </div>`;

  const $ = (id: string) => el.querySelector<HTMLElement>(`#${id}`)!;
  let current: DiskNode | null = null;

  const show = (n: DiskNode) => {
    current = n;
    $("path").textContent = `${n.path} — ${fmtBytes(n.size)} · ${n.files.toLocaleString("fr-FR")} fichiers`;
    ($("up") as HTMLButtonElement).disabled = history.length === 0;
    $("list").innerHTML = n.children
      .slice(0, 40)
      .map(
        (c, i) => `<div class="disk-row ${c.is_dir ? "dir" : ""}" data-i="${i}">
          <span class="grow">${c.is_dir ? "📁" : c.grouped ? "…" : "📄"} ${esc(c.name)}</span>
          <b>${fmtBytes(c.size)}</b>
          <div class="disk-row-bar" style="width:${n.size ? (c.size / n.size) * 100 : 0}%"></div>
        </div>`,
      )
      .join("");
    $("list").querySelectorAll<HTMLElement>(".disk-row.dir").forEach((r) => {
      r.ondblclick = () => openDir(n.children[Number(r.dataset.i)]);
    });
    drawTreemap(n, $("treemap"), openDir);
  };

  const scan = async (path: string) => {
    $("list").innerHTML = `<div class="loading">Analyse de ${esc(path)}… (peut prendre un moment sur un gros disque)</div>`;
    $("treemap").innerHTML = "";
    try {
      return await ctx.invoke<DiskNode>("disk_scan", { path, depth: 4 });
    } catch (e) {
      $("list").innerHTML = `<p class="error">${esc(String(e))}</p>`;
      return null;
    }
  };

  const openDir = async (n: DiskNode) => {
    if (!current) return;
    history.push(current.path);
    // Les niveaux profonds ne sont pas tous chargés : on réanalyse ce dossier.
    const fresh = n.children.length ? n : await scan(n.path);
    if (fresh) show(fresh);
  };

  $("scan").onclick = async () => {
    history.length = 0;
    const n = await scan(($("drive") as HTMLSelectElement).value);
    if (n) show(n);
  };
  $("folder").onclick = async () => {
    const path = await open({ directory: true });
    if (typeof path !== "string") return;
    history.length = 0;
    const n = await scan(path);
    if (n) show(n);
  };
  $("up").onclick = async () => {
    const prev = history.pop();
    if (!prev) return;
    const n = await scan(prev);
    if (n) show(n);
  };

  const ro = new ResizeObserver(() => current && drawTreemap(current, $("treemap"), openDir));
  ro.observe($("treemap"));
  return () => ro.disconnect();
}

const module: EssentialsModule = {
  id: "disk",
  name: "Carte du disque",
  description: "Carte visuelle de l'occupation de tes disques, pour trouver ce qui prend de la place.",
  icon: "💽",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["systeme", "fichiers"],
  category: "fichiers",
  permissions: ["system.info", "fs.scan"],
  full: page,
  widgets: {
    small: async (el, ctx) => {
      const disks = await ctx.invoke<Disk[]>("list_disks");
      const d = disks[0];
      el.innerHTML = d ? ring(((d.total - d.available) / d.total) * 100, d.mount) : `<p class="muted">Aucun disque</p>`;
    },
    medium: async (el, ctx) => {
      el.innerHTML = diskBars(await ctx.invoke<Disk[]>("list_disks"));
    },
  },
};

export default module;
