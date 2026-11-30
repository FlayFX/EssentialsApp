/**
 * Navigateur multi-vues : plusieurs pages web en grille, rafraîchies ensemble
 * (streams, tableaux de bord, suivi en temps réel…).
 *
 * Chaque case est une vraie webview native (via les commandes web_*) posée
 * exactement au-dessus de la case HTML correspondante, donc tous les sites
 * fonctionnent, y compris ceux qui refusent d'être intégrés en iframe.
 */

import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, modal } from "../../core/ui";

interface Cell { id: string; url: string; zoom: number }
interface Session { name: string; layout: string; cells: Cell[]; savedAt: number }

const LAYOUTS: Record<string, { label: string; count: number; css: string }> = {
  "1": { label: "1", count: 1, css: "grid-template: 1fr / 1fr" },
  "2h": { label: "2 ▥", count: 2, css: "grid-template: 1fr / 1fr 1fr" },
  "2v": { label: "2 ▤", count: 2, css: "grid-template: 1fr 1fr / 1fr" },
  "3": { label: "3", count: 3, css: "grid-template: 1fr / 1fr 1fr 1fr" },
  "1+2": { label: "1+2", count: 3, css: "grid-template: 1fr 1fr / 2fr 1fr; grid-template-areas: 'a b' 'a c'" },
  "4": { label: "4", count: 4, css: "grid-template: 1fr 1fr / 1fr 1fr" },
  "6": { label: "6", count: 6, css: "grid-template: 1fr 1fr / 1fr 1fr 1fr" },
  "9": { label: "9", count: 9, css: "grid-template: 1fr 1fr 1fr / 1fr 1fr 1fr" },
};

const LAYOUT_ORDER = ["1", "2h", "2v", "3", "1+2", "4", "6", "9"];

const REFRESH = [
  [0, "Jamais"], [15, "15 s"], [30, "30 s"], [60, "1 min"], [300, "5 min"], [900, "15 min"],
] as const;

/** Vues déjà créées (elles survivent quand on change de page, pour ne pas recharger les streams). */
const opened = new Set<string>();

