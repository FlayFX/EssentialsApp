/**
 * Disposition visuelle des fenêtres d'un setup : chaque écran est dessiné,
 * chaque app est un rectangle à glisser et redimensionner (aimanté aux bords,
 * au centre et aux autres fenêtres). On peut aussi reprendre la disposition
 * actuelle de son PC, ou partir d'un modèle (50/50, 60/40, 3 colonnes…).
 * Le résultat est enregistré dans l'étape : placement « custom:x,y,l,h ».
 */
import type { ModuleContext } from "../../core/types";
import { esc, modal } from "../../core/ui";
import { icon } from "../../core/icons";
import { type Monitor, type MoodStep, stepTitle, zoneRect } from "../../shared/moods";

type Rect = [number, number, number, number];
interface Win { i: number; monitor: number; rect: Rect | null }

const GRID = 1 / 48;
const MAGNET = 0.015;
const MIN = 0.08;
const r4 = (v: number) => Math.round(v * 10000) / 10000;
export const customPlacement = ([x, y, w, h]: Rect) => `custom:${r4(x)},${r4(y)},${r4(w)},${r4(h)}`;

/** Le placement correspond-il exactement à une zone toute faite ? */
const NAMED: [string, Rect][] = [
  ["maximize", [0, 0, 1, 1]], ["left", [0, 0, 0.5, 1]], ["right", [0.5, 0, 0.5, 1]], ["top", [0, 0, 1, 0.5]], ["bottom", [0, 0.5, 1, 0.5]],
  ["top-left", [0, 0, 0.5, 0.5]], ["top-right", [0.5, 0, 0.5, 0.5]], ["bottom-left", [0, 0.5, 0.5, 0.5]], ["bottom-right", [0.5, 0.5, 0.5, 0.5]],
];
const toPlacement = (r: Rect) => NAMED.find(([, n]) => n.every((v, k) => Math.abs(v - r[k]) < 0.004))?.[0] ?? customPlacement(r);

const PRESETS: { id: string; label: string; rects: Rect[] }[] = [
  { id: "full", label: "Plein écran", rects: [[0, 0, 1, 1]] },
  { id: "50", label: "50 / 50", rects: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]] },
  { id: "60", label: "60 / 40", rects: [[0, 0, 0.6, 1], [0.6, 0, 0.4, 1]] },
  { id: "70", label: "70 / 30", rects: [[0, 0, 0.7, 1], [0.7, 0, 0.3, 1]] },
  { id: "3c", label: "3 colonnes", rects: [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]] },
  { id: "1+2", label: "1 grand + 2", rects: [[0, 0, 0.6, 1], [0.6, 0, 0.4, 0.5], [0.6, 0.5, 0.4, 0.5]] },
  { id: "2x2", label: "4 coins", rects: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
  { id: "rows", label: "Haut / bas", rects: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]] },
];
const presetSvg = (rects: Rect[]) =>
  `<svg viewBox="0 0 32 20" width="32" height="20" aria-hidden="true"><rect x="0.5" y="0.5" width="31" height="19" rx="3" fill="none" stroke="currentColor" opacity=".35"/>${rects
    .map(([x, y, w, h]) => `<rect x="${1.5 + x * 29}" y="${1.5 + y * 17}" width="${Math.max(1, w * 29 - 1.5)}" height="${Math.max(1, h * 17 - 1.5)}" rx="1.5" fill="currentColor" opacity=".75"/>`)
    .join("")}</svg>`;

/**
 * Tailles minimales connues (pixels à 100 %), en attendant une mesure sur le
 * PC. Discord : 940 × 500 (valeur par défaut de son code). Spotify : aucune
 * valeur officielle, autour de 1000 × 750 selon les retours (varie avec la
 * résolution) : on la mesure dès que possible.
 */
const KNOWN_MIN: Record<string, { w: number; h: number; estimated: boolean }> = {
  "discord.exe": { w: 940, h: 500, estimated: false },
  "spotify.exe": { w: 1000, h: 750, estimated: true },
};
interface Learned { width: number; height: number; scale: number }

const COLORS = ["#5865f2", "#1db954", "#f59e0b", "#ec4899", "#06b6d4", "#8b5cf6", "#ef4444", "#10b981"];

