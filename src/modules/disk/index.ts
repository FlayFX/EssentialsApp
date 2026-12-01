import { open } from "@tauri-apps/plugin-dialog";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, fmtBytes, meter, modal, pageHeader } from "../../core/ui";
import { css, extColors, extDescription, extLabel, type ExtInfo, type RGB } from "./exts";
import { DiskTree, fmtPct, type NodeOut } from "./tree";
import { KIND_DIR, KIND_DIR_LEAF, KIND_FILE, KIND_REST, parseRecs, TreemapView } from "./treemap";
import "./style.css";

interface Disk { name: string; mount: string; total: number; available: number }
interface Status {
  running: boolean; files: number; dirs: number; bytes: number; errors: number;
  current: string; root: string; elapsed_ms: number; ready: boolean; cancelled: boolean; error: string | null;
}
interface Summary { root: string; size: number; files: number; dirs: number; scan_ms: number; errors: number; finished_at: number; nodes: number }
interface Detail extends NodeOut { path: string; ancestors: number[] }
interface TopItem extends NodeOut { path: string; own: number }
interface Top { files: TopItem[]; folders: TopItem[]; top_level: TopItem[] }
interface LastScan { root: string; at: number; size: number; files: number; top: { name: string; path: string; size: number; is_dir: boolean }[] }

const nf = new Intl.NumberFormat("fr-FR");

function fmtDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

function ago(secs: number): string {
  const d = Math.max(0, Date.now() / 1000 - secs);
  if (d < 60) return "à l'instant";
  if (d < 3600) return `il y a ${Math.floor(d / 60)} min`;
  if (d < 86400) return `il y a ${Math.floor(d / 3600)} h`;
  return `il y a ${Math.floor(d / 86400)} j`;
}

const norm = (p: string) => p.replace(/[\\/]+$/, "").toLowerCase();

/** Disque qui contient `path` (point de montage le plus long qui correspond). */
function diskOf(disks: Disk[], path: string): Disk | undefined {
  const p = norm(path);
  return disks
    .filter((d) => {
      const m = norm(d.mount);
      return p === m || p.startsWith(m + "\\") || p.startsWith(m + "/") || m === "";
    })
    .sort((a, b) => b.mount.length - a.mount.length)[0];
}

/** Couleur d'une variable CSS du thème, en RGB. */
function themeRgb(name: string, fallback: RGB): RGB {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!v) return fallback;
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return fallback;
  c.fillStyle = "#000";
  c.fillStyle = v;
  const s = String(c.fillStyle);
  const m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const r = s.match(/\d+(\.\d+)?/g);
  return r && r.length >= 3 ? [Number(r[0]), Number(r[1]), Number(r[2])] : fallback;
}

function driveCard(d: Disk): string {
  const used = d.total - d.available;
  const pct = d.total ? (used / d.total) * 100 : 0;
  return `<button class="dm-drive" data-path="${esc(d.mount)}">
    <span class="dm-drive-ico">💽</span>
    <span class="dm-drive-main">
      <span class="dm-drive-title"><b>${esc(d.mount)}</b>${d.name && d.name !== d.mount ? `<span class="sub">${esc(d.name)}</span>` : ""}</span>
      ${meter(pct)}
      <span class="sub">${fmtBytes(d.available)} libres sur ${fmtBytes(d.total)} · ${pct.toFixed(0)} % utilisé</span>
    </span>
  </button>`;
}

// ---------- Vue complète ----------

