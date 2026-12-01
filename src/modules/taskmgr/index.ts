import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every, fmtBytes, modal, pageHeader } from "../../core/ui";
import "./style.css";

interface Proc {
  pid: number; parent: number | null; name: string; exe: string; title: string;
  cpu: number; mem: number; disk: number; window: boolean; system: boolean; protected: boolean;
}
interface ProcList { procs: Proc[]; self_pid: number; cpu_total: number; mem_total: number; mem_used: number }
interface KillResult { killed: number; failed: number; message: string | null }

type Kind = "apps" | "background" | "windows";
interface Group {
  key: string; label: string; exe: string; kind: Kind; procs: Proc[];
  cpu: number; mem: number; disk: number; protected: boolean; self: boolean;
}
type SortKey = "name" | "cpu" | "mem" | "disk";

const KINDS: [Kind, string][] = [["apps", "Applications"], ["background", "Processus en arrière-plan"], ["windows", "Processus Windows"]];

/** Noms connus, quand le fichier ne donne pas de description. */
const KNOWN: Record<string, string> = {
  chrome: "Google Chrome", msedge: "Microsoft Edge", firefox: "Firefox", discord: "Discord", spotify: "Spotify", steam: "Steam",
  code: "Visual Studio Code", explorer: "Explorateur Windows", obs64: "OBS Studio", essentialsapp: "EssentialsApp",
  svchost: "Processus hôte des services Windows", msmpeng: "Antivirus Microsoft Defender", taskmgr: "Gestionnaire des tâches",
};

function label(p: Proc): string {
  const k = p.name.toLowerCase();
  if (p.title && p.title.length <= 60) return p.title;
  return KNOWN[k] ?? (p.name ? p.name[0].toUpperCase() + p.name.slice(1) : `Processus ${p.pid}`);
}

function group(list: ProcList): Group[] {
  const map = new Map<string, Group>();
  for (const p of list.procs) {
    const key = (p.exe || p.name).toLowerCase();
    let g = map.get(key);
    if (!g) {
      g = { key, label: label(p), exe: p.exe, kind: "background", procs: [], cpu: 0, mem: 0, disk: 0, protected: true, self: false };
      map.set(key, g);
    }
    g.procs.push(p);
    g.cpu += p.cpu;
    g.mem += p.mem;
    g.disk += p.disk;
    g.protected &&= p.protected;
    g.self ||= p.pid === list.self_pid;
    if (p.window) g.kind = "apps";
  }
  for (const g of map.values()) {
    if (g.self) g.kind = "apps";
    else if (g.kind !== "apps" && g.procs.every((p) => p.system)) g.kind = "windows";
    if (g.self) g.label = "EssentialsApp";
  }
  return [...map.values()];
}

// ---------- Icônes (commande exe_icon, avec cache) ----------
const icons = new Map<string, string | null>();
const pending = new Set<string>();
const queue: string[] = [];
let inFlight = 0;
let iconListeners: ((path: string, url: string) => void)[] = [];

function pump(ctx: ModuleContext) {
  while (inFlight < 4 && queue.length) {
    const path = queue.shift()!;
    inFlight++;
    ctx
      .invoke<string | null>("exe_icon", { path })
      .then((url) => {
        const ok = typeof url === "string" && url.startsWith("data:image/") ? url : null;
        icons.set(path, ok);
        if (ok) iconListeners.forEach((l) => l(path, ok));
      })
      .catch(() => icons.set(path, null))
      .finally(() => {
        inFlight--;
        pending.delete(path);
        pump(ctx);
      });
  }
}

