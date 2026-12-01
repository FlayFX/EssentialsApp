/**
 * Démo web de la « Carte du disque » : une fausse arborescence de quelques
 * milliers d'éléments et les mêmes commandes que le cœur Rust (src-tauri/src/disk.rs),
 * carte (treemap) comprise.
 */

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const KB = 1024;

// ---------- Arbre ----------

interface N {
  name: string;
  size: number;
  files: number;
  dirs: number;
  dir: boolean;
  mtime: number;
  ext: number;
  parent: number;
  kids: number[];
  denied: boolean;
  deleted: boolean;
}

let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
/** Taille « log-normale » autour de `mean`. */
const sizeAround = (mean: number) => Math.max(1, Math.round(mean * Math.exp((rnd() - 0.5) * 2.6)));

interface Spec {
  name: string;
  kids?: Spec[];
  /** [nombre, extensions, taille moyenne] */
  files?: [number, string[], number][];
  denied?: boolean;
}

const words = ["data", "core", "assets", "cache", "logs", "temp", "shaders", "media", "lib", "bin", "plugins", "res", "locales", "config", "backup", "maps", "sounds", "textures"];
const folders = (n: number, files: [number, string[], number][], sub = 0): Spec[] =>
  Array.from({ length: n }, (_, i) => ({
    name: `${pick(words)}${i ? `_${i}` : ""}`,
    files,
    kids: sub ? folders(sub, files.map(([c, e, s]) => [Math.ceil(c / 2), e, s] as [number, string[], number])) : [],
  }));

const now = Math.floor(Date.now() / 1000);