async function page(el: HTMLElement, ctx: ModuleContext) {
  let disks: Disk[] = [];
  try {
    disks = await ctx.invoke<Disk[]>("list_disks");
  } catch {
    /* pas de liste : on peut quand même choisir un dossier */
  }
  let poll: ReturnType<typeof setInterval> | null = null;
  const cleanups: (() => void)[] = [];
  const stopPoll = () => {
    if (poll) clearInterval(poll);
    poll = null;
  };
  let alive = true;

  el.innerHTML = `<div class="dm">${pageHeader(
    "Carte du disque",
    "Vois en un coup d'œil ce qui prend de la place, dossier par dossier et type par type.",
    `<span id="dm-actions" class="dm-actions"></span>`,
  )}<div id="dm-main"></div></div>`;
  const main = el.querySelector<HTMLElement>("#dm-main")!;
  const actions = el.querySelector<HTMLElement>("#dm-actions")!;

  const cleanupView = () => {
    stopPoll();
    cleanups.splice(0).forEach((f) => f());
  };

  const start = async (path: string) => {
    try {
      await ctx.invoke("disk_scan_start", { path });
      showProgress();
    } catch (e) {
      ctx.toast(String(e), true);
    }
  };
  const pickFolder = async () => {
    const path = await open({ directory: true, title: "Choisis le dossier à analyser" }).catch(() => null);
    if (typeof path === "string") void start(path);
  };

  // ----- 1. Choix du disque -----
  const showPicker = (note = "") => {
    cleanupView();
    actions.innerHTML = "";
    main.innerHTML = `<section class="dm-picker">
      ${note ? `<p class="dm-note">${note}</p>` : ""}
      <h2>Que veux-tu analyser ?</h2>
      <div class="dm-drives">
        ${disks.map(driveCard).join("")}
        <button class="dm-drive dm-folder" id="dm-folder"><span class="dm-drive-ico">📁</span>
          <span class="dm-drive-main"><b>Choisir un dossier</b><span class="sub">Analyse seulement un dossier (plus rapide).</span></span></button>
      </div>
      <p class="sub">L'analyse lit seulement les noms et tailles des fichiers. Rien n'est modifié ni envoyé.</p>
    </section>`;
    main.querySelectorAll<HTMLElement>(".dm-drive[data-path]").forEach((b) => (b.onclick = () => start(b.dataset.path!)));
    main.querySelector<HTMLElement>("#dm-folder")!.onclick = pickFolder;
  };

  // ----- 2. Analyse en cours -----
  const showProgress = () => {
    cleanupView();
    actions.innerHTML = "";
    main.innerHTML = `<section class="dm-progress">
      <div class="dm-progress-top"><div class="dm-spinner"></div><div class="grow"><h2>Analyse en cours…</h2><p class="sub ellipsis" id="pg-root"></p></div>
        <button class="btn secondary" id="pg-cancel">Arrêter</button></div>
      <div class="dm-pbar" id="pg-bar"><div></div></div>
      <div class="dm-stats">
        <div><span class="sub">Fichiers</span><b id="pg-files">0</b></div>
        <div><span class="sub">Dossiers</span><b id="pg-dirs">0</b></div>
        <div><span class="sub">Taille trouvée</span><b id="pg-bytes">0 o</b></div>
        <div><span class="sub">Temps</span><b id="pg-time">0 s</b></div>
      </div>
      <p class="sub dm-current ellipsis" id="pg-current"></p>
    </section>`;
    const $ = (id: string) => main.querySelector<HTMLElement>(`#${id}`)!;
    $("pg-cancel").onclick = async () => {
      await ctx.invoke("disk_scan_cancel").catch(() => {});
      $("pg-cancel").textContent = "Arrêt…";
    };
    const tick = async () => {
      let s: Status;
      try {
        s = await ctx.invoke<Status>("disk_scan_status");
      } catch {
        return;
      }
      if (!alive) return;
      const disk = diskOf(disks, s.root);
      const isDrive = disk && norm(disk.mount) === norm(s.root);
      $("pg-root").textContent = s.root;
      $("pg-files").textContent = nf.format(s.files);
      $("pg-dirs").textContent = nf.format(s.dirs);
      $("pg-bytes").textContent = fmtBytes(s.bytes);
      $("pg-time").textContent = fmtDuration(s.elapsed_ms);
      $("pg-current").textContent = s.current;
      const bar = $("pg-bar");
      if (isDrive && disk.total > disk.available) {
        const pct = Math.min(99, (s.bytes / (disk.total - disk.available)) * 100);
        bar.classList.remove("indeterminate");
        (bar.firstElementChild as HTMLElement).style.width = `${pct.toFixed(1)}%`;
      } else bar.classList.add("indeterminate");
      if (!s.running) {
        stopPoll();
        if (s.cancelled) showPicker("Analyse arrêtée.");
        else if (s.error) showPicker(esc(s.error));
        else if (s.ready) void showResults();
      }
    };
    void tick();
    poll = setInterval(tick, 200);
  };

  // ----- 3. Résultats -----
  const showResults = async () => {
    cleanupView();
    let summary: Summary;
    try {
      summary = await ctx.invoke<Summary>("disk_summary");
    } catch {
      return showPicker();
    }
    actions.innerHTML = `<button class="btn secondary" id="dm-new" title="Choisir un autre disque ou dossier">Autre disque…</button>
      <button class="btn" id="dm-rescan" title="Relancer l'analyse de ${esc(summary.root)}">↻ Réanalyser</button>`;
    actions.querySelector<HTMLElement>("#dm-new")!.onclick = () => showPicker();
    actions.querySelector<HTMLElement>("#dm-rescan")!.onclick = () => start(summary.root);

    main.innerHTML = `
      <section class="dm-summary" id="dm-summary"></section>
      <details class="dm-tops" open>
        <summary>Les plus gros éléments</summary>
        <div class="dm-tops-grid">
          <div><h3>📄 10 plus gros fichiers</h3><ol id="top-files" class="dm-top"></ol></div>
          <div><h3>📁 10 dossiers les plus remplis <span class="sub" title="Taille des fichiers posés directement dans le dossier">(fichiers directs)</span></h3><ol id="top-dirs" class="dm-top"></ol></div>
        </div>
      </details>
      <div class="dm-selbar" id="selbar"></div>
      <div class="dm-work">
        <section class="dm-panel dm-tree-panel"><div id="tree"></div></section>
        <section class="dm-panel dm-ext-panel">
          <header class="dm-ext-title"><b>Types de fichiers</b><span class="sub" id="ext-count"></span></header>
          <div class="dm-ext-head"><span></span><span>Extension</span><span>Taille</span><span>%</span><span>Fichiers</span></div>
          <div id="exts" class="dm-ext-list"></div>
        </section>
      </div>
      <section class="dm-panel dm-map-panel">
        <div class="dm-map-bar">
          <button class="chip" id="tm-up" title="Revenir au dossier parent">↑ Remonter</button>
          <nav class="dm-crumbs" id="crumbs"></nav>
          <span class="sub dm-hint">Clic : sélectionner · Double-clic : entrer dans le dossier</span>
        </div>
        <div class="dm-map" id="map"><canvas id="tm"></canvas><canvas id="tm-over"></canvas><div class="dm-tip" id="tip" hidden></div></div>
      </section>`;
    const $ = <T extends HTMLElement = HTMLElement>(id: string) => main.querySelector<T>(`#${id}`)!;

    let exts: ExtInfo[] = [];
    let colors = new Map<number, RGB>();
    let highlight: number | null = null;
    let selected: Detail | null = null;
    let tmRoot = 0;
    const details = new Map<number, Detail>();
    const node = async (id: number): Promise<Detail> => {
      const hit = details.get(id);
      if (hit) return hit;
      const d = await ctx.invoke<Detail>("disk_node", { nodeId: id });
      details.set(id, d);
      return d;
    };

    // --- Résumé ---
    const renderSummary = (s: Summary) => {
      const disk = diskOf(disks, s.root);
      const isDrive = !!disk && norm(disk.mount) === norm(s.root);
      const used = disk ? disk.total - disk.available : 0;
      const unknown = isDrive ? Math.max(0, used - s.size) : 0;
      $("dm-summary").innerHTML = `
        <div class="dm-card dm-card-main"><span class="sub">Analysé</span><b>${fmtBytes(s.size)}</b>
          <span class="sub ellipsis" title="${esc(s.root)}">${esc(s.root)}</span></div>
        <div class="dm-card"><span class="sub">Contenu</span><b>${nf.format(s.files)}</b><span class="sub">fichiers · ${nf.format(s.dirs)} dossiers</span></div>
        ${disk ? `<div class="dm-card"><span class="sub">Espace libre sur ${esc(disk.mount)}</span><b>${fmtBytes(disk.available)}</b>
          ${meter(disk.total ? (used / disk.total) * 100 : 0)}<span class="sub">${fmtBytes(used)} utilisés sur ${fmtBytes(disk.total)}</span></div>` : ""}
        ${isDrive ? `<div class="dm-card" title="Fichiers système protégés, autres utilisateurs, points de restauration…"><span class="sub">Non lu (système, protégé)</span><b>${fmtBytes(unknown)}</b><span class="sub">${s.errors ? `${nf.format(s.errors)} dossiers illisibles ignorés` : "Tout a pu être lu"}</span></div>` : ""}
        <div class="dm-card"><span class="sub">Durée de l'analyse</span><b>${fmtDuration(s.scan_ms)}</b><span class="sub">terminée ${ago(s.finished_at)}${!isDrive && s.errors ? ` · ${nf.format(s.errors)} dossiers illisibles` : ""}</span></div>`;
    };

    const topRow = (t: TopItem, size: number, i: number) => `<li data-id="${t.id}" title="${esc(t.path)}">
        <span class="dm-rank">${i + 1}</span>
        ${t.is_dir ? `<span class="dm-ico">📁</span>` : `<span class="dm-swatch" style="background:${css(colors.get(t.ext) ?? [128, 134, 150])}"></span>`}
        <span class="dm-top-name"><b>${esc(t.name)}</b><span class="sub ellipsis">${esc(t.path)}</span></span>
        <span class="dm-top-size">${fmtBytes(size)}</span></li>`;

    const renderTop = (top: Top) => {
      $("top-files").innerHTML = top.files.map((t, i) => topRow(t, t.size, i)).join("") || `<li class="sub">Aucun fichier.</li>`;
      $("top-dirs").innerHTML = top.folders.map((t, i) => topRow(t, t.own, i)).join("") || `<li class="sub">Aucun dossier.</li>`;
      main.querySelectorAll<HTMLElement>(".dm-top li[data-id]").forEach((li) => (li.onclick = () => selectId(Number(li.dataset.id), true)));
      const last: LastScan = {
        root: summary.root, at: summary.finished_at, size: summary.size, files: summary.files,
        top: top.top_level.slice(0, 6).map((t) => ({ name: t.name, path: t.path, size: t.size, is_dir: t.is_dir })),
      };
      ctx.storage.set("last", last);
    };

    // --- Extensions ---
    const renderExts = () => {
      const total = exts.reduce((a, e) => a + e.bytes, 0) || 1;
      const shown = exts.slice(0, 400);
      $("ext-count").textContent = `${nf.format(exts.length)} types`;
      $("exts").innerHTML =
        shown
          .map((e) => {
            const pct = (e.bytes / total) * 100;
            return `<button class="dm-ext${highlight === e.id ? " on" : ""}" data-ext="${e.id}" title="${esc(extDescription(e.ext))} — clique pour le voir sur la carte">
              <span class="dm-swatch big" style="background:${css(colors.get(e.id) ?? [128, 134, 150])}"></span>
              <span class="dm-ext-name"><b>${esc(extLabel(e.ext))}</b><span class="sub ellipsis">${esc(extDescription(e.ext))}</span></span>
              <span class="dm-ext-size">${fmtBytes(e.bytes)}</span>
              <span class="dm-ext-pct">${fmtPct(pct)}</span>
              <span class="dm-ext-files">${nf.format(e.files)}</span>
              <span class="dm-ext-bar" style="width:${Math.min(100, pct).toFixed(2)}%;background:${css(colors.get(e.id) ?? [128, 134, 150])}"></span>
            </button>`;
          })
          .join("") + (exts.length > shown.length ? `<p class="sub dm-ext-more">… et ${nf.format(exts.length - shown.length)} autres types plus petits</p>` : "");
      main.querySelectorAll<HTMLElement>(".dm-ext").forEach((b) => {
        b.onclick = () => {
          const id = Number(b.dataset.ext);
          highlight = highlight === id ? null : id;
          main.querySelectorAll(".dm-ext").forEach((x) => x.classList.toggle("on", Number((x as HTMLElement).dataset.ext) === highlight));
          paintMap();
        };
      });
    };

    // --- Barre de sélection ---
    const renderSelbar = () => {
      const s = selected;
      const bar = $("selbar");
      if (!s) {
        bar.innerHTML = `<span class="sub">Sélectionne un fichier ou un dossier dans la liste ou sur la carte pour agir dessus.</span>`;
        return;
      }
      const color = !s.is_dir ? colors.get(s.ext) : undefined;
      bar.innerHTML = `
        <span class="dm-sel-ico">${s.is_dir ? "📁" : `<span class="dm-swatch big" style="background:${css(color ?? [128, 134, 150])}"></span>`}</span>
        <span class="dm-sel-name"><b class="ellipsis">${esc(s.name)}</b><span class="sub ellipsis" title="${esc(s.path)}">${esc(s.path)}</span></span>
        <span class="dm-sel-size"><b>${fmtBytes(s.size)}</b><span class="sub">${s.is_dir ? `${nf.format(s.files)} fichiers` : esc(extDescription(exts.find((e) => e.id === s.ext)?.ext ?? ""))}</span></span>
        <span class="dm-sel-actions">
          ${s.is_dir ? `<button class="btn small secondary" data-act="zoom" title="Afficher ce dossier sur la carte">🔍 Zoomer</button>` : ""}
          <button class="btn small secondary" data-act="open">Ouvrir</button>
          <button class="btn small secondary" data-act="reveal">Afficher dans l'Explorateur</button>
          <button class="btn small secondary" data-act="copy">Copier le chemin</button>
          ${s.id !== 0 ? `<button class="btn small danger" data-act="trash">🗑 Corbeille</button>` : ""}
        </span>`;
      bar.querySelectorAll<HTMLElement>("[data-act]").forEach((b) => (b.onclick = () => act(b.dataset.act!)));
    };

    const act = async (what: string) => {
      const s = selected;
      if (!s) return;
      try {
        if (what === "open") await ctx.invoke("launch_path", { path: s.path });
        else if (what === "reveal") await ctx.invoke("reveal_path", { path: s.path });
        else if (what === "copy") {
          await navigator.clipboard.writeText(s.path);
          ctx.toast("Chemin copié");
        } else if (what === "zoom") await zoom(s.id);
        else if (what === "trash") confirmTrash(s);
      } catch (e) {
        ctx.toast(String(e), true);
      }
    };

    const confirmTrash = (s: Detail) => {
      const { el: body, close } = modal(
        "Mettre à la corbeille ?",
        `<p>Tu vas mettre ${s.is_dir ? "le dossier" : "le fichier"} <b>${esc(s.name)}</b> à la corbeille.</p>
         <p class="sub dm-break">${esc(s.path)}</p>
         <p>Ça libère environ <b>${fmtBytes(s.size)}</b>${s.is_dir ? ` (${nf.format(s.files)} fichiers)` : ""}. Tu pourras le récupérer depuis la corbeille.</p>
         <div class="row dm-modal-actions"><span class="grow"></span><button class="btn secondary" data-close>Annuler</button><button class="btn danger" id="dm-ok">Mettre à la corbeille</button></div>`,
      );
      const ok = body.querySelector<HTMLButtonElement>("#dm-ok")!;
      ok.focus();
      ok.onclick = async () => {
        ok.disabled = true;
        ok.textContent = "Suppression…";
        try {
          await ctx.invoke("files_trash", { paths: [s.path] });
          await ctx.invoke("disk_forget", { nodeIds: [s.id] });
          close();
          ctx.toast(`« ${s.name} » est dans la corbeille (${fmtBytes(s.size)} libérés)`);
          await afterDelete(s);
        } catch (e) {
          ok.disabled = false;
          ok.textContent = "Mettre à la corbeille";
          ctx.toast(String(e), true);
        }
      };
    };

    // --- Arborescence ---
    const tree = new DiskTree(
      $("tree"),
      (id, sort, desc, offset, limit) => ctx.invoke("disk_children", { nodeId: id, sort, desc, offset, limit }),
      (n) => void selectId(n.id, false),
      (n) => {
        if (n.is_dir) void zoom(n.id);
      },
    );

    // --- Carte ---
    const view = new TreemapView($<HTMLCanvasElement>("tm"), $<HTMLCanvasElement>("tm-over"));
    let labels = new Map<number, string>();
    let hover = -1;
    let layoutToken = 0;

    const markMap = () => {
      let sel = -1;
      if (selected && view.recs) sel = view.findAny(selected.ancestors);
      view.mark(sel, hover, getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#4f8cff");
    };

    const paintMap = () => {
      view.draw({ colors, highlight, bg: themeRgb("--bg", [15, 17, 21]) }, labels);
      markMap();
    };

    const layoutMap = async () => {
      const box = $("map");
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(box.clientWidth * dpr);
      const h = Math.round(box.clientHeight * dpr);
      if (w < 10 || h < 10) return;
      const token = ++layoutToken;
      try {
        const [buf, kids] = await Promise.all([
          ctx.invoke<ArrayBuffer>("disk_treemap", { nodeId: tmRoot, width: w, height: h, maxRects: Math.min(60000, Math.round((w * h) / 12)) }),
          ctx.invoke<{ items: NodeOut[] }>("disk_children", { nodeId: tmRoot, sort: "size", desc: true, offset: 0, limit: 300 }),
        ]);
        if (token !== layoutToken || !alive) return;
        labels = new Map(kids.items.map((k) => [k.id, k.name]));
        view.setSize(w, h);
        view.setRecs(parseRecs(buf));
        hover = -1;
        tip.hidden = true;
        paintMap();
      } catch (e) {
        ctx.toast(String(e), true);
      }
    };

    const renderCrumbs = async () => {
      const list = await ctx.invoke<NodeOut[]>("disk_ancestors", { nodeId: tmRoot });
      $("crumbs").innerHTML = list
        .map((n, i) => `<button class="dm-crumb${i === list.length - 1 ? " cur" : ""}" data-id="${n.id}">${esc(n.name)}</button>`)
        .join(`<span class="dm-crumb-sep">›</span>`);
      $("crumbs").querySelectorAll<HTMLElement>(".dm-crumb").forEach((b) => (b.onclick = () => zoom(Number(b.dataset.id))));
      ($("tm-up") as HTMLButtonElement).disabled = list.length <= 1;
      const cur = list[list.length - 1];
      $("crumbs").title = cur ? `${cur.name} — ${fmtBytes(cur.size)}` : "";
    };

    const zoom = async (id: number) => {
      tmRoot = id;
      await Promise.all([renderCrumbs(), layoutMap()]);
    };

    $("tm-up").onclick = async () => {
      const d = await node(tmRoot);
      if (d.parent !== null) await zoom(d.parent);
    };

    const selectId = async (id: number, revealInTree: boolean) => {
      try {
        selected = await node(id);
      } catch (e) {
        ctx.toast(String(e), true);
        return;
      }
      renderSelbar();
      if (revealInTree) await tree.reveal(selected.ancestors);
      else tree.select(id, false);
      markMap();
    };

    // Survol, info-bulle, clics.
    const canvas = $<HTMLCanvasElement>("tm-over");
    const tip = $("tip");
    const leafId = (i: number) => (view.recs ? view.recs.id[i] : -1);
    let tipToken = 0;
    canvas.addEventListener("mousemove", async (e) => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const i = view.hit((e.clientX - rect.left) * dpr, (e.clientY - rect.top) * dpr);
      const boxW = rect.width;
      tip.style.left = `${Math.min(e.clientX - rect.left + 14, boxW - 300)}px`;
      tip.style.top = `${e.clientY - rect.top + 16}px`;
      if (i === hover) return;
      hover = i;
      markMap();
      if (i < 0 || !view.recs) {
        tip.hidden = true;
        return;
      }
      const token = ++tipToken;
      const kind = view.recs.kind[i];
      try {
        const d = await node(leafId(i));
        if (token !== tipToken) return;
        const rootSize = (await node(tmRoot)).size || 1;
        const pct = (d.size / rootSize) * 100;
        const title = kind === KIND_REST ? `Petits éléments de « ${esc(d.name)} »` : esc(d.name);
        const what = kind === KIND_FILE ? esc(extDescription(exts.find((x) => x.id === d.ext)?.ext ?? "")) : kind === KIND_REST ? "trop petits pour être dessinés un par un" : `dossier · ${nf.format(d.files)} fichiers`;
        tip.innerHTML = `<b>${title}</b><span class="dm-tip-path">${esc(d.path)}</span>
          <span>${kind === KIND_REST ? "" : `<b>${fmtBytes(d.size)}</b> · ${fmtPct(pct)} · `}${what}</span>`;
        tip.hidden = false;
      } catch {
        tip.hidden = true;
      }
    });
    canvas.addEventListener("mouseleave", () => {
      hover = -1;
      tipToken++;
      tip.hidden = true;
      markMap();
    });
    canvas.addEventListener("click", () => {
      if (hover >= 0) void selectId(leafId(hover), true);
    });
    canvas.addEventListener("dblclick", () => {
      if (hover < 0 || !view.recs) return;
      const top = view.ancestorAt(hover, 1);
      if (top < 0) return;
      const k = view.recs.kind[top];
      if (k === KIND_DIR || k === KIND_DIR_LEAF) void zoom(view.recs.id[top]);
    });

    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    let lastSize = "";
    const ro = new ResizeObserver(() => {
      const box = $("map");
      const size = `${box.clientWidth}x${box.clientHeight}`;
      if (size === lastSize) return;
      lastSize = size;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => void layoutMap(), 160);
    });
    ro.observe($("map"));
    cleanups.push(() => ro.disconnect(), () => clearTimeout(resizeTimer));

    // Le thème peut changer pendant que la vue est ouverte.
    const mo = new MutationObserver(() => paintMap());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-mode", "class"] });
    cleanups.push(() => mo.disconnect());

    // --- Chargement ---
    const loadData = async () => {
      const [ex, top, root] = await Promise.all([
        ctx.invoke<ExtInfo[]>("disk_extensions"),
        ctx.invoke<Top>("disk_top", { limit: 10 }),
        ctx.invoke<Detail>("disk_node", { nodeId: 0 }),
      ]);
      exts = ex;
      colors = extColors(exts);
      tree.colors = colors;
      renderSummary(summary);
      renderExts();
      renderTop(top);
      return root;
    };

    const afterDelete = async (gone: Detail) => {
      details.clear();
      disks = await ctx.invoke<Disk[]>("list_disks").catch(() => disks);
      summary = await ctx.invoke<Summary>("disk_summary");
      const root = await loadData();
      await tree.reloadAll(root);
      if (gone.ancestors.includes(tmRoot)) tmRoot = gone.parent ?? 0;
      selected = null;
      if (gone.parent !== null) await selectId(gone.parent, true);
      else renderSelbar();
      await zoom(tmRoot);
    };

    try {
      const root = await loadData();
      await tree.setRoot(root);
      renderSelbar();
      await zoom(0);
    } catch (e) {
      main.innerHTML = `<p class="error">${esc(String(e))}</p>`;
    }
  };

  // Au retour sur la page : on reprend où on en était.
  try {
    const s = await ctx.invoke<Status>("disk_scan_status");
    if (s.running) showProgress();
    else if (s.ready) await showResults();
    else showPicker();
  } catch {
    showPicker();
  }

  return () => {
    alive = false;
    cleanupView();
  };
}

