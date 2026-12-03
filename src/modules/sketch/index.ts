import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, modal } from "../../core/ui";
import { icon } from "../../core/icons";
import { showMenu } from "../../shared/filegrid";
import { renderEditor, COLORS, DEFAULT_PREFS } from "./editor";
import { Board, type Style } from "./engine";
import { INK, newDrawing, newPage, type Bg, type Drawing } from "./model";
import { SCRATCH_ID, ago, drawingStore, newId, requestOpen, takePending, type DrawingMeta, type DrawingStore } from "./store";
import "./style.css";

/**
 * Dessin : un tableau infini pour les brouillons, schémas et explications,
 * pensé pour la souris comme pour le stylet (pression, inclinaison, bout
 * gomme). « Mes dessins » liste les documents ; l'Accueil a un brouillon
 * rapide et la miniature du dernier dessin.
 */

type Sort = "updated" | "name" | "created";

function homeSkeleton(): string {
  return `<div class="sk-grid" aria-busy="true" aria-label="Chargement de tes dessins">${Array.from({ length: 6 }, () => `<div class="sk-card sk-skel"><div class="sk-thumb"></div><div class="sk-skel-line"></div><div class="sk-skel-line short"></div></div>`).join("")}</div>`;
}

function renderHome(el: HTMLElement, ctx: ModuleContext, store: DrawingStore, open: (id: string) => void, create: (bg?: Bg) => void): () => void {
  let sort = ctx.storage.get<Sort>("sort", "updated");
  let list: DrawingMeta[] | null = null;
  let error = "";
  let alive = true;

  el.innerHTML = `<div class="sk-home">
    <header class="sk-home-head">
      <div class="sk-home-title"><h1>Mes dessins</h1><p class="sk-home-count mono"></p></div>
      <span class="grow"></span>
      <div class="sk-seg" role="group" aria-label="Trier">
        ${([["updated", "Récents"], ["name", "Nom"], ["created", "Création"]] as [Sort, string][]).map(([v, t]) => `<button data-sort="${v}" class="${sort === v ? "on" : ""}" aria-pressed="${sort === v}">${t}</button>`).join("")}
      </div>
      <button class="sk-pill sk-primary" data-new>${icon("plus", 16)}<span>Nouveau dessin</span></button>
    </header>
    <div class="sk-home-body">${homeSkeleton()}</div>
  </div>`;
  const body = el.querySelector<HTMLElement>(".sk-home-body")!;
  const count = el.querySelector<HTMLElement>(".sk-home-count")!;
  el.querySelector<HTMLElement>("[data-new]")!.onclick = () => create();
  el.querySelectorAll<HTMLElement>("[data-sort]").forEach((b) => (b.onclick = () => {
    sort = b.dataset.sort as Sort;
    ctx.storage.set("sort", sort);
    el.querySelectorAll<HTMLElement>("[data-sort]").forEach((x) => (x.classList.toggle("on", x === b), x.setAttribute("aria-pressed", String(x === b))));
    draw();
  }));

  const sorted = () => {
    const l = [...(list ?? [])];
    if (sort === "name") l.sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
    else if (sort === "created") l.sort((a, b) => b.created - a.created);
    else l.sort((a, b) => b.updated - a.updated);
    return l;
  };

  function draw() {
    if (error) {
      count.textContent = "";
      body.innerHTML = `<div class="sk-state sk-tile">
        <span class="sk-state-ico danger">${icon("close", 26)}</span>
        <strong>Impossible de lire tes dessins</strong>
        <span>${esc(error)}</span>
        <button class="sk-pill" data-retry>${icon("refresh", 16)}Réessayer</button>
      </div>`;
      body.querySelector<HTMLElement>("[data-retry]")!.onclick = () => ((error = ""), (body.innerHTML = homeSkeleton()), void load());
      return;
    }
    if (!list) return;
    count.textContent = list.length ? `${list.length} dessin${list.length > 1 ? "s" : ""} · enregistrés sur ce PC` : "";
    if (!list.length) {
      body.innerHTML = `<div class="sk-state sk-welcome sk-tile">
        <span class="sk-state-ico">${icon("dessin", 30)}</span>
        <strong>Ton premier dessin t'attend</strong>
        <span>Brouillons, schémas, tableau pour expliquer… Tout s'enregistre tout seul, au fil de tes traits.</span>
        <div class="sk-state-actions">
          <button class="sk-pill sk-primary" data-bg="grid">${icon("plus", 16)}Feuille quadrillée</button>
          <button class="sk-pill" data-bg="blank">Page vierge</button>
          <button class="sk-pill" data-bg="chalk">Tableau noir</button>
        </div>
        <ul class="sk-tips">
          <li>${icon("sk-pen", 18)}<span><b>Stylet</b> la pression et l'inclinaison font varier le trait, le bout gomme efface.</span></li>
          <li>${icon("sk-hand", 18)}<span><b>Tactile</b> deux doigts pour zoomer et te déplacer.</span></li>
          <li>${icon("sk-select", 18)}<span><b>Souris</b> Espace + glisser pour te déplacer, Ctrl + molette pour zoomer.</span></li>
        </ul>
      </div>`;
      body.querySelectorAll<HTMLElement>("[data-bg]").forEach((b) => (b.onclick = () => create(b.dataset.bg as Bg)));
      return;
    }
    body.innerHTML = `<div class="sk-grid">
      <button class="sk-card sk-card-new" data-new-card aria-label="Nouveau dessin"><span class="sk-thumb">${icon("plus", 28)}</span><span class="sk-card-name">Nouveau dessin</span><span class="sk-card-meta">Feuille quadrillée</span></button>
      ${sorted().map((d) => `<article class="sk-card" data-id="${esc(d.id)}">
        <button class="sk-card-open" data-open="${esc(d.id)}" aria-label="Ouvrir ${esc(d.name)}">
          <span class="sk-thumb">${d.thumb ? `<img src="${esc(d.thumb)}" alt="" loading="lazy" draggable="false">` : icon("dessin", 26)}</span>
          <span class="sk-card-name">${esc(d.name)}</span>
          <span class="sk-card-meta mono">${esc(ago(d.updated))} · ${d.pages} page${d.pages > 1 ? "s" : ""}</span>
        </button>
        <button class="sk-card-more" data-more="${esc(d.id)}" aria-haspopup="menu" title="Options" aria-label="Options de ${esc(d.name)}">${icon("more", 18)}</button>
      </article>`).join("")}
    </div>`;
    body.querySelector<HTMLElement>("[data-new-card]")!.onclick = () => create();
    body.querySelectorAll<HTMLElement>("[data-open]").forEach((b) => (b.onclick = () => open(b.dataset.open!)));
    const menu = (id: string, x: number, y: number) => {
      const d = list!.find((m) => m.id === id);
      if (!d) return;
      showMenu(x, y, [
        ["Ouvrir", () => open(id)],
        ["Renommer…", () => rename(d)],
        ["Dupliquer", () => store.duplicate(id, `${d.name} (copie)`).then(load).catch((e) => ctx.toast(String(e), true))],
        "-",
        ["Supprimer", () => {
          if (!confirm(`Supprimer « ${d.name} » ? Tu ne pourras pas le récupérer.`)) return;
          store.remove(id).then(() => (ctx.toast("Dessin supprimé"), load())).catch((e) => ctx.toast(String(e), true));
        }],
      ]);
    };
    body.querySelectorAll<HTMLElement>("[data-more]").forEach((b) => (b.onclick = () => {
      const r = b.getBoundingClientRect();
      menu(b.dataset.more!, r.right - 180, r.bottom + 6);
    }));
    body.querySelectorAll<HTMLElement>(".sk-card[data-id]").forEach((c) => (c.oncontextmenu = (e) => (e.preventDefault(), menu(c.dataset.id!, e.clientX, e.clientY))));
  }

  function rename(d: DrawingMeta) {
    const m = modal("Renommer le dessin", `<form class="sk-rename"><label class="sr-only" for="sk-rn">Nom</label><input id="sk-rn" class="input" maxlength="120" value="${esc(d.name)}"><div class="sk-rename-actions"><button type="button" class="sk-pill" data-close>Annuler</button><button class="sk-pill sk-primary">Renommer</button></div></form>`);
    const input = m.el.querySelector<HTMLInputElement>("input")!;
    input.select();
    m.el.querySelector("form")!.onsubmit = (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return input.focus();
      m.close();
      store.rename(d.id, name).then(load).catch((err) => ctx.toast(String(err), true));
    };
  }

  async function load() {
    try {
      const l = await store.list();
      if (!alive) return;
      list = l;
      error = "";
    } catch (e) {
      if (!alive) return;
      error = String(e);
    }
    draw();
  }
  void load();
  return () => {
    alive = false;
  };
}