function treeC(): Spec {
  return {
    name: "C:\\",
    files: [[1, ["sys"], 16 * GB], [1, ["sys"], 6 * GB]],
    kids: [
      {
        name: "Windows",
        kids: [
          { name: "System32", files: [[420, ["dll"], 1.2 * MB], [120, ["exe"], 600 * KB], [80, ["sys", "mui"], 300 * KB]], kids: folders(6, [[30, ["dll", "mui", "inf"], 200 * KB]]) },
          { name: "WinSxS", files: [[60, ["dll"], 2 * MB]], kids: folders(14, [[40, ["dll", "manifest", "cat"], 900 * KB]], 1) },
          { name: "Installer", files: [[45, ["msi", "msp"], 90 * MB]] },
          { name: "SoftwareDistribution", kids: [{ name: "Download", files: [[30, ["cab", "esd", "psf"], 180 * MB]] }] },
          { name: "Fonts", files: [[140, ["ttf", "otf", "fon"], 400 * KB]] },
          { name: "Logs", files: [[60, ["log", "etl"], 3 * MB]] },
        ],
      },
      {
        name: "Program Files",
        kids: [
          { name: "NVIDIA Corporation", files: [[40, ["dll", "exe"], 25 * MB]], kids: folders(3, [[20, ["dll", "bin"], 8 * MB]]) },
          { name: "Adobe", kids: [{ name: "Adobe Premiere Pro 2026", files: [[160, ["dll", "exe", "pak"], 14 * MB]], kids: folders(4, [[30, ["dll", "xml", "png"], 3 * MB]]) }] },
          { name: "Microsoft Office", files: [[120, ["dll", "exe"], 9 * MB]], kids: folders(3, [[40, ["dll", "xml"], 2 * MB]]) },
          { name: "Docker", files: [[10, ["exe"], 80 * MB]], kids: [{ name: "resources", files: [[3, ["iso", "vhdx"], 1.4 * GB]] }] },
          { name: "EssentialsApp", files: [[4, ["exe", "dll"], 9 * MB]] },
        ],
      },
      { name: "Program Files (x86)", kids: [{ name: "Steam", files: [[30, ["exe", "dll"], 6 * MB]], kids: [{ name: "steamapps", kids: [{ name: "common", kids: [
        { name: "Counter-Strike 2", files: [[60, ["vpk"], 380 * MB]], kids: folders(3, [[40, ["vpk", "dll"], 60 * MB]]) },
        { name: "Cyberpunk 2077", files: [[30, ["archive"], 1.6 * GB]], kids: folders(2, [[20, ["bik", "dll"], 120 * MB]]) },
        { name: "Baldurs Gate 3", files: [[25, ["pak"], 2.4 * GB]], kids: folders(2, [[30, ["pak", "dll"], 90 * MB]]) },
      ] }] }] }] },
      {
        name: "Users",
        kids: [
          {
            name: "Demo",
            kids: [
              { name: "Videos", files: [[40, ["mp4", "mkv", "mov"], 1.3 * GB]], kids: [{ name: "EssentialsApp", kids: [{ name: "Clips", files: [[60, ["mp4"], 180 * MB]] }] }, { name: "Montages", files: [[12, ["mp4", "prproj"], 2.2 * GB]] }] },
              { name: "Pictures", files: [[300, ["jpg", "png", "heic"], 4 * MB]], kids: [{ name: "Vacances 2026", files: [[400, ["jpg", "cr3"], 9 * MB]] }, { name: "Screenshots", files: [[250, ["png"], 2 * MB]] }] },
              { name: "Documents", files: [[120, ["pdf", "docx", "xlsx", "pptx", "txt"], 1.5 * MB]], kids: [{ name: "Projets", kids: folders(4, [[50, ["ts", "js", "json", "md", "rs"], 12 * KB]], 1) }, { name: "Factures", files: [[80, ["pdf"], 300 * KB]] }] },
              { name: "Downloads", files: [[40, ["zip", "exe", "msi", "iso", "pdf", "7z"], 300 * MB]] },
              { name: "Music", files: [[500, ["mp3", "flac"], 9 * MB]] },
              {
                name: "AppData",
                kids: [
                  { name: "Local", kids: [
                    { name: "Google", kids: [{ name: "Chrome", kids: [{ name: "User Data", files: [[200, ["tmp", "db", "ldb", ""], 1.5 * MB]], kids: folders(4, [[50, ["", "tmp"], 600 * KB]]) }] }] },
                    { name: "Temp", files: [[400, ["tmp", "log", "", "dat"], 1.2 * MB]] },
                    { name: "Discord", files: [[60, ["dll", "exe", "asar"], 8 * MB]] },
                    { name: "Ollama", kids: [{ name: "models", files: [[4, ["gguf"], 4.5 * GB]] }] },
                  ] },
                  { name: "Roaming", kids: folders(5, [[30, ["json", "db", "log"], 500 * KB]]) },
                ],
              },
            ],
          },
          { name: "Public", files: [[10, ["lnk", "ini"], 4 * KB]] },
        ],
      },
      { name: "ProgramData", kids: folders(6, [[40, ["dat", "db", "log", "bin"], 4 * MB]]) },
      { name: "$Recycle.Bin", files: [[20, ["mp4", "zip", "jpg"], 200 * MB]] },
      { name: "System Volume Information", denied: true },
      { name: "Riot Games", kids: [{ name: "VALORANT", kids: [{ name: "live", files: [[30, ["pak", "utoc", "ucas"], 900 * MB]], kids: folders(2, [[20, ["dll", "exe"], 20 * MB]]) }] }] },
    ],
  };
}

function treeOther(root: string): Spec {
  return {
    name: root,
    kids: [
      { name: "Jeux", kids: folders(8, [[30, ["pak", "bin", "dll"], 400 * MB]], 1) },
      { name: "Vidéos", files: [[60, ["mkv", "mp4"], 2 * GB]] },
      { name: "Sauvegardes", files: [[8, ["zip", "7z", "vhdx"], 12 * GB]] },
      { name: "Photos", files: [[600, ["jpg", "nef"], 12 * MB]] },
    ],
    files: [[6, ["iso"], 4 * GB]],
  };
}

interface Tree {
  nodes: N[];
  exts: string[];
  root: string;
  scanMs: number;
  at: number;
}