/** Ouvre l'éditeur ; `onApply` reçoit les étapes modifiées. */
export function layoutEditor(ctx: ModuleContext, steps: MoodStep[], monitors: Monitor[], onApply: () => void) {
  const mons: Monitor[] = monitors.length ? monitors : [{ index: 0, name: "Écran 1", x: 0, y: 0, width: 1920, height: 1080, primary: true }];
  const primary = mons.find((m) => m.primary)?.index ?? 0;
  const wins: Win[] = steps
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.kind === "launch" || s.kind === "place")
    .map(({ s, i }) => ({ i, monitor: s.monitor ?? primary, rect: s.placement && s.placement !== "none" ? (zoneRect(s.placement) as Rect) : null }));
  const color = (w: Win) => COLORS[wins.indexOf(w) % COLORS.length];
  let cur = wins.find((w) => w.rect)?.monitor ?? (mons.length > 1 ? mons.find((m) => !m.primary)!.index : primary);
  let sel: number | null = wins.find((w) => w.rect && w.monitor === cur)?.i ?? null;

  const learned = () => ctx.storage.get<Record<string, Learned>>("minSizes", {});
  /** Taille minimale d'une fenêtre sur un écran, en fraction de sa surface utile. */
  const minOf = (w: Win, m: Monitor) => {
    const proc = (steps[w.i].process ?? "").toLowerCase();
    const W = m.work_width || m.width;
    const H = m.work_height || m.height;
    const sc = m.scale || 1;
    const l = learned()[proc];
    if (l) return { w: Math.min(1, (l.width / l.scale) * sc / W), h: Math.min(1, (l.height / l.scale) * sc / H), px: [Math.round(l.width / l.scale), Math.round(l.height / l.scale)], how: "mesurée" };
    const k = KNOWN_MIN[proc];
    if (k) return { w: Math.min(1, (k.w * sc) / W), h: Math.min(1, (k.h * sc) / H), px: [k.w, k.h], how: k.estimated ? "estimée" : "connue" };
    return null;
  };
  const monOf = (w: Win) => mons.find((m) => m.index === w.monitor) ?? mons[0];
  const tooSmall = (w: Win) => {
    const mn = w.rect && minOf(w, monOf(w));
    return !!mn && (w.rect![2] < mn.w - 0.005 || w.rect![3] < mn.h - 0.005);
  };

  const { el: body, close } = modal("Disposer les fenêtres", `<div class="lay"></div>`);
  body.closest(".modal")?.classList.add("lay-modal");
  const root = body.querySelector<HTMLElement>(".lay")!;

  const mon = () => mons.find((m) => m.index === cur) ?? mons[0];
  const onScreen = () => wins.filter((w) => w.rect && w.monitor === cur);
  const name = (w: Win) => stepTitle(steps[w.i]);
  const pct = (v: number) => `${Math.round(v * 100)} %`;

  const draw = () => {
    const m = mon();
    root.innerHTML = `
      <div class="lay-top">
        <div class="lay-tabs" role="tablist" aria-label="Écrans">${mons.map((x) => `<button role="tab" aria-selected="${x.index === cur}" class="${x.index === cur ? "on" : ""}" data-mon="${x.index}">
          ${icon("pc", 14)} Écran ${x.index + 1}${x.primary ? " · principal" : ""} <span class="lay-count">${wins.filter((w) => w.rect && w.monitor === x.index).length}</span></button>`).join("")}</div>
        <button class="chip" data-measure title="Rétrécit un instant chaque app ouverte du setup pour connaître sa vraie taille minimale">${icon("fit", 14)} Mesurer les tailles mini</button>
        <button class="chip" data-capture title="Range tes fenêtres comme tu veux sur ton PC, puis clique ici">${icon("refresh", 14)} Reprendre mes fenêtres actuelles</button>
      </div>
      <div class="lay-main">
        <div class="lay-stage-wrap">
          <div class="lay-stage" style="aspect-ratio:${m.width}/${m.height}" aria-label="Écran ${m.index + 1}">
            <div class="lay-grid" aria-hidden="true"></div>
            ${onScreen().map((w) => {
              const [x, y, ww, hh] = w.rect!;
              const mn = minOf(w, m);
              const small = tooSmall(w);
              return `<div class="lay-win ${sel === w.i ? "on" : ""} ${small ? "too-small" : ""}" data-w="${w.i}" tabindex="0" role="button" aria-label="${esc(name(w))}, ${pct(ww)} de large, ${pct(hh)} de haut. Flèches pour déplacer, Maj + flèches pour redimensionner."
                style="left:${x * 100}%;top:${y * 100}%;width:${ww * 100}%;height:${hh * 100}%;--c:${color(w)}">
                <span class="lay-win-bar"><b class="ellipsis">${esc(name(w))}</b></span>
                <span class="lay-win-size">${pct(ww)} × ${pct(hh)}</span>
                ${small && mn ? `<span class="lay-warn">${esc(name(w))} ne descend pas sous ${pct(mn.w)} × ${pct(mn.h)} de cet écran : il prendra un peu plus de place (sur sa voisine), sans jamais déborder sur un autre écran.</span>` : ""}
                ${mn && sel === w.i ? `<span class="lay-min" style="width:${Math.min(100, (mn.w / ww) * 100)}%;height:${Math.min(100, (mn.h / hh) * 100)}%" title="Taille minimale"></span>` : ""}
                ${sel === w.i ? ["n", "s", "e", "w", "ne", "nw", "se", "sw"].map((h) => `<i class="lay-h lay-h-${h}" data-h="${h}"></i>`).join("") : ""}
              </div>`;
            }).join("")}
            ${onScreen().length ? "" : `<p class="lay-empty">Aucune fenêtre sur cet écran.<br>Clique sur une app à droite pour l'y mettre.</p>`}
          </div>
          <div class="lay-presets" aria-label="Modèles">${PRESETS.map((p) => `<button class="lay-preset" data-preset="${p.id}" title="${esc(p.label)} : place les ${p.rects.length > 1 ? `${p.rects.length} premières fenêtres` : "fenêtre choisie"} de cet écran">${presetSvg(p.rects)}<span>${esc(p.label)}</span></button>`).join("")}</div>
        </div>
        <aside class="lay-side">
          <h3>Fenêtres du setup</h3>
          ${wins.length ? wins.map((w) => `<div class="lay-item ${sel === w.i ? "on" : ""}" style="--c:${color(w)}">
              <button class="lay-item-main" data-pick="${w.i}"><i class="lay-dot"></i><span class="grow"><b class="ellipsis">${esc(name(w))}${tooSmall(w) ? ` <span class="lay-bad">trop petit</span>` : ""}</b>
                <span class="sub ellipsis">${w.rect ? `Écran ${w.monitor + 1} · ${pct(w.rect[2])} × ${pct(w.rect[3])}` : "Ne bouge pas"}</span>
                ${(() => { const mn = minOf(w, monOf(w)); return mn ? `<span class="sub ellipsis">Mini ${mn.px[0]} × ${mn.px[1]} px (${mn.how})</span>` : ""; })()}</span></button>
              ${w.rect ? `<button class="icon-btn" data-free="${w.i}" title="Ne pas déplacer cette fenêtre" aria-label="Ne pas déplacer ${esc(name(w))}">${icon("close", 14)}</button>` : ""}
            </div>`).join("") : `<p class="sub">Ajoute d'abord des apps au setup (Discord, Spotify, navigateur…).</p>`}
          ${(() => {
            const here = onScreen();
            const m2 = mon();
            const sumW = here.filter((w) => w.rect![1] < 0.5 && w.rect![3] > 0.5).reduce((a, w) => a + (minOf(w, m2)?.w ?? 0), 0);
            return sumW > 1.001 ? `<p class="lay-note">Côte à côte, ces apps ont besoin de ${pct(sumW)} de la largeur de cet écran : elles vont se chevaucher un peu. Pour un rendu parfait, mets-en une sur un autre écran, ou réduis l'échelle de l'app (Ctrl et − dans Discord ou Spotify).</p>` : "";
          })()}
          <p class="sub lay-tip">Glisse une fenêtre pour la déplacer, tire ses bords pour la redimensionner. Elle s'aimante aux bords, au centre et aux autres fenêtres ; une bordure partagée déplace les deux fenêtres. Garde Alt enfoncé pour la placer librement.</p>
        </aside>
      </div>
      <div class="lay-foot">
        <button class="btn secondary" data-test title="Place tout de suite les fenêtres déjà ouvertes">${icon("play", 14)} Essayer maintenant</button>
        <span class="grow"></span>
        <button class="btn secondary" data-cancel>Annuler</button>
        <button class="btn" data-apply>Appliquer</button>
      </div>`;
    bind();
  };

  /** Aimante une valeur aux bords, au centre et aux bords des autres fenêtres. */
  const snapLines = (except: number) => {
    const xs = [0, 0.5, 1];
    const ys = [0, 0.5, 1];
    for (const w of onScreen()) {
      if (w.i === except) continue;
      const [x, y, ww, hh] = w.rect!;
      xs.push(x, x + ww);
      ys.push(y, y + hh);
    }
    return { xs, ys };
  };
  const snap = (v: number, lines: number[], free: boolean) => {
    if (free) return v;
    let best = v;
    let d = MAGNET;
    for (const l of lines) if (Math.abs(l - v) < d) ((d = Math.abs(l - v)), (best = l));
    return best !== v ? best : Math.round(v / GRID) * GRID;
  };

  const bind = () => {
    root.querySelectorAll<HTMLElement>("[data-mon]").forEach((b) => (b.onclick = () => ((cur = Number(b.dataset.mon)), (sel = onScreen()[0]?.i ?? null), draw())));
    root.querySelectorAll<HTMLElement>("[data-pick]").forEach((b) => (b.onclick = () => {
      const w = wins.find((x) => x.i === Number(b.dataset.pick))!;
      if (!w.rect || w.monitor !== cur) {
        // Arrive sur l'écran affiché, dans la plus grande place libre simple.
        w.monitor = cur;
        w.rect = onScreen().length ? [0.5, 0, 0.5, 1] : [0, 0, 1, 1];
      }
      sel = w.i;
      draw();
    }));
    root.querySelectorAll<HTMLElement>("[data-free]").forEach((b) => (b.onclick = () => {
      const w = wins.find((x) => x.i === Number(b.dataset.free))!;
      w.rect = null;
      if (sel === w.i) sel = null;
      draw();
    }));
    root.querySelectorAll<HTMLElement>("[data-preset]").forEach((b) => (b.onclick = () => {
      const p = PRESETS.find((x) => x.id === b.dataset.preset)!;
      let list = onScreen();
      // Pas assez de fenêtres sur cet écran : on prend celles qui ne bougent pas encore.
      for (const w of wins) if (list.length < p.rects.length && !list.includes(w) && !w.rect) list.push(w);
      if (p.rects.length === 1 && sel != null) list = wins.filter((w) => w.i === sel);
      if (!list.length) return ctx.toast("Ajoute d'abord une fenêtre sur cet écran (liste à droite).", true);
      const used = list.slice(0, p.rects.length);
      used.forEach((w, k) => ((w.monitor = cur), (w.rect = [...p.rects[k]] as Rect)));
      adapt(used);
      draw();
    }));
    root.querySelector<HTMLElement>("[data-capture]")!.onclick = capture;
    root.querySelector<HTMLElement>("[data-measure]")!.onclick = measure;
    root.querySelector<HTMLElement>("[data-cancel]")!.onclick = close;
    root.querySelector<HTMLElement>("[data-apply]")!.onclick = () => {
      write();
      close();
      onApply();
      ctx.toast("Disposition enregistrée dans le setup");
    };
    root.querySelector<HTMLElement>("[data-test]")!.onclick = test;

    const stage = root.querySelector<HTMLElement>(".lay-stage")!;
    stage.querySelectorAll<HTMLElement>(".lay-win").forEach((node) => {
      const w = wins.find((x) => x.i === Number(node.dataset.w))!;
      node.onpointerdown = (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        if (sel !== w.i) {
          sel = w.i;
          draw();
          root.querySelector<HTMLElement>(`.lay-win[data-w="${w.i}"]`)?.dispatchEvent(new PointerEvent("pointerdown", e));
          return;
        }
        const handle = (e.target as HTMLElement).dataset.h ?? "";
        const box = stage.getBoundingClientRect();
        const start = [...w.rect!] as Rect;
        const sx = e.clientX;
        const sy = e.clientY;
        const lines = snapLines(w.i);
        // Fenêtres collées au bord qu'on tire : elles suivent (comme une séparation).
        const E = 0.006;
        const [ox, oy, ow, oh] = start;
        const linked = onScreen()
          .filter((o) => o.i !== w.i)
          .map((o) => ({ o, s: [...o.rect!] as Rect }))
          .filter(({ s: [x, y, ww, hh] }) => {
            const vOverlap = y < oy + oh - E && y + hh > oy + E;
            const hOverlap = x < ox + ow - E && x + ww > ox + E;
            return (handle.includes("e") && vOverlap && Math.abs(x - (ox + ow)) < E) || (handle.includes("w") && vOverlap && Math.abs(x + ww - ox) < E)
              || (handle.includes("s") && hOverlap && Math.abs(y - (oy + oh)) < E) || (handle.includes("n") && hOverlap && Math.abs(y + hh - oy) < E);
          });
        node.setPointerCapture(e.pointerId);
        node.classList.add("drag");
        const move = (ev: PointerEvent) => {
          const dx = (ev.clientX - sx) / box.width;
          const dy = (ev.clientY - sy) / box.height;
          const free = ev.altKey;
          let [x, y, ww, hh] = start;
          if (!handle) {
            x = Math.min(Math.max(0, x + dx), 1 - ww);
            y = Math.min(Math.max(0, y + dy), 1 - hh);
            // Aimante le bord le plus proche (gauche ou droit, haut ou bas).
            const sl = snap(x, lines.xs, free);
            const sr = snap(x + ww, lines.xs, free) - ww;
            x = Math.abs(sl - x) <= Math.abs(sr - x) ? sl : sr;
            const st = snap(y, lines.ys, free);
            const sb = snap(y + hh, lines.ys, free) - hh;
            y = Math.abs(st - y) <= Math.abs(sb - y) ? st : sb;
            x = Math.min(Math.max(0, x), 1 - ww);
            y = Math.min(Math.max(0, y), 1 - hh);
          } else {
            let l = x;
            let t = y;
            let r = x + ww;
            let b = y + hh;
            const mn = minOf(w, monOf(w));
            const minW = Math.max(MIN, mn?.w ?? 0);
            const minH = Math.max(MIN, mn?.h ?? 0);
            if (handle.includes("w")) l = Math.min(Math.max(0, snap(l + dx, lines.xs, free)), r - minW);
            if (handle.includes("e")) r = Math.max(Math.min(1, snap(r + dx, lines.xs, free)), l + minW);
            if (handle.includes("n")) t = Math.min(Math.max(0, snap(t + dy, lines.ys, free)), b - minH);
            if (handle.includes("s")) b = Math.max(Math.min(1, snap(b + dy, lines.ys, free)), t + minH);
            // Les voisines collées ne peuvent pas devenir trop petites.
            for (const { o, s: [nx, ny, nw, nh] } of linked) {
              const om = minOf(o, monOf(o));
              const oW = Math.max(MIN, om?.w ?? 0);
              const oH = Math.max(MIN, om?.h ?? 0);
              if (handle.includes("e") && Math.abs(nx - (ox + ow)) < E) r = Math.min(r, nx + nw - oW);
              if (handle.includes("w") && Math.abs(nx + nw - ox) < E) l = Math.max(l, nx + oW);
              if (handle.includes("s") && Math.abs(ny - (oy + oh)) < E) b = Math.min(b, ny + nh - oH);
              if (handle.includes("n") && Math.abs(ny + nh - oy) < E) t = Math.max(t, ny + oH);
            }
            [x, y, ww, hh] = [l, t, r - l, b - t];
            for (const { o, s: [nx, ny, nw, nh] } of linked) {
              let nr: Rect = [nx, ny, nw, nh];
              if (handle.includes("e") && Math.abs(nx - (ox + ow)) < E) nr = [r, ny, nx + nw - r, nh];
              if (handle.includes("w") && Math.abs(nx + nw - ox) < E) nr = [nx, ny, l - nx, nh];
              if (handle.includes("s") && Math.abs(ny - (oy + oh)) < E) nr = [nr[0], b, nr[2], ny + nh - b];
              if (handle.includes("n") && Math.abs(ny + nh - oy) < E) nr = [nr[0], ny, nr[2], t - ny];
              o.rect = nr;
              const on = stage.querySelector<HTMLElement>(`.lay-win[data-w="${o.i}"]`);
              if (on) {
                on.style.left = `${nr[0] * 100}%`;
                on.style.top = `${nr[1] * 100}%`;
                on.style.width = `${nr[2] * 100}%`;
                on.style.height = `${nr[3] * 100}%`;
                on.querySelector(".lay-win-size")!.textContent = `${pct(nr[2])} × ${pct(nr[3])}`;
              }
            }
          }
          w.rect = [x, y, ww, hh];
          node.style.left = `${x * 100}%`;
          node.style.top = `${y * 100}%`;
          node.style.width = `${ww * 100}%`;
          node.style.height = `${hh * 100}%`;
          node.querySelector(".lay-win-size")!.textContent = `${pct(ww)} × ${pct(hh)}`;
        };
        const up = () => {
          node.removeEventListener("pointermove", move);
          node.removeEventListener("pointerup", up);
          node.removeEventListener("pointercancel", up);
          draw();
          root.querySelector<HTMLElement>(`.lay-win[data-w="${w.i}"]`)?.focus();
        };
        node.addEventListener("pointermove", move);
        node.addEventListener("pointerup", up);
        node.addEventListener("pointercancel", up);
      };
      node.onkeydown = (e) => {
        const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (e.key === "Delete" || e.key === "Backspace") {
          w.rect = null;
          sel = null;
          return draw();
        }
        if (!k) return;
        e.preventDefault();
        let [x, y, ww, hh] = w.rect!;
        if (e.shiftKey) {
          ww = Math.min(1 - x, Math.max(MIN, ww + k[0] * GRID));
          hh = Math.min(1 - y, Math.max(MIN, hh + k[1] * GRID));
        } else {
          x = Math.min(1 - ww, Math.max(0, x + k[0] * GRID));
          y = Math.min(1 - hh, Math.max(0, y + k[1] * GRID));
        }
        w.rect = [x, y, ww, hh];
        sel = w.i;
        draw();
        root.querySelector<HTMLElement>(`.lay-win[data-w="${w.i}"]`)?.focus();
      };
    });
  };

  /**
   * Adapte un modèle aux tailles minimales : dans une rangée de colonnes (ou
   * une pile de lignes), la fenêtre trop étroite prend la place qu'il lui faut
   * et les autres se partagent le reste (sans passer sous leur propre minimum).
   */
  function adapt(list: Win[]) {
    const m = mon();
    for (const axis of [0, 1] as const) {
      const pos = axis; // 0 = x, 1 = y
      const size = axis + 2; // 2 = largeur, 3 = hauteur
      // Groupes de fenêtres alignées sur l'autre axe (même bande).
      const groups = new Map<string, Win[]>();
      for (const w of list) {
        const k = `${w.rect![1 - pos].toFixed(3)}|${w.rect![5 - size].toFixed(3)}`;
        groups.set(k, [...(groups.get(k) ?? []), w]);
      }
      for (const g of groups.values()) {
        if (g.length < 2) continue;
        g.sort((a, b) => a.rect![pos] - b.rect![pos]);
        const start = g[0].rect![pos];
        const total = g.reduce((s, w) => s + w.rect![size], 0);
        const mins = g.map((w) => Math.max(MIN, (axis ? minOf(w, m)?.h : minOf(w, m)?.w) ?? 0));
        const need = mins.reduce((a, b) => a + b, 0);
        // Impossible de tout faire tenir (ex. Discord + Spotify sur un écran 1920) :
        // chacune reçoit une part proportionnelle à son minimum, elles se chevauchent un peu.
        const sizes = need > total + 0.001 ? mins.map((x) => (x / need) * total) : g.map((w, k) => Math.max(w.rect![size], mins[k]));
        let extra = need > total + 0.001 ? 0 : sizes.reduce((a, b) => a + b, 0) - total;
        for (let k = 0; k < g.length && extra > 0.0001; k++) {
          const can = sizes[k] - mins[k];
          const take = Math.min(can, extra);
          if (g[k].rect![size] >= mins[k]) ((sizes[k] -= take), (extra -= take));
        }
        let at = start;
        g.forEach((w, k) => {
          const r = [...w.rect!] as Rect;
          r[pos] = at;
          r[size] = sizes[k];
          w.rect = r;
          at += sizes[k];
        });
      }
    }
  }

  /** Mesure la vraie taille minimale des apps ouvertes du setup. */
  async function measure() {
    const procs = [...new Set(wins.map((w) => steps[w.i].process ?? "").filter(Boolean))];
    if (!procs.length) return ctx.toast("Choisis d'abord le processus de chaque app dans ses étapes.", true);
    const res = await ctx.invoke<{ process: string; width: number; height: number; scale: number }[]>("mood_min_sizes", { processes: procs }).catch(() => []);
    if (!res.length) return ctx.toast("Ouvre d'abord les apps du setup (Spotify, Discord…), puis mesure.", true);
    const all = learned();
    for (const r of res) all[r.process.toLowerCase()] = { width: r.width, height: r.height, scale: r.scale };
    ctx.storage.set("minSizes", all);
    ctx.toast(res.map((r) => `${r.process.replace(/\.exe$/i, "")} : ${Math.round(r.width / r.scale)} × ${Math.round(r.height / r.scale)} mini`).join(" · "));
    adapt(wins.filter((w) => w.rect && w.monitor === cur));
    draw();
  }

  /** Range comme sur le PC en ce moment (fenêtres des apps du setup). */
  async function capture() {
    const rects = await ctx.invoke<{ process: string; title: string; monitor: number; x: number; y: number; w: number; h: number; maximized: boolean }[]>("mood_window_rects").catch(() => []);
    let found = 0;
    for (const w of wins) {
      const proc = (steps[w.i].process ?? "").toLowerCase();
      if (!proc) continue;
      const mine = rects.filter((r) => r.process.toLowerCase() === proc).sort((a, b) => b.w * b.h - a.w * a.h)[0];
      if (!mine) continue;
      w.monitor = mine.monitor;
      w.rect = mine.maximized ? [0, 0, 1, 1] : [r4(mine.x), r4(mine.y), r4(mine.w), r4(mine.h)];
      found++;
    }
    if (!found) return ctx.toast("Ouvre les apps du setup et range-les comme tu veux, puis réessaie.", true);
    const missing = wins.filter((w) => steps[w.i].process && !rects.some((r) => r.process.toLowerCase() === steps[w.i].process!.toLowerCase())).length;
    ctx.toast(`${found} fenêtre${found > 1 ? "s" : ""} reprise${found > 1 ? "s" : ""}${missing ? ` · ${missing} pas ouverte${missing > 1 ? "s" : ""}` : ""}`);
    const first = wins.find((w) => w.rect);
    if (first && !onScreen().length) cur = first.monitor;
    sel = onScreen()[0]?.i ?? null;
    draw();
  }

  function write() {
    for (const w of wins) {
      const s = steps[w.i];
      s.monitor = w.monitor;
      s.placement = w.rect ? toPlacement(w.rect) : "none";
    }
  }

  /** Place maintenant les fenêtres déjà ouvertes, sans rien lancer. */
  async function test() {
    const list = wins.filter((w) => w.rect && steps[w.i].process);
    if (!list.length) return ctx.toast("Aucune fenêtre à placer : choisis le processus de chaque app dans ses étapes.", true);
    const run = list.map((w) => ({
      kind: "place", process: steps[w.i].process ?? "", monitor: w.monitor, placement: toPlacement(w.rect!),
    }));
    try {
      await ctx.invoke("mood_run", { run: "layout-test", steps: run });
      ctx.toast("Fenêtres placées (celles qui étaient ouvertes)");
    } catch (e) {
      ctx.toast(String(e), true);
    }
  }

  draw();
}