function full(el: HTMLElement, ctx: ModuleContext) {
  el.classList.add("sk-app");
  const store = drawingStore(ctx);
  let cleanup: (() => void) | null = null;
  let token = 0;
  const swap = (fn: () => () => void) => {
    cleanup?.();
    cleanup = null;
    cleanup = fn();
  };
  const home = () => {
    token++;
    swap(() => renderHome(el, ctx, store, openDoc, createDoc));
  };
  const showEditor = (d: Drawing) => swap(() => renderEditor(el, ctx, d, store, home));
  async function openDoc(id: string) {
    const t = ++token;
    cleanup?.();
    cleanup = null;
    el.innerHTML = `<div class="sk-state sk-loading sk-tile" aria-busy="true"><span class="sk-spinner" aria-hidden="true"></span><strong>Ouverture du dessin…</strong></div>`;
    try {
      let d = await store.load(id);
      if (!d && id === SCRATCH_ID) d = scratchDoc();
      if (t !== token) return;
      if (!d) throw new Error("Ce dessin n'existe plus.");
      showEditor(d);
    } catch (e) {
      if (t !== token) return;
      el.innerHTML = `<div class="sk-state sk-tile"><span class="sk-state-ico danger">${icon("close", 26)}</span><strong>Impossible d'ouvrir ce dessin</strong><span>${esc(String(e))}</span><button class="sk-pill" data-back>${icon("chevl", 16)}Mes dessins</button></div>`;
      el.querySelector<HTMLElement>("[data-back]")!.onclick = home;
    }
  }
  async function createDoc(bg?: Bg) {
    const t = ++token;
    const d = newDrawing(`Dessin du ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`, bg ?? ctx.storage.get<Bg>("bg", "grid"));
    d.id = newId();
    try {
      await store.save(d);
    } catch (e) {
      ctx.toast(`Impossible de créer le dessin : ${String(e)}`, true);
      return;
    }
    if (t === token) showEditor(d);
  }
  const p = takePending();
  if (p === "new") void createDoc();
  else if (p && p !== "home") void openDoc(p);
  else home();
  return () => {
    token++;
    cleanup?.();
  };
}