const uid = () => Math.random().toString(36).slice(2, 10);

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function full(el: HTMLElement, ctx: ModuleContext) {
  let layout = ctx.storage.get<string>("layout", "4");
  let cells = ctx.storage.get<Cell[]>("cells", []);
  let refreshEvery = ctx.storage.get<number>("refresh", 0);
  let maximized: string | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let alive = true;

  const persist = () => {
    ctx.storage.set("layout", layout);
    ctx.storage.set("cells", cells);
    ctx.storage.set("refresh", refreshEvery);
  };

  const ensureCells = () => {
    const n = LAYOUTS[layout].count;
    while (cells.length < n) cells.push({ id: uid(), url: "", zoom: 1 });
  };

  /** Ids des cases visibles dans la disposition actuelle. */
  const visibleIds = () => cells.slice(0, LAYOUTS[layout].count).filter((c) => c.url).map((c) => c.id);
  const hiddenIds = () => cells.slice(LAYOUTS[layout].count).filter((c) => opened.has(c.id)).map((c) => c.id);

  el.classList.add("webgrid-page");
  el.innerHTML = `
    <div class="webgrid-bar">
      <div class="seg" id="layouts">${LAYOUT_ORDER.map((k) => [k, LAYOUTS[k]] as const)
        .map(([k, v]) => `<button class="chip" data-layout="${k}">${v.label}</button>`)
        .join("")}</div>
      <button class="btn small" id="reload-all">⟳ Tout actualiser</button>
      <label class="sub">Auto : <select class="input small" id="auto">${REFRESH.map(([s, l]) => `<option value="${s}">${l}</option>`).join("")}</select></label>
      <span class="grow"></span>
      <button class="btn secondary small" id="sessions">Sessions</button>
    </div>
    <div class="webgrid" id="grid"></div>`;

  const grid = el.querySelector<HTMLElement>("#grid")!;
  (el.querySelector("#auto") as HTMLSelectElement).value = String(refreshEvery);

  // ---------- Positionnement des vues natives ----------

  async function place() {
    if (!alive) return;
    for (const cell of cells.slice(0, LAYOUTS[layout].count)) {
      const body = grid.querySelector<HTMLElement>(`[data-cell="${cell.id}"] .wg-body`);
      if (!body || !cell.url) continue;
      const hidden = maximized !== null && maximized !== cell.id;
      const r = body.getBoundingClientRect();
      const args = { id: cell.id, x: r.left, y: r.top, width: r.width, height: r.height };
      try {
        if (!opened.has(cell.id)) {
          await ctx.invoke("web_open", { ...args, url: cell.url });
          opened.add(cell.id);
          if (cell.zoom !== 1) await ctx.invoke("web_zoom", { id: cell.id, zoom: cell.zoom });
        } else {
          await ctx.invoke("web_bounds", args);
        }
        await ctx.invoke("web_visible", { ids: [cell.id], visible: !hidden });
      } catch (e) {
        ctx.toast(String(e), true);
      }
    }
    const extra = hiddenIds();
    if (extra.length) await ctx.invoke("web_visible", { ids: extra, visible: false });
  }

  let pending = 0;
  const schedule = () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => void place());
  };

  // ---------- Rendu de la grille ----------

  function draw() {
    ensureCells();
    el.querySelectorAll<HTMLElement>("[data-layout]").forEach((b) => b.classList.toggle("active", b.dataset.layout === layout));
    const def = LAYOUTS[layout];
    grid.setAttribute("style", maximized ? "grid-template: 1fr / 1fr" : def.css);
    const areas = ["a", "b", "c"];
    grid.innerHTML = cells
      .slice(0, def.count)
      .map((c, i) => {
        const hidden = maximized !== null && maximized !== c.id;
        const area = layout === "1+2" && !maximized ? `grid-area:${areas[i]}` : "";
        return `<div class="wg-cell ${hidden ? "hidden" : ""}" data-cell="${c.id}" style="${area}">
          <form class="wg-head">
            <input class="input small" name="url" value="${esc(c.url)}" placeholder="Adresse ou recherche…" />
            <button type="button" class="icon-btn" data-act="reload" title="Actualiser">⟳</button>
            <button type="button" class="icon-btn" data-act="zoom-" title="Dézoomer">−</button>
            <button type="button" class="icon-btn" data-act="zoom+" title="Zoomer">+</button>
            <button type="button" class="icon-btn" data-act="max" title="${maximized ? "Revenir à la grille" : "Agrandir"}">${maximized ? "⤡" : "⤢"}</button>
            <button type="button" class="icon-btn" data-act="clear" title="Vider la case">×</button>
          </form>
          <div class="wg-body">${c.url ? `<span class="muted">${esc(host(c.url))}</span>` : `<div class="wg-empty">
            <p>Entre une adresse ci-dessus</p>
            <div class="wg-suggest">${["twitch.tv", "youtube.com", "kick.com", "tradingview.com", "news.google.com"]
              .map((s) => `<button type="button" class="chip" data-suggest="${s}">${s}</button>`)
              .join("")}</div></div>`}</div>
        </div>`;
      })
      .join("");

    grid.querySelectorAll<HTMLElement>(".wg-cell").forEach((cellEl) => {
      const cell = cells.find((c) => c.id === cellEl.dataset.cell)!;
      const go = async (url: string) => {
        if (!url.trim()) return;
        try {
          if (opened.has(cell.id)) {
            const r = cellEl.querySelector(".wg-body")!.getBoundingClientRect();
            cell.url = await ctx.invoke<string>("web_open", { id: cell.id, url, x: r.left, y: r.top, width: r.width, height: r.height });
          } else {
            cell.url = url;
          }
          persist();
          draw();
        } catch (e) {
          ctx.toast(String(e), true);
        }
      };
      cellEl.querySelector<HTMLFormElement>(".wg-head")!.onsubmit = (e) => {
        e.preventDefault();
        go((cellEl.querySelector("input") as HTMLInputElement).value);
      };
      cellEl.querySelectorAll<HTMLElement>("[data-suggest]").forEach((b) => (b.onclick = () => go(b.dataset.suggest!)));
      cellEl.querySelectorAll<HTMLElement>("[data-act]").forEach((b) => {
        b.onclick = async () => {
          switch (b.dataset.act) {
            case "reload":
              await ctx.invoke("web_reload", { ids: [cell.id] });
              break;
            case "zoom-":
            case "zoom+":
              cell.zoom = Math.round(Math.max(0.3, Math.min(2.5, cell.zoom + (b.dataset.act === "zoom+" ? 0.1 : -0.1))) * 10) / 10;
              await ctx.invoke("web_zoom", { id: cell.id, zoom: cell.zoom });
              persist();
              break;
            case "max":
              maximized = maximized ? null : cell.id;
              draw();
              break;
            case "clear":
              await ctx.invoke("web_close", { ids: [cell.id] });
              opened.delete(cell.id);
              cell.url = "";
              persist();
              draw();
              break;
          }
        };
      });
    });
    schedule();
  }

  // ---------- Barre d'outils ----------

  el.querySelectorAll<HTMLElement>("[data-layout]").forEach((b) => {
    b.onclick = () => {
      layout = b.dataset.layout!;
      maximized = null;
      persist();
      draw();
    };
  });

  const reloadAll = () => ctx.invoke("web_reload", { ids: visibleIds() }).catch(() => {});
  el.querySelector<HTMLElement>("#reload-all")!.onclick = reloadAll;

  const setTimer = () => {
    clearInterval(timer);
    if (refreshEvery > 0) timer = setInterval(reloadAll, refreshEvery * 1000);
  };
  el.querySelector<HTMLSelectElement>("#auto")!.onchange = (e) => {
    refreshEvery = Number((e.target as HTMLSelectElement).value);
    persist();
    setTimer();
  };
  setTimer();

  // Sessions : ensembles de pages enregistrés (ex. « 4 streams », « Bourse »).
  el.querySelector<HTMLElement>("#sessions")!.onclick = async () => {
    // Les vues natives passeraient au-dessus de la fenêtre : on les masque le temps du choix.
    await ctx.invoke("web_visible", { ids: visibleIds(), visible: false });
    const sessions = ctx.storage.get<Session[]>("sessions", []);
    const { el: body, close } = modal(
      "Sessions",
      `<form class="row" id="save-form"><input class="input grow" name="name" placeholder="Nom de la session (ex : Streams du soir)" maxlength="40" />
        <button class="btn">Enregistrer l'actuelle</button></form>
      <div class="mt">${sessions.length ? sessions
        .map((s, i) => `<div class="slot-row"><div class="grow"><strong>${esc(s.name)}</strong>
          <div class="sub">${s.cells.filter((c) => c.url).map((c) => esc(host(c.url))).join(" · ")}</div></div>
          <button class="chip" data-load="${i}">Ouvrir</button><button class="chip danger" data-del="${i}">Supprimer</button></div>`)
        .join("") : `<p class="muted">Aucune session enregistrée.</p>`}</div>`,
    );
    const observer = new MutationObserver(() => {
      if (!body.isConnected) {
        observer.disconnect();
        schedule();
      }
    });
    observer.observe(document.body, { childList: true });
    body.querySelector<HTMLFormElement>("#save-form")!.onsubmit = (e) => {
      e.preventDefault();
      const name = ((e.currentTarget as HTMLFormElement).elements.namedItem("name") as HTMLInputElement).value.trim() || `Session ${sessions.length + 1}`;
      sessions.push({ name, layout, cells: structuredClone(cells.slice(0, LAYOUTS[layout].count)), savedAt: Date.now() });
      ctx.storage.set("sessions", sessions);
      ctx.toast(`Session « ${name} » enregistrée`);
      close();
    };
    body.querySelectorAll<HTMLElement>("[data-load]").forEach((b) => {
      b.onclick = async () => {
        const s = sessions[Number(b.dataset.load)];
        await ctx.invoke("web_close", { ids: [...opened] });
        opened.clear();
        layout = s.layout;
        cells = s.cells.map((c) => ({ ...c, id: uid() }));
        maximized = null;
        persist();
        close();
        draw();
      };
    });
    body.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => {
      b.onclick = () => {
        sessions.splice(Number(b.dataset.del), 1);
        ctx.storage.set("sessions", sessions);
        close();
      };
    });
  };

  // ---------- Suivi de la taille ----------

  const ro = new ResizeObserver(schedule);
  ro.observe(grid);
  window.addEventListener("resize", schedule);

  draw();

  return () => {
    alive = false;
    clearInterval(timer);
    ro.disconnect();
    window.removeEventListener("resize", schedule);
    // On masque sans fermer : les pages continuent (son des streams compris) et reviennent instantanément.
    ctx.invoke("web_visible", { ids: [...opened], visible: false }).catch(() => {});
    el.classList.remove("webgrid-page");
  };
}

const module: EssentialsModule = {
  id: "web-grid",
  name: "Multi-vues web",
  description: "Plusieurs pages web en grille (1 à 9), actualisées ensemble ou automatiquement. Idéal pour suivre plusieurs streams ou tableaux de bord.",
  icon: "🌐",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["navigateur"],
  category: "web",
  permissions: ["web"],
  full,
};

export default module;