let tree: Tree | null = null;

function build(spec: Spec): Tree {
  seed = 42;
  const exts = [""];
  const extIds = new Map<string, number>([["", 0]]);
  const nodes: N[] = [];
  const add = (s: Spec, parent: number): number => {
    const id = nodes.length;
    nodes.push({ name: s.name, size: 0, files: 0, dirs: 0, dir: true, mtime: now - Math.floor(rnd() * 400 * 86400), ext: 0, parent, kids: [], denied: !!s.denied, deleted: false });
    for (const k of s.kids ?? []) {
      const c = add(k, id);
      nodes[id].kids.push(c);
    }
    for (const [count, list, mean] of s.files ?? []) {
      for (let i = 0; i < count; i++) {
        const e = pick(list);
        if (!extIds.has(e)) (extIds.set(e, exts.length), exts.push(e));
        const fid = nodes.length;
        const base = s.name === "C:\\" ? (i === 0 && e === "sys" ? (mean > 10 * GB ? "pagefile" : "hiberfil") : "swapfile") : `${pick(words)}_${(i + 1).toString(36)}${Math.floor(rnd() * 900 + 100)}`;
        nodes.push({ name: e ? `${base}.${e}` : base, size: sizeAround(mean), files: 1, dirs: 0, dir: false, mtime: now - Math.floor(rnd() * 900 * 86400), ext: extIds.get(e)!, parent: id, kids: [], denied: false, deleted: false });
        nodes[id].kids.push(fid);
      }
    }
    return id;
  };
  add(spec, -1);
  const sum = (id: number) => {
    const n = nodes[id];
    if (!n.dir) return;
    n.size = 0;
    n.files = 0;
    n.dirs = 0;
    for (const k of n.kids) {
      sum(k);
      const c = nodes[k];
      n.size += c.size;
      n.files += c.files;
      n.dirs += c.dirs + (c.dir ? 1 : 0);
    }
    n.kids.sort((a, b) => nodes[b].size - nodes[a].size);
  };
  sum(0);
  return { nodes, exts, root: spec.name, scanMs: 2400, at: now };
}

// ---------- Commandes ----------

let scan = { running: false, start: 0, root: "", total: 0 };
const SCAN_MS = 2600;

const kids = (t: Tree, id: number) => t.nodes[id].kids.filter((k) => !t.nodes[k].deleted);
const out = (t: Tree, id: number) => {
  const n = t.nodes[id];
  return {
    id, name: n.name, size: n.size, files: n.files, dirs: n.dirs, is_dir: n.dir, mtime: n.mtime, ext: n.ext,
    parent: n.parent < 0 ? null : n.parent, has_children: n.dir && kids(t, id).length > 0, denied: n.denied,
  };
};
const ancestors = (t: Tree, id: number) => {
  const a: number[] = [];
  for (let c = id; c >= 0; c = t.nodes[c].parent) a.push(c);
  return a.reverse();
};
const pathOf = (t: Tree, id: number) => {
  const parts = ancestors(t, id).map((a) => t.nodes[a].name);
  return parts[0].replace(/\\$/, "") + (parts.length > 1 ? "\\" + parts.slice(1).join("\\") : parts[0].endsWith("\\") ? "\\" : "");
};
const need = () => {
  if (!tree) throw "Aucune analyse pour l'instant.";
  return tree;
};