function scratchDoc(): Drawing {
  const d = newDrawing("Brouillon", "blank");
  d.id = SCRATCH_ID;
  d.pages = [newPage("blank")];
  return d;
}

// ---------- Widgets ----------

/** Brouillon rapide sur l'Accueil : stylo, gomme, effacer, ouvrir en grand. */
function scratchWidget(el: HTMLElement, ctx: ModuleContext) {
  const store = drawingStore(ctx);
  const st: Style = {
    color: ctx.storage.get("w.color", INK), markerColor: "#FFD84D", opacity: 1, sizes: { pen: 4, pencil: 3, marker: 18, shape: 3, eraser: 28, text: 24 },
    dash: false, fill: false, shape: "rect", bold: false, eraser: "object", noteColor: "#FFE58A",
  };
  const prefs = { ...DEFAULT_PREFS, ...ctx.storage.get("prefs", {}), recognize: false };
  const SW = COLORS.filter(([c]) => [INK, "#E0234F", "#2557C7", "#34A853"].includes(c));
  el.innerHTML = `<div class="sk-w">
    <div class="sk-w-canvas"><span class="sk-w-empty" hidden>Griffonne une idée ici</span></div>
    <div class="sk-w-bar">
      <div class="sk-seg sm" role="group" aria-label="Outil">
        <button data-wt="pen" class="on" aria-pressed="true" title="Stylo" aria-label="Stylo">${icon("sk-pen", 16)}</button>
        <button data-wt="eraser" aria-pressed="false" title="Gomme" aria-label="Gomme">${icon("sk-eraser", 16)}</button>
      </div>
      <div class="sk-w-colors" role="group" aria-label="Couleur"></div>
      <span class="grow"></span>
      <button class="sk-icon sm" data-wa="undo" title="Annuler" aria-label="Annuler">${icon("undo", 16)}</button>
      <button class="sk-icon sm" data-wa="clear" title="Tout effacer" aria-label="Tout effacer">${icon("trash", 16)}</button>
      <button class="sk-pill sm" data-wa="open" title="Ouvrir en grand dans Dessin">${icon("fit", 15)}<span>Ouvrir en grand</span></button>
    </div>
  </div>`;
  const host = el.querySelector<HTMLElement>(".sk-w-canvas")!;
  const empty = el.querySelector<HTMLElement>(".sk-w-empty")!;
  let doc: Drawing = scratchDoc();
  let timer = 0;
  let saving = false;
  let pending = false;
  const save = () => {
    pending = true;
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      pending = false;
      saving = true;
      try {
        await store.save(doc);
      } catch (e) {
        ctx.toast(`Brouillon non enregistré : ${String(e)}`, true);
      } finally {
        saving = false;
      }
    }, 800);
  };
  const board = new Board(host, {
    mini: true,
    style: () => st,
    prefs: () => prefs,
    onChange: () => {
      empty.hidden = doc.pages[0].items.length > 0;
      save();
    },
  });
  board.setTool("pen");
  board.setPage(doc.pages[0]);
  empty.hidden = false;

  const colors = el.querySelector<HTMLElement>(".sk-w-colors")!;
  const drawColors = () => {
    colors.innerHTML = SW.map(([c, n]) => `<button class="sk-sw sm ${st.color === c ? "on" : ""} ${c === INK ? "ink" : ""}" data-c="${c}" title="${esc(n)}" aria-label="${esc(n)}" aria-pressed="${st.color === c}" style="--sw:${c === INK ? board.inkColor() : c}"><i></i></button>`).join("");
    colors.querySelectorAll<HTMLElement>("[data-c]").forEach((b) => (b.onclick = () => {
      st.color = b.dataset.c!;
      ctx.storage.set("w.color", st.color);
      setTool("pen");
      drawColors();
    }));
  };
  const setTool = (t: "pen" | "eraser") => {
    board.setTool(t);
    el.querySelectorAll<HTMLElement>("[data-wt]").forEach((b) => (b.classList.toggle("on", b.dataset.wt === t), b.setAttribute("aria-pressed", String(b.dataset.wt === t))));
  };
  el.querySelectorAll<HTMLElement>("[data-wt]").forEach((b) => (b.onclick = () => setTool(b.dataset.wt as "pen" | "eraser")));
  el.querySelector<HTMLElement>("[data-wa='undo']")!.onclick = () => board.undo();
  el.querySelector<HTMLElement>("[data-wa='clear']")!.onclick = () => {
    if (!doc.pages[0].items.length) return;
    board.clear();
    ctx.toast("Brouillon effacé. Annuler le récupère.");
  };
  el.querySelector<HTMLElement>("[data-wa='open']")!.onclick = async () => {
    clearTimeout(timer);
    if (pending) await store.save(doc).catch(() => {});
    requestOpen(SCRATCH_ID);
    ctx.openModule("sketch");
  };

  const load = async () => {
    try {
      const d = await store.load(SCRATCH_ID);
      if (d) {
        doc = d;
        board.setPage(doc.pages[0]);
      }
    } catch {
      /* pas encore de brouillon */
    }
    empty.hidden = doc.pages[0].items.length > 0;
    drawColors();
  };
  void load();
  drawColors();
  const onSaved = (e: Event) => {
    if ((e as CustomEvent).detail === SCRATCH_ID && !saving && !pending) void load();
  };
  window.addEventListener("sketch-saved", onSaved);
  return () => {
    window.removeEventListener("sketch-saved", onSaved);
    if (pending) {
      clearTimeout(timer);
      void store.save(doc).catch(() => {});
    }
    board.destroy();
  };
}