function hue(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

function iconHtml(ctx: ModuleContext, g: { exe: string; label: string }, size = 22): string {
  const url = g.exe ? icons.get(g.exe) : null;
  if (url) return `<img class="tm-icon" src="${url}" width="${size}" height="${size}" alt="">`;
  if (g.exe && !icons.has(g.exe) && !pending.has(g.exe)) {
    pending.add(g.exe);
    queue.push(g.exe);
    pump(ctx);
  }
  const letter = (g.label.match(/[A-Za-zÀ-ÿ0-9]/)?.[0] ?? "?").toUpperCase();
  return `<span class="tm-icon tm-letter" style="--h:${hue(g.label)};width:${size}px;height:${size}px" data-icon="${esc(g.exe)}">${esc(letter)}</span>`;
}

/** Remplace les lettres par l'icône dès qu'elle arrive. */
function watchIcons(el: HTMLElement): () => void {
  const fn = (path: string, url: string) => {
    el.querySelectorAll<HTMLElement>("[data-icon]").forEach((s) => {
      if (s.dataset.icon !== path) return;
      const img = document.createElement("img");
      img.className = "tm-icon";
      img.src = url;
      img.width = img.height = parseInt(s.style.width) || 22;
      img.alt = "";
      s.replaceWith(img);
    });
  };
  iconListeners.push(fn);
  return () => (iconListeners = iconListeners.filter((l) => l !== fn));
}

// ---------- Mise en forme ----------
const fmtPct = (n: number) => `${n < 0.05 ? "0" : n < 10 ? n.toFixed(1).replace(".", ",") : n.toFixed(0)} %`;
const fmtRate = (b: number) => (b < 1024 * 50 ? (b < 1 ? "0 Mo/s" : "0,1 Mo/s") : `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} Mo/s`);
const fmtMem = (b: number) => (b < 1024 ** 3 ? `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} Mo` : fmtBytes(b).replace(".", ","));
/** Fond « chaleur » d'une cellule, comme le Gestionnaire des tâches de Windows. */
const heat = (ratio: number) => `--heat:${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`;

function confirmKill(ctx: ModuleContext, name: string, pids: number[], tree: boolean, done: () => void) {
  const m = modal(
    `Fermer ${name} ?`,
    `<p>Le programme va être fermé tout de suite${pids.length > 1 ? ` (${pids.length} processus)` : ""}.
      Ce qui n'est pas enregistré dedans sera perdu.</p>
      <div class="actions mt"><span></span><button class="btn secondary" data-close>Annuler</button><button class="btn danger" data-ok>Fin de tâche</button></div>`,
  );
  const ok = m.el.querySelector<HTMLButtonElement>("[data-ok]")!;
  ok.focus();
  ok.onclick = async () => {
    ok.disabled = true;
    try {
      const r = await ctx.invoke<KillResult>("process_kill", { pids, tree });
      if (r.message) ctx.toast(r.message, r.killed === 0);
      else ctx.toast(`${name} a été fermé.`);
    } catch (e) {
      ctx.toast(String(e), true);
    }
    m.close();
    done();
  };
}

// ---------- Vue complète ----------
async function full(el: HTMLElement, ctx: ModuleContext) {
  let sort: SortKey = ctx.storage.get<SortKey>("sort", "cpu");
  let desc = ctx.storage.get<boolean>("desc", true);
  let filter = "";
  const open = new Set<string>();
  let selected: string | null = null; // « g:<clé> » ou « p:<pid> »
  let last: ProcList | null = null;
  let pressed = false;

  el.innerHTML =
    pageHeader("Gestionnaire de tâches", "Ce qui tourne sur ton PC en ce moment, et ce que ça consomme.") +
    `<div class="tm">
      <div class="tm-stats" data-stats></div>
      <div class="tm-toolbar">
        <div class="tm-search"><span>🔍</span><input class="input" placeholder="Chercher un programme…" data-q></div>
        <span class="grow"></span>
        <button class="btn danger" data-end disabled>Fin de tâche</button>
      </div>
      <div class="tm-table">
        <div class="tm-head" data-head></div>
        <div class="tm-body" data-body><div class="loading">Lecture des programmes…</div></div>
      </div>
      <p class="sub tm-foot">Mis à jour toutes les 2 secondes. Les programmes vitaux de Windows ne peuvent pas être fermés.</p>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const body = q("[data-body]");

  const head = () => {
    const col = (k: SortKey, text: string) =>
      `<button class="tm-th ${k === "name" ? "tm-name" : "tm-num"} ${sort === k ? "active" : ""}" data-sort="${k}">${text}${sort === k ? `<i>${desc ? "▾" : "▴"}</i>` : ""}</button>`;
    q("[data-head]").innerHTML = `${col("name", "Nom")}${col("cpu", "Processeur")}${col("mem", "Mémoire")}${col("disk", "Disque")}<span></span>`;
  };

  const cmp = (a: { cpu: number; mem: number; disk: number; label?: string; name?: string }, b: typeof a) => {
    const r = sort === "name" ? (a.label ?? a.name ?? "").localeCompare(b.label ?? b.name ?? "", "fr", { sensitivity: "base" }) : a[sort] - b[sort];
    return desc ? -r : r;
  };

  const selection = (): { name: string; pids: number[]; tree: boolean; protected: boolean } | null => {
    if (!last || !selected) return null;
    const groups = group(last);
    if (selected.startsWith("g:")) {
      const g = groups.find((x) => `g:${x.key}` === selected);
      return g ? { name: g.label, pids: g.procs.map((p) => p.pid), tree: true, protected: g.protected || g.self } : null;
    }
    const pid = Number(selected.slice(2));
    for (const g of groups) {
      const p = g.procs.find((x) => x.pid === pid);
      if (p) return { name: `${g.label} (PID ${pid})`, pids: [pid], tree: false, protected: p.protected };
    }
    return null;
  };

  const draw = () => {
    if (!last) return;
    const list = last;
    const groups = group(list);
    const memBase = Math.max(list.mem_total * 0.2, 1);
    q("[data-stats]").innerHTML = [
      ["Processeur", fmtPct(list.cpu_total), list.cpu_total / 100, "var(--accent)"],
      ["Mémoire", `${((list.mem_used / list.mem_total) * 100).toFixed(0)} %`, list.mem_used / list.mem_total, "#a78bfa", `${fmtBytes(list.mem_used)} / ${fmtBytes(list.mem_total)}`],
      ["Applications", String(groups.filter((g) => g.kind === "apps").length), null, ""],
      ["Processus", String(list.procs.length), null, ""],
    ]
      .map(([k, v, r, c, sub]) => `<div class="tm-stat"><span class="sub">${k}</span><b>${v}</b>${sub ? `<span class="sub">${sub}</span>` : ""}
        ${r != null ? `<div class="tm-stat-bar" style="--c:${c}"><div style="width:${(Math.min(1, Number(r)) * 100).toFixed(0)}%"></div></div>` : ""}</div>`)
      .join("");

    const f = filter.trim().toLowerCase();
    const match = (g: Group) => !f || g.label.toLowerCase().includes(f) || g.procs.some((p) => p.name.toLowerCase().includes(f) || String(p.pid) === f);
    const cells = (x: { cpu: number; mem: number; disk: number }) =>
      `<span class="tm-num tm-heat" style="${heat(x.cpu / 50)}">${fmtPct(x.cpu)}</span>
       <span class="tm-num tm-heat" style="${heat(x.mem / memBase)}">${fmtMem(x.mem)}</span>
       <span class="tm-num tm-heat" style="${heat(x.disk / (40 * 1024 * 1024))}">${fmtRate(x.disk)}</span>`;
    const killBtn = (sel: string, prot: boolean) =>
      `<button class="tm-x" data-kill="${sel}" ${prot ? `disabled title="Indispensable : ne peut pas être fermé"` : `title="Fin de tâche"`}>✕</button>`;

    let html = "";
    let shown = 0;
    for (const [kind, title] of KINDS) {
      const gs = groups.filter((g) => g.kind === kind && match(g)).sort(cmp);
      if (!gs.length) continue;
      shown += gs.length;
      html += `<div class="tm-section">${title} <span>(${gs.length})</span></div>`;
      for (const g of gs) {
        const multi = g.procs.length > 1;
        const isOpen = open.has(g.key) || (multi && !!f && !g.label.toLowerCase().includes(f));
        html += `<div class="tm-row ${selected === `g:${g.key}` ? "sel" : ""}" data-sel="g:${esc(g.key)}">
          <span class="tm-name">
            <button class="tm-chev ${multi ? "" : "hidden"} ${isOpen ? "open" : ""}" data-toggle="${esc(g.key)}" aria-label="Détails">›</button>
            ${iconHtml(ctx, g)}
            <span class="ellipsis" title="${esc(g.exe || g.label)}">${esc(g.label)}</span>
            ${multi ? `<span class="tm-count">${g.procs.length}</span>` : ""}
            ${g.self ? `<span class="tm-tag">cette app</span>` : ""}
          </span>
          ${cells(g)}
          ${killBtn(`g:${esc(g.key)}`, g.protected || g.self)}
        </div>`;
        if (multi && isOpen) {
          for (const p of [...g.procs].sort(cmp)) {
            html += `<div class="tm-row tm-child ${selected === `p:${p.pid}` ? "sel" : ""}" data-sel="p:${p.pid}">
              <span class="tm-name"><span class="tm-pid">PID ${p.pid}</span><span class="ellipsis sub">${esc(p.name)}${p.window ? " · fenêtre" : ""}</span></span>
              ${cells(p)}
              ${killBtn(`p:${p.pid}`, p.protected)}
            </div>`;
          }
        }
      }
    }
    body.innerHTML = shown ? html : `<div class="tm-empty">Aucun programme ne correspond à « ${esc(filter)} ».</div>`;
    const s = selection();
    q<HTMLButtonElement>("[data-end]").disabled = !s || s.protected;
  };

  const refresh = async () => {
    last = await ctx.invoke<ProcList>("process_list");
    if (!pressed) draw();
  };

  head();
  q("[data-head]").addEventListener("click", (e) => {
    const k = (e.target as HTMLElement).closest<HTMLElement>("[data-sort]")?.dataset.sort as SortKey | undefined;
    if (!k) return;
    if (k === sort) desc = !desc;
    else (sort = k), (desc = k !== "name");
    ctx.storage.set("sort", sort);
    ctx.storage.set("desc", desc);
    head();
    draw();
  });
  q<HTMLInputElement>("[data-q]").addEventListener("input", (e) => {
    filter = (e.target as HTMLInputElement).value;
    draw();
  });
  // Pas de rafraîchissement pendant un clic (sinon le bouton visé disparaît).
  body.addEventListener("pointerdown", () => (pressed = true));
  const onUp = () => setTimeout(() => (pressed = false), 50);
  window.addEventListener("pointerup", onUp);
  body.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const kill = t.closest<HTMLElement>("[data-kill]");
    if (kill) {
      selected = kill.dataset.kill!;
      const s = selection();
      draw();
      if (s && !s.protected) confirmKill(ctx, s.name, s.pids, s.tree, refresh);
      return;
    }
    const tog = t.closest<HTMLElement>("[data-toggle]");
    if (tog) {
      const k = tog.dataset.toggle!;
      open.has(k) ? open.delete(k) : open.add(k);
      draw();
      return;
    }
    const row = t.closest<HTMLElement>("[data-sel]");
    if (row) {
      selected = row.dataset.sel!;
      draw();
    }
  });
  body.addEventListener("dblclick", (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-sel]");
    const k = row?.dataset.sel;
    if (!k?.startsWith("g:")) return;
    const key = k.slice(2);
    open.has(key) ? open.delete(key) : open.add(key);
    draw();
  });
  q("[data-end]").addEventListener("click", () => {
    const s = selection();
    if (s && !s.protected) confirmKill(ctx, s.name, s.pids, s.tree, refresh);
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Delete" && !(e.target as HTMLElement).closest("input, textarea") && el.isConnected) q<HTMLButtonElement>("[data-end]").click();
  };
  document.addEventListener("keydown", onKey);

  const stopIcons = watchIcons(el);
  const stop = every(2000, refresh);
  return () => {
    stop();
    stopIcons();
    document.removeEventListener("keydown", onKey);
    window.removeEventListener("pointerup", onUp);
  };
}

// ---------- Widgets ----------
function widget(el: HTMLElement, ctx: ModuleContext, medium: boolean) {
  el.innerHTML = `<div class="tm-w"><div class="loading">Lecture…</div></div>`;
  const box = el.querySelector<HTMLElement>(".tm-w")!;
  const stopIcons = watchIcons(el);
  const stop = every(3000, async () => {
    const list = await ctx.invoke<ProcList>("process_list");
    const top = group(list).sort((a, b) => b.cpu - a.cpu || b.mem - a.mem).slice(0, 5);
    const max = Math.max(5, ...top.map((g) => g.cpu));
    box.innerHTML =
      (medium
        ? `<div class="tm-w-head"><span>Processeur <b>${fmtPct(list.cpu_total)}</b></span><span>Mémoire <b>${((list.mem_used / list.mem_total) * 100).toFixed(0)} %</b></span></div>`
        : "") +
      top
        .map((g) => `<div class="tm-w-row">${iconHtml(ctx, g, 18)}<span class="ellipsis grow">${esc(g.label)}</span>
          ${medium ? `<span class="sub tm-w-mem">${fmtMem(g.mem)}</span>` : ""}<b>${fmtPct(g.cpu)}</b>
          <div class="tm-w-bar"><div style="width:${((g.cpu / max) * 100).toFixed(0)}%"></div></div></div>`)
        .join("");
  });
  return () => (stop(), stopIcons());
}

const module: EssentialsModule = {
  id: "taskmgr",
  name: "Gestionnaire de tâches",
  description: "Les programmes ouverts, ce qu'ils consomment (processeur, mémoire, disque), et le bouton pour fermer ceux qui bloquent.",
  icon: "📋",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  permissions: ["system.info", "processes"],
  default: true,
  full,
  widgets: {
    small: (el, ctx) => widget(el, ctx, false),
    medium: (el, ctx) => widget(el, ctx, true),
  },
};

export default module;