function squarify(areas: number[], r: { x: number; y: number; w: number; h: number }) {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  const worst = (s: number, mx: number, mn: number, side: number) => Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  let i = 0;
  while (i < areas.length) {
    const side = Math.max(1e-9, Math.min(r.w, r.h));
    let s = areas[i], mx = areas[i], mn = areas[i], j = i + 1;
    while (j < areas.length) {
      const a = areas[j];
      if (worst(s + a, Math.max(mx, a), Math.min(mn, a), side) > worst(s, mx, mn, side)) break;
      s += a; mx = Math.max(mx, a); mn = Math.min(mn, a); j++;
    }
    const last = j === areas.length;
    if (r.w >= r.h) {
      const w = last ? r.w : Math.min(r.w, s / r.h);
      let y = r.y;
      for (let k = i; k < j; k++) {
        const h = k === j - 1 ? r.y + r.h - y : areas[k] / w;
        out.push({ x: r.x, y, w, h });
        y += h;
      }
      r = { x: r.x + w, y: r.y, w: r.w - w, h: r.h };
    } else {
      const h = last ? r.h : Math.min(r.h, s / r.w);
      let x = r.x;
      for (let k = i; k < j; k++) {
        const w = k === j - 1 ? r.x + r.w - x : areas[k] / h;
        out.push({ x, y: r.y, w, h });
        x += w;
      }
      r = { x: r.x, y: r.y + h, w: r.w, h: r.h - h };
    }
    i = j;
  }
  return out;
}

function layout(t: Tree, root: number, W: number, H: number, max: number): ArrayBuffer {
  const recs: number[][] = [];
  const push = (r: { x: number; y: number; w: number; h: number }, id: number, ext: number, d: number, kind: number) => recs.push([r.x, r.y, r.w, r.h, id, ext, Math.min(255, d), kind]) - 1;
  const place = (id: number, r: { x: number; y: number; w: number; h: number }, d: number) => {
    const n = t.nodes[id];
    if (!n.dir) return void push(r, id, n.ext, d, 0);
    const at = push(r, id, 0, d, 1);
    const area = r.w * r.h;
    const ks = kids(t, id).filter((k) => t.nodes[k].size > 0).sort((a, b) => t.nodes[b].size - t.nodes[a].size);
    if (area < 30 || !n.size || recs.length >= max || !ks.length) return void (recs[at][7] = 2);
    const scale = area / ks.reduce((a, k) => a + t.nodes[k].size, 0);
    let keep = 0;
    while (keep < ks.length && t.nodes[ks[keep]].size * scale >= 6) keep++;
    keep = Math.min(keep, Math.max(1, max - recs.length));
    const rest = ks.slice(keep).reduce((a, k) => a + t.nodes[k].size, 0);
    const vals = ks.slice(0, keep).map((k) => t.nodes[k].size * scale);
    if (rest > 0) vals.push(rest * scale);
    squarify(vals, r).forEach((rr, i) => (i < keep ? place(ks[i], rr, d + 1) : push(rr, id, 0, d + 1, 3)));
  };
  place(root, { x: 0, y: 0, w: W, h: H }, 0);
  const buf = new ArrayBuffer(recs.length * 24);
  const dv = new DataView(buf);
  recs.forEach((r, i) => {
    const o = i * 24;
    for (let k = 0; k < 4; k++) dv.setFloat32(o + k * 4, r[k], true);
    dv.setUint32(o + 16, r[4], true);
    dv.setUint16(o + 20, r[5], true);
    dv.setUint8(o + 22, r[6]);
    dv.setUint8(o + 23, r[7]);
  });
  return buf;
}