/** Petit widget : miniature du dernier dessin. */
function lastWidget(el: HTMLElement, ctx: ModuleContext) {
  const store = drawingStore(ctx);
  let alive = true;
  const draw = async () => {
    let last: DrawingMeta | undefined;
    try {
      last = (await store.list()).sort((a, b) => b.updated - a.updated)[0];
    } catch (e) {
      if (!alive) return;
      el.innerHTML = `<div class="sk-wl-state"><strong>Dessins indisponibles</strong><span>${esc(String(e))}</span></div>`;
      return;
    }
    if (!alive) return;
    if (!last) {
      el.innerHTML = `<div class="sk-wl-state"><span class="sk-state-ico sm">${icon("dessin", 20)}</span><strong>Aucun dessin</strong><button class="sk-pill sm sk-primary" data-new>${icon("plus", 14)}Nouveau</button></div>`;
      el.querySelector<HTMLElement>("[data-new]")!.onclick = () => (requestOpen("new"), ctx.openModule("sketch"));
      return;
    }
    const d = last;
    el.innerHTML = `<button class="sk-wl" title="Ouvrir ${esc(d.name)}">
      <span class="sk-wl-img">${d.thumb ? `<img src="${esc(d.thumb)}" alt="" draggable="false">` : ""}</span>
      <span class="sk-wl-info"><b>${esc(d.name)}</b><span class="mono">${esc(ago(d.updated))}</span></span>
    </button>`;
    el.querySelector<HTMLElement>(".sk-wl")!.onclick = () => (requestOpen(d.id), ctx.openModule("sketch"));
  };
  el.innerHTML = `<div class="sk-wl-state" aria-busy="true"><span class="sk-spinner" aria-hidden="true"></span></div>`;
  void draw();
  let t = 0;
  const onSaved = () => (clearTimeout(t), (t = window.setTimeout(draw, 1500)));
  window.addEventListener("sketch-saved", onSaved);
  return () => {
    alive = false;
    clearTimeout(t);
    window.removeEventListener("sketch-saved", onSaved);
  };
}

const module: EssentialsModule = {
  id: "sketch",
  name: "Dessin",
  description: "Un tableau infini pour tes brouillons, schémas et explications, à la souris ou au stylet (pression, inclinaison, gomme).",
  icon: "✏️",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["dessin"],
  category: "productivité",
  permissions: ["drawings", "media", "fs.dialog"],
  full,
  widgets: {
    small: lastWidget,
    medium: scratchWidget,
  },
};

export default module;
