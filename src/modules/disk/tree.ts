/**
 * Arborescence façon WinDirStat : lignes dépliables, colonnes triables,
 * enfants chargés à la demande (`disk_children`) et rendu virtuel (seules
 * les lignes visibles sont dans la page, même avec des milliers d'éléments).
 */

import { esc, fmtBytes } from "../../core/ui";
import { css, type RGB } from "./exts";

export interface NodeOut {
  id: number;
  name: string;
  size: number;
  files: number;
  dirs: number;
  is_dir: boolean;
  mtime: number;
  ext: number;
  parent: number | null;
  has_children: boolean;
  denied: boolean;
}

interface Page {
  total: number;
  items: NodeOut[];
}

export type SortKey = "name" | "size" | "files" | "dirs" | "mtime";

type Row =
  | { type: "node"; n: NodeOut; depth: number; parentSize: number }
  | { type: "more"; parent: number; depth: number; remaining: number };

const ROW_H = 26;
const PAGE = 400;

const COLS: { key: SortKey; label: string; cls: string }[] = [
  { key: "name", label: "Nom", cls: "c-name" },
  { key: "size", label: "Part du dossier", cls: "c-part" },
  { key: "size", label: "Taille", cls: "c-size" },
  { key: "files", label: "Fichiers", cls: "c-num" },
  { key: "dirs", label: "Dossiers", cls: "c-num" },
  { key: "mtime", label: "Modifié", cls: "c-date" },
];

const nf = new Intl.NumberFormat("fr-FR");
const df = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });

export function fmtPct(p: number): string {
  if (!isFinite(p) || p <= 0) return "0 %";
  if (p < 0.1) return "< 0,1 %";
  return `${p.toLocaleString("fr-FR", { maximumFractionDigits: p < 10 ? 1 : 0 })} %`;
}

export class DiskTree {
  private cache = new Map<number, Page>();
  private expanded = new Set<number>();
  private rows: Row[] = [];
  private root: NodeOut | null = null;
  sort: SortKey = "size";
  desc = true;
  selected: number | null = null;
  colors = new Map<number, RGB>();

  private head: HTMLElement;
  private body: HTMLElement;
  private spacer: HTMLElement;
  private win: HTMLElement;

  constructor(
    el: HTMLElement,
    private fetchChildren: (id: number, sort: SortKey, desc: boolean, offset: number, limit: number) => Promise<Page>,
    private onSelect: (n: NodeOut) => void,
    private onActivate: (n: NodeOut) => void,
  ) {
    el.classList.add("dm-tree");
    el.innerHTML = `<div class="dm-tree-head" role="row"></div>
      <div class="dm-tree-body" tabindex="0" role="tree"><div class="dm-tree-spacer"><div class="dm-tree-win"></div></div></div>`;
    this.head = el.querySelector(".dm-tree-head")!;
    this.body = el.querySelector(".dm-tree-body")!;
    this.spacer = el.querySelector(".dm-tree-spacer")!;
    this.win = el.querySelector(".dm-tree-win")!;
    this.renderHead();
    this.body.addEventListener("scroll", () => this.paint());
    new ResizeObserver(() => this.paint()).observe(this.body);
    this.win.addEventListener("click", (e) => this.click(e));
    this.win.addEventListener("dblclick", (e) => {
      const n = this.rowNode(e);
      if (n) this.onActivate(n);
    });
    this.body.addEventListener("keydown", (e) => this.key(e));
  }