export const diskHandlers: Record<string, (a: Record<string, unknown>) => unknown> = {
  disk_scan_start: (a) => {
    const root = String(a.path ?? "C:\\");
    scan = { running: true, start: Date.now(), root, total: 0 };
    const t = build(/^c:\\?$/i.test(root) ? treeC() : treeOther(root));
    setTimeout(() => {
      tree = t;
      scan.running = false;
    }, SCAN_MS);
    scan.total = t.nodes.length;
    return null;
  },
  disk_scan_status: () => {
    const el = Date.now() - scan.start;
    const f = scan.running ? Math.min(0.98, el / SCAN_MS) : 1;
    return {
      running: scan.running, files: Math.round(scan.total * 0.93 * f) * 37, dirs: Math.round(scan.total * 0.07 * f) * 37,
      bytes: Math.round(f * 640 * GB), errors: 3, current: `${scan.root.replace(/\\$/, "")}\\Users\\Demo\\AppData\\Local\\Temp\\${Math.floor(f * 1000)}`,
      root: scan.root, elapsed_ms: scan.running ? el : SCAN_MS, ready: !!tree, cancelled: false, error: null,
    };
  },
  disk_scan_cancel: () => ((scan.running = false), null),
  disk_summary: () => {
    const t = need();
    const r = t.nodes[0];
    return { root: t.root, size: r.size, files: r.files, dirs: r.dirs, scan_ms: t.scanMs, errors: 3, finished_at: t.at, nodes: t.nodes.length };
  },
  disk_children: (a) => {
    const t = need();
    const id = Number(a.nodeId);
    const ids = kids(t, id);
    const key = String(a.sort ?? "size");
    const v = (k: number) => {
      const n = t.nodes[k];
      return key === "name" ? n.name.toLowerCase() : key === "files" ? n.files : key === "dirs" ? n.dirs : key === "mtime" ? n.mtime : n.size;
    };
    ids.sort((x, y) => (v(x) < v(y) ? -1 : v(x) > v(y) ? 1 : 0));
    if (a.desc !== false) ids.reverse();
    const off = Number(a.offset ?? 0);
    const lim = Number(a.limit ?? 500);
    return { total: ids.length, items: ids.slice(off, off + lim).map((k) => out(t, k)) };
  },
  disk_node: (a) => {
    const t = need();
    const id = Number(a.nodeId);
    return { ...out(t, id), path: pathOf(t, id), ancestors: ancestors(t, id) };
  },
  disk_ancestors: (a) => {
    const t = need();
    return ancestors(t, Number(a.nodeId)).map((k) => out(t, k));
  },
  disk_extensions: () => {
    const t = need();
    const by = t.exts.map((ext, id) => ({ id, ext, bytes: 0, files: 0 }));
    const live = (i: number): boolean => i < 0 || (!t.nodes[i].deleted && live(t.nodes[i].parent));
    t.nodes.forEach((n, i) => {
      if (!n.dir && live(i)) {
        by[n.ext].bytes += n.size;
        by[n.ext].files++;
      }
    });
    return by.filter((e) => e.files).sort((x, y) => y.bytes - x.bytes);
  },
  disk_top: (a) => {
    const t = need();
    const n = Number(a.limit ?? 10);
    const item = (id: number, own = 0) => ({ ...out(t, id), path: pathOf(t, id), own });
    const live = (i: number): boolean => i < 0 || (!t.nodes[i].deleted && live(t.nodes[i].parent));
    const files = t.nodes.map((x, i) => [x.size, i] as const).filter(([, i]) => !t.nodes[i].dir && live(i)).sort((x, y) => y[0] - x[0]).slice(0, n).map(([, i]) => item(i));
    const folders = t.nodes
      .map((x, i) => [x.dir ? kids(t, i).filter((k) => !t.nodes[k].dir).reduce((s, k) => s + t.nodes[k].size, 0) : 0, i] as const)
      .filter(([s, i]) => s > 0 && live(i)).sort((x, y) => y[0] - x[0]).slice(0, n).map(([s, i]) => item(i, s));
    return { files, folders, top_level: kids(t, 0).slice(0, n).map((k) => item(k)) };
  },
  disk_treemap: (a) => layout(need(), Number(a.nodeId), Number(a.width), Number(a.height), Number(a.maxRects ?? 40000)),
  disk_forget: (a) => {
    const t = need();
    for (const id of a.nodeIds as number[]) {
      const n = t.nodes[id];
      if (!n || n.deleted || id === 0) continue;
      n.deleted = true;
      for (let p = n.parent; p >= 0; p = t.nodes[p].parent) {
        t.nodes[p].size -= n.size;
        t.nodes[p].files -= n.files;
        t.nodes[p].dirs -= n.dirs + (n.dir ? 1 : 0);
      }
    }
    return null;
  },
  disk_clear: () => ((tree = null), null),
};