// ---------- Widgets ----------

function ring(pct: number, label: string): string {
  const deg = Math.round(pct * 3.6);
  return `<div class="ring" style="background:conic-gradient(var(--accent) ${deg}deg, var(--border) 0)"><div><b>${pct.toFixed(0)}%</b><span>${esc(label)}</span></div></div>`;
}

function diskBars(disks: Disk[]): string {
  return disks
    .map((d) => {
      const used = d.total - d.available;
      return `<div class="disk"><div class="row"><strong>${esc(d.mount)}</strong><span class="sub">${fmtBytes(d.available)} libres · ${fmtBytes(used)} / ${fmtBytes(d.total)}</span></div>${meter(d.total ? (used / d.total) * 100 : 0)}</div>`;
    })
    .join("");
}

const module: EssentialsModule = {
  id: "disk",
  name: "Carte du disque",
  description: "Carte détaillée de tes disques (comme WinDirStat) : dossiers, types de fichiers et gros fichiers, pour libérer de la place.",
  icon: "💽",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["systeme", "fichiers"],
  category: "fichiers",
  permissions: ["system.info", "fs.scan", "fs.manage", "fs.search", "apps.launch"],
  full: page,
  widgets: {
    small: async (el, ctx) => {
      const disks = await ctx.invoke<Disk[]>("list_disks");
      const d = disks[0];
      el.innerHTML = d ? ring(((d.total - d.available) / d.total) * 100, d.mount) : `<p class="muted">Aucun disque</p>`;
    },
    medium: async (el, ctx) => {
      const disks = await ctx.invoke<Disk[]>("list_disks");
      const last = ctx.storage.get<LastScan | null>("last", null);
      const max = last?.top[0]?.size || 1;
      el.innerHTML = `<div class="dm-widget">${diskBars(disks)}
        ${
          last && last.top.length
            ? `<div class="dm-w-title"><span>Plus gros dossiers de ${esc(last.root)}</span><span class="sub">${ago(last.at)}</span></div>
               ${last.top
                 .map((t) => `<div class="dm-w-row" title="${esc(t.path)}"><span class="ellipsis">${t.is_dir ? "📁" : "📄"} ${esc(t.name)}</span><b>${fmtBytes(t.size)}</b>
                   <span class="dm-w-bar" style="width:${((t.size / max) * 100).toFixed(1)}%"></span></div>`)
                 .join("")}`
            : `<button class="chip dm-w-go">Analyser un disque</button>`
        }</div>`;
      el.querySelector<HTMLElement>(".dm-w-go")?.addEventListener("click", () => ctx.openModule("disk"));
    },
  },
};

export default module;