  private renderHead() {
    this.head.innerHTML = COLS.map((c) => {
      const active = this.sort === c.key && (c.label !== "Part du dossier" || this.sort !== "size");
      const arrow = active ? (this.desc ? " ▼" : " ▲") : "";
      return `<button class="${c.cls}" data-sort="${c.key}" title="Trier par ${c.label.toLowerCase()}">${c.label}${arrow}</button>`;
    }).join("");
    this.head.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      b.onclick = () => {
        const key = b.dataset.sort as SortKey;
        if (this.sort === key) this.desc = !this.desc;
        else {
          this.sort = key;
          this.desc = key !== "name";
        }
        this.renderHead();
        void this.reloadAll();
      };
    });
  }

  async setRoot(root: NodeOut) {
    this.root = root;
    this.cache.clear();
    this.expanded = new Set([root.id]);
    this.selected = null;
    await this.load(root.id);
    this.rebuild();
  }

  /** Après une suppression : tout est rechargé, les dossiers ouverts restent ouverts. */
  async reloadAll(root?: NodeOut) {
    if (root) this.root = root;
    const open = [...this.expanded];
    this.cache.clear();
    await Promise.all(open.map((id) => this.load(id).catch(() => this.expanded.delete(id))));
    this.rebuild();
  }

  private async load(id: number, more = false) {
    const prev = this.cache.get(id);
    const offset = more && prev ? prev.items.length : 0;
    const page = await this.fetchChildren(id, this.sort, this.desc, offset, PAGE);
    if (more && prev) this.cache.set(id, { total: page.total, items: [...prev.items, ...page.items] });
    else this.cache.set(id, page);
  }

  private rebuild() {
    const rows: Row[] = [];
    const walk = (n: NodeOut, depth: number, parentSize: number) => {
      rows.push({ type: "node", n, depth, parentSize });
      if (!this.expanded.has(n.id)) return;
      const page = this.cache.get(n.id);
      if (!page) return;
      for (const c of page.items) walk(c, depth + 1, n.size);
      if (page.items.length < page.total) rows.push({ type: "more", parent: n.id, depth: depth + 1, remaining: page.total - page.items.length });
    };
    if (this.root) walk(this.root, 0, this.root.size);
    this.rows = rows;
    this.spacer.style.height = `${rows.length * ROW_H}px`;
    this.paint();
  }

  private paint() {
    const top = this.body.scrollTop;
    const h = this.body.clientHeight || 400;
    const first = Math.max(0, Math.floor(top / ROW_H) - 8);
    const last = Math.min(this.rows.length, Math.ceil((top + h) / ROW_H) + 8);
    this.win.style.transform = `translateY(${first * ROW_H}px)`;
    const out: string[] = [];
    for (let i = first; i < last; i++) out.push(this.rowHtml(this.rows[i], i));
    this.win.innerHTML = out.join("");
  }

  private rowHtml(row: Row, i: number): string {
    const indent = `style="padding-left:${6 + row.depth * 16}px"`;
    if (row.type === "more") {
      return `<div class="dm-row dm-more" data-i="${i}"><div class="c-name" ${indent}><span class="dm-tog"></span>
        <button class="dm-link" data-more="${row.parent}">Afficher ${nf.format(Math.min(PAGE, row.remaining))} de plus (${nf.format(row.remaining)} restants)</button></div></div>`;
    }
    const n = row.n;
    const pct = row.parentSize > 0 ? (n.size / row.parentSize) * 100 : 0;
    const open = this.expanded.has(n.id);
    const tog = n.is_dir && n.has_children ? `<span class="dm-tog" data-tog="${n.id}">${open ? "▾" : "▸"}</span>` : `<span class="dm-tog"></span>`;
    const color = this.colors.get(n.ext);
    const icon = n.is_dir
      ? `<span class="dm-ico">${n.denied ? "🔒" : open ? "📂" : "📁"}</span>`
      : `<span class="dm-swatch" style="background:${color ? css(color) : "var(--muted)"}"></span>`;
    return `<div class="dm-row${this.selected === n.id ? " sel" : ""}${n.denied ? " denied" : ""}" data-i="${i}" role="treeitem" aria-expanded="${open}">
      <div class="c-name" ${indent} title="${esc(n.name)}${n.denied ? " — accès refusé, taille inconnue" : ""}">${tog}${icon}<span class="dm-name">${esc(n.name)}</span></div>
      <div class="c-part"><div class="dm-bar"><div style="width:${Math.min(100, pct).toFixed(2)}%"></div></div><span>${fmtPct(pct)}</span></div>
      <div class="c-size">${fmtBytes(n.size)}</div>
      <div class="c-num">${n.is_dir ? nf.format(n.files) : ""}</div>
      <div class="c-num">${n.is_dir ? nf.format(n.dirs) : ""}</div>
      <div class="c-date">${n.mtime ? df.format(new Date(n.mtime * 1000)) : ""}</div>
    </div>`;
  }

  private rowNode(e: Event): NodeOut | null {
    const el = (e.target as HTMLElement).closest<HTMLElement>(".dm-row");
    const row = el ? this.rows[Number(el.dataset.i)] : undefined;
    return row?.type === "node" ? row.n : null;
  }

  private async click(e: MouseEvent) {
    const t = e.target as HTMLElement;
    const more = t.closest<HTMLElement>("[data-more]");
    if (more) {
      await this.load(Number(more.dataset.more), true);
      this.rebuild();
      return;
    }
    const n = this.rowNode(e);
    if (!n) return;
    if (t.closest("[data-tog]")) await this.toggle(n);
    this.select(n.id, false);
    this.onSelect(n);
    this.body.focus({ preventScroll: true });
  }

  async toggle(n: NodeOut, open = !this.expanded.has(n.id)) {
    if (!n.is_dir || !n.has_children) return;
    if (open) {
      if (!this.cache.has(n.id)) await this.load(n.id);
      this.expanded.add(n.id);
    } else this.expanded.delete(n.id);
    this.rebuild();
  }

  select(id: number | null, scroll = true) {
    this.selected = id;
    if (scroll && id !== null) {
      const i = this.rows.findIndex((r) => r.type === "node" && r.n.id === id);
      if (i >= 0) {
        const top = i * ROW_H;
        const h = this.body.clientHeight;
        if (top < this.body.scrollTop || top + ROW_H > this.body.scrollTop + h) this.body.scrollTop = Math.max(0, top - h / 3);
      }
    }
    this.paint();
  }

  /** Déplie les dossiers jusqu'à l'élément et le sélectionne. */
  async reveal(ancestors: number[]) {
    if (!this.root || ancestors[0] !== this.root.id) return;
    for (let k = 0; k < ancestors.length - 1; k++) {
      const id = ancestors[k];
      if (!this.cache.has(id)) await this.load(id);
      this.expanded.add(id);
      const next = ancestors[k + 1];
      // L'élément peut être plus loin que la première page : on charge la suite.
      let page = this.cache.get(id);
      while (page && !page.items.some((c) => c.id === next) && page.items.length < page.total) {
        await this.load(id, true);
        page = this.cache.get(id);
      }
    }
    this.rebuild();
    this.select(ancestors[ancestors.length - 1]);
  }

  current(): NodeOut | null {
    const r = this.rows.find((x) => x.type === "node" && x.n.id === this.selected);
    return r?.type === "node" ? r.n : null;
  }

  private key(e: KeyboardEvent) {
    const i = this.rows.findIndex((r) => r.type === "node" && r.n.id === this.selected);
    const go = (j: number) => {
      const r = this.rows[Math.max(0, Math.min(this.rows.length - 1, j))];
      if (r?.type === "node") {
        this.select(r.n.id);
        this.onSelect(r.n);
      }
    };
    const row = this.rows[i];
    const n = row?.type === "node" ? row.n : null;
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "ArrowRight" && n) void this.toggle(n, true);
    else if (e.key === "ArrowLeft" && n) {
      if (this.expanded.has(n.id) && n.has_children) void this.toggle(n, false);
      else if (n.parent !== null) go(this.rows.findIndex((r) => r.type === "node" && r.n.id === n.parent));
    } else if (e.key === "Enter" && n) this.onActivate(n);
    else return;
    e.preventDefault();
  }
}
