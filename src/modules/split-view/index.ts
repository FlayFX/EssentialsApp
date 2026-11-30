/**
 * Écran partagé : affiche 2 à 4 modules côte à côte (ex. Discord à gauche,
 * une page web à droite). Les séparateurs se déplacent à la souris.
 */

import { createContext, getModule, installedModules } from "../../core/registry";
import type { Cleanup, EssentialsModule, ModuleContext } from "../../core/types";
import { esc } from "../../core/ui";
import { mountWebPane } from "../../shared/webpane";

type Layout = "2h" | "2v" | "3" | "4";
interface PaneConf { module: string; url?: string }
interface Conf { layout: Layout; panes: PaneConf[]; ratio: number }

const LAYOUTS: Record<Layout, { label: string; count: number }> = {
  "2h": { label: "◧ 2 côte à côte", count: 2 },
  "2v": { label: "⬒ 2 superposés", count: 2 },
  "3": { label: "▥ 3 colonnes", count: 3 },
  "4": { label: "⊞ 4", count: 4 },
};
const WEB = "__web__";

function full(el: HTMLElement, ctx: ModuleContext) {
  const conf = ctx.storage.get<Conf>(`conf.${ctx.instanceId}`, {
    layout: "2h",
    ratio: 0.5,
    panes: [{ module: "discord" }, { module: WEB, url: "https://www.google.com" }],
  });
  const save = () => ctx.storage.set(`conf.${ctx.instanceId}`, conf);
  const cleanups: (() => void)[] = [];
  const stopAll = () => cleanups.splice(0).forEach((c) => c());

  const choices = () => installedModules().filter((m) => m.full && m.id !== "split-view");

  function paneOptions(current: string) {
    return `<option value="">— Choisir —</option><option value="${WEB}" ${current === WEB ? "selected" : ""}>🌐 Page web…</option>
      ${choices().map((m) => `<option value="${m.id}" ${m.id === current ? "selected" : ""}>${esc(m.icon)} ${esc(m.name)}</option>`).join("")}`;
  }

  function mountPane(body: HTMLElement, p: PaneConf, index: number) {
    body.innerHTML = "";
    if (p.module === WEB) {
      body.innerHTML = `<form class="split-url"><input class="input small" value="${esc(p.url ?? "")}" placeholder="Adresse ou recherche…" /></form><div class="split-web"></div>`;
      const pane = mountWebPane(body.querySelector<HTMLElement>(".split-web")!, ctx, {
        id: `split-${ctx.instanceId}-${index}`,
        url: p.url || "https://www.google.com",
      });
      body.querySelector<HTMLFormElement>("form")!.onsubmit = (e) => {
        e.preventDefault();
        p.url = (body.querySelector("input") as HTMLInputElement).value.trim();
        save();
        pane.navigate(p.url).catch((err) => ctx.toast(String(err), true));
      };
      cleanups.push(() => pane.detach());
      return;
    }
    const m: EssentialsModule | undefined = getModule(p.module);
    if (!m?.full) {
      body.innerHTML = `<div class="split-empty muted">Choisis ce que tu veux afficher ici avec le menu ci-dessus.</div>`;
      return;
    }
    Promise.resolve(m.full(body, createContext(m, "full", ctx.appId, `split-${index}`)))
      .then((c: Cleanup) => typeof c === "function" && cleanups.push(c))
      .catch((e) => (body.innerHTML = `<p class="error">${esc(String(e))}</p>`));
  }

  function draw() {
    stopAll();
    const n = LAYOUTS[conf.layout].count;
    while (conf.panes.length < n) conf.panes.push({ module: "" });
    const r = Math.max(0.15, Math.min(0.85, conf.ratio));
    const tpl =
      conf.layout === "2h" ? `grid-template-columns:${r}fr 6px ${1 - r}fr`
      : conf.layout === "2v" ? `grid-template-rows:${r}fr 6px ${1 - r}fr`
      : conf.layout === "3" ? "grid-template-columns:1fr 1fr 1fr"
      : "grid-template:1fr 1fr / 1fr 1fr";
    const resizable = conf.layout === "2h" || conf.layout === "2v";

    el.classList.add("split-page");
    el.innerHTML = `<div class="split-bar">${(["2h", "2v", "3", "4"] as Layout[])
      .map((k) => `<button class="chip ${k === conf.layout ? "active" : ""}" data-layout="${k}">${LAYOUTS[k].label}</button>`).join("")}
      <button class="chip" id="swap" title="Inverser">⇄ Inverser</button></div>
      <div class="split ${conf.layout}" style="${tpl}">
        ${conf.panes.slice(0, n).map((p, i) => `
          ${resizable && i === 1 ? `<div class="split-divider ${conf.layout === "2v" ? "v2" : "h2"}"></div>` : ""}
          <section class="split-pane" data-i="${i}">
            <header><select class="input small" data-pick="${i}">${paneOptions(p.module)}</select></header>
            <div class="split-body"></div>
          </section>`).join("")}
      </div>`;

    el.querySelectorAll<HTMLElement>("[data-layout]").forEach((b) => (b.onclick = () => ((conf.layout = b.dataset.layout as Layout), save(), draw())));
    el.querySelector<HTMLElement>("#swap")!.onclick = () => {
      conf.panes = [...conf.panes.slice(0, n).reverse(), ...conf.panes.slice(n)];
      save();
      draw();
    };
    el.querySelectorAll<HTMLSelectElement>("[data-pick]").forEach((s) => {
      s.onchange = () => {
        conf.panes[Number(s.dataset.pick)] = { module: s.value, url: s.value === WEB ? "https://www.google.com" : undefined };
        save();
        draw();
      };
    });
    el.querySelectorAll<HTMLElement>(".split-pane").forEach((pane) => {
      const i = Number(pane.dataset.i);
      mountPane(pane.querySelector<HTMLElement>(".split-body")!, conf.panes[i], i);
    });

    // Séparateur déplaçable.
    const divider = el.querySelector<HTMLElement>(".split-divider");
    const split = el.querySelector<HTMLElement>(".split")!;
    if (divider) {
      divider.onpointerdown = (e) => {
        divider.setPointerCapture(e.pointerId);
        split.classList.add("dragging");
        const rect = split.getBoundingClientRect();
        divider.onpointermove = (ev) => {
          conf.ratio = conf.layout === "2h" ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height;
          const q = Math.max(0.15, Math.min(0.85, conf.ratio));
          split.style.cssText = conf.layout === "2h" ? `grid-template-columns:${q}fr 6px ${1 - q}fr` : `grid-template-rows:${q}fr 6px ${1 - q}fr`;
        };
        divider.onpointerup = () => {
          divider.onpointermove = null;
          split.classList.remove("dragging");
          save();
        };
      };
    }
  }

  draw();
  return () => {
    stopAll();
    el.classList.remove("split-page");
  };
}

const module: EssentialsModule = {
  id: "split-view",
  name: "Écran partagé",
  description: "Affiche 2 à 4 apps ou pages web côte à côte, par exemple Discord à gauche et le navigateur à droite.",
  icon: "◧",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["split"],
  category: "productivité",
  permissions: ["web"],
  full,
};

export default module;
