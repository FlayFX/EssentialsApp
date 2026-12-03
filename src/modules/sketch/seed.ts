/**
 * Démo web : dessins d'exemple générés (schéma, écriture manuscrite
 * simulée, tableau noir). Utilisé seulement par src/demo/tauri-mock.ts.
 */

import { INK, newPage, uid, type Drawing, type Item, type Shape, type Stroke } from "./model";
import { measureText } from "./render";

function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

const r2 = (v: number) => Math.round(v * 100) / 100;

function stroke(pts: number[], color = INK, size = 4, tool: Stroke["tool"] = "pen", opacity = 1): Stroke {
  return { id: uid(), type: "stroke", tool, color, size, opacity, pts: pts.map(r2) };
}

/** Une ligne d'« écriture » : boucles cursives (trochoïdes) groupées en mots. */
function handwriting(x: number, y: number, width: number, h: number, seed: number, color = INK, size = 2.4): Stroke[] {
  const rnd = rng(seed);
  const out: Stroke[] = [];
  let cx = x;
  while (cx < x + width - h * 2) {
    const letters = 2 + Math.floor(rnd() * 6);
    const pts: number[] = [];
    const dx = h * (0.62 + rnd() * 0.14);
    const drift = (rnd() - 0.5) * h * 0.15;
    for (let l = 0; l < letters; l++) {
      const kind = rnd();
      const tall = kind < 0.2 ? 2.1 : kind < 0.28 ? -1.1 : 0.85 + rnd() * 0.3;
      // Boucle (e, l) ou arche (n, m) selon la lettre.
      const b = kind < 0.55 ? dx * (0.2 + rnd() * 0.1) : dx * 0.05;
      for (let i = 0; i <= 12; i++) {
        const t = (i / 12) * Math.PI * 2;
        const py = y + drift * (l / letters) - (h * tall * (1 - Math.cos(t))) / 2;
        // Écriture penchée vers la droite.
        const px = cx + dx * (l + i / 12) - b * Math.sin(t) + (y - py) * 0.28;
        pts.push(px, py, 0.4 + 0.3 * Math.sin(t * 0.5 + l));
      }
    }
    out.push(stroke(pts, color, size));
    cx += dx * letters + h * (0.7 + rnd() * 0.4);
  }
  return out;
}

/** Ellipse tracée à la main (un peu plus d'un tour, légèrement irrégulière). */
function handEllipse(cx: number, cy: number, rx: number, ry: number, seed: number, color: string, size = 4): Stroke {
  const rnd = rng(seed);
  const pts: number[] = [];
  const turns = 1.12;
  const n = 70;
  const a0 = -2.4;
  for (let i = 0; i <= n; i++) {
    const t = a0 + (i / n) * Math.PI * 2 * turns;
    const k = 1 + (rnd() - 0.5) * 0.025 + (i / n) * 0.06;
    pts.push(cx + Math.cos(t) * rx * k, cy + Math.sin(t) * ry * k, 0.5 + 0.3 * Math.sin(i / 9));
  }
  return stroke(pts, color, size);
}

function star(cx: number, cy: number, r: number, color: string): Stroke {
  const pts: number[] = [];
  for (let i = 0; i <= 5; i++) {
    const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
    const b = -Math.PI / 2 + ((i + 1) * 4 * Math.PI) / 5;
    for (let k = 0; k < 8; k++) {
      const t = k / 8;
      pts.push(cx + Math.cos(a) * r * (1 - t) + Math.cos(b) * r * t, cy + Math.sin(a) * r * (1 - t) + Math.sin(b) * r * t, 0.6);
    }
  }
  return stroke(pts, color, 4);
}

function check(x: number, y: number, color: string): Stroke {
  return stroke([x, y, 0.4, x + 6, y + 7, 0.6, x + 11, y + 13, 0.8, x + 18, y + 3, 0.7, x + 28, y - 10, 0.5, x + 36, y - 18, 0.3], color, 4);
}

function shape(kind: Shape["kind"], x1: number, y1: number, x2: number, y2: number, color = INK, size = 3, fill: string | null = null): Shape {
  return { id: uid(), type: "shape", kind, x1, y1, x2, y2, color, size, opacity: 1, dash: false, fill, fillOpacity: 0.3 };
}

function text(x: number, y: number, t: string, size: number, bold = false, color = INK): Item {
  const m = measureText(t, size, bold);
  return { id: uid(), type: "text", x, y, w: m.w, h: m.h, text: t, size, bold, color };
}

function centered(cx: number, cy: number, t: string, size: number, bold = true, color = INK): Item {
  const m = measureText(t, size, bold);
  return { id: uid(), type: "text", x: cx - m.w / 2, y: cy - m.h / 2, w: m.w, h: m.h, text: t, size, bold, color };
}

export function demoDrawings(): Drawing[] {
  const now = Date.now();
  const day = 86400000;

  // 1. Schéma d'idées sur papier quadrillé.
  const p1 = newPage("grid");
  p1.items = [
    stroke([56, 98, 0.5, 200, 97, 0.5, 330, 99, 0.5, 452, 97, 0.5], "#FFD84D", 26, "marker", 0.45),
    text(60, 52, "Idées pour l'appli", 44, true),
    shape("rect", 60, 170, 280, 280, INK, 3, "#FFD84D"),
    centered(170, 225, "Idée", 28),
    shape("arrow", 300, 225, 390, 225, INK, 3),
    shape("rect", 410, 170, 630, 280, INK, 3, "#0EA5E9"),
    centered(520, 225, "Maquette", 28),
    shape("arrow", 650, 225, 740, 225, INK, 3),
    shape("rect", 760, 170, 980, 280, INK, 3, "#34A853"),
    centered(870, 225, "Appli", 28),
    handEllipse(870, 225, 150, 82, 3, "#E0234F", 5),
    ...handwriting(64, 380, 560, 20, 11),
    ...handwriting(64, 440, 480, 20, 23),
    ...handwriting(64, 500, 520, 20, 37, "#2557C7"),
    check(30, 372, "#34A853"),
    check(30, 432, "#34A853"),
    star(700, 450, 44, "#FF8A00"),
    { id: uid(), type: "note", x: 1040, y: 150, w: 230, h: 200, text: "À faire :\nchoisir les couleurs du thème et tester au stylet", color: "#FFE58A" },
  ];
  const p1b = newPage("dots");
  p1b.items = [text(60, 60, "Écran d'accueil", 36, true), shape("rect", 60, 130, 520, 460, INK, 3), shape("rect", 90, 160, 490, 220, INK, 2, "#7B3FF2"), ...handwriting(96, 290, 380, 16, 51), ...handwriting(96, 340, 320, 16, 52)];
  const d1: Drawing = { v: 1, id: "demo-idees", name: "Idées pour l'appli", created: now - 6 * day, updated: now - 2 * 3600000, pages: [p1, p1b] };

  // 2. Tableau noir.
  const p2 = newPage("chalk");
  p2.items = [
    text(60, 50, "Théorème de Pythagore", 40, true),
    stroke([56, 104, 0.5, 300, 102, 0.6, 520, 105, 0.5], "#FFD84D", 4, "pencil", 0.9),
    shape("triangle", 80, 170, 420, 440, INK, 4),
    shape("line", 80, 440, 250, 440, "#FFD84D", 6),
    centered(160, 476, "a", 30, true, "#FFD84D"),
    shape("line", 250, 170, 420, 440, "#0EA5E9", 6),
    centered(372, 290, "b", 30, true, "#0EA5E9"),
    centered(130, 290, "c", 30, true, "#E5397A"),
    text(520, 220, "a² + b² = c²", 56, true),
    ...handwriting(524, 340, 440, 18, 71, INK, 3).map((s) => ({ ...s, tool: "pencil" as const })),
    ...handwriting(524, 400, 360, 18, 72, INK, 3).map((s) => ({ ...s, tool: "pencil" as const })),
    handEllipse(700, 252, 200, 62, 9, "#FF8A00", 4),
  ];
  const d2: Drawing = { v: 1, id: "demo-maths", name: "Cours de maths", created: now - 12 * day, updated: now - day - 3 * 3600000, pages: [p2] };

  // 3. Brouillon de l'Accueil.
  const p3 = newPage("blank");
  p3.items = [
    ...handwriting(40, 70, 420, 22, 91),
    handEllipse(620, 120, 90, 60, 5, "#E0234F", 4),
    centered(620, 120, "lundi", 26, true, "#E0234F"),
    stroke([60, 170, 0.5, 200, 176, 0.6, 360, 168, 0.5, 470, 172, 0.5], "#2557C7", 4),
    ...handwriting(40, 250, 340, 22, 92, "#2557C7"),
  ];
  const d3: Drawing = { v: 1, id: "brouillon", name: "Brouillon", created: now - 30 * day, updated: now - 20 * 60000, pages: [p3] };

  return [d1, d2, d3];
}
