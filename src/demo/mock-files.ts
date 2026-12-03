/**
 * Démo web : une fausse bibliothèque de fichiers (photos, vidéos, musique,
 * documents, archives et fichiers techniques) pour l'app Fichiers.
 * Les « photos » sont des dégradés SVG générés à la volée.
 */

const HOME = "C:\\Users\\Demo";
const DAY = 86400;
const nowS = () => Math.floor(Date.now() / 1000);

interface DemoFile { name: string; path: string; size: number; modified: number; kind: string; junk: boolean; recent: boolean }

function kindOf(n: string): string {
  const e = n.split(".").pop()!.toLowerCase();
  if (["jpg", "jpeg", "png", "heic", "webp", "gif"].includes(e)) return "photo";
  if (["mp4", "mkv", "mov"].includes(e)) return "video";
  if (["mp3", "flac", "m4a", "wav"].includes(e)) return "music";
  if (["pdf", "docx", "xlsx", "pptx", "txt"].includes(e)) return "document";
  if (["zip", "rar", "7z"].includes(e)) return "archive";
  return "other";
}

const PLACES = ["Vacances Bretagne", "Anniversaire Léa", "Concert", "Rando Alpes", "Soirée jeux", "Chat", "Coucher de soleil", "Mariage Tom", "Marché de Noël", "Plage"];
const SONGS: [string, string, string, number][] = [
  ["Nuit étoilée", "Les Lumières", "Horizons", 214], ["Danse avec moi", "Clara Vega", "Été", 187], ["Route 66", "The Drivers", "Highway", 242],
  ["Pluie d'automne", "Mélo", "Saisons", 199], ["Electric Dreams", "Neon Club", "Synth City", 263], ["Petit matin", "Clara Vega", "Été", 171],
  ["Ocean Drive", "Blue Waves", "Coastline", 228], ["Rêverie", "Les Lumières", "Horizons", 305], ["Bassline", "DJ Koda", "Night Shift", 356],
  ["Lettre à Paris", "Mélo", "Saisons", 222], ["Gold Rush", "The Drivers", "Highway", 201], ["Lo-fi café", "Chill Room", "Study Beats", 145],
];

let library: DemoFile[] | null = null;

export function demoLibrary(): DemoFile[] {
  if (library) return library;
  const t = nowS();
  const out: DemoFile[] = [];
  const add = (path: string, size: number, modified: number, junk = false, recent = false) =>
    out.push({ name: path.split("\\").pop()!, path, size, modified, kind: kindOf(path), junk, recent });
  // Photos réparties sur 8 mois.
  for (let i = 0; i < 140; i++) {
    const age = Math.floor((i / 140) * 240 * DAY + (i % 3) * 3600 * 5);
    const place = PLACES[i % PLACES.length];
    add(`${HOME}\\Pictures\\${place}\\IMG_${2400 + i}.jpg`, 1_800_000 + (i % 7) * 400_000, t - age - 3600);
  }
  add(`${HOME}\\Pictures\\Screenshots\\Capture d'écran 2026-12-01.png`, 640_000, t - 600, false, true);
  add(`${HOME}\\Pictures\\icons\\favicon.png`, 3_200, t - 900, true);
  // Vidéos.
  ["Vlog Bretagne.mp4", "Clip Valorant ace.mp4", "Anniversaire Léa.mov", "Tuto montage.mp4", "Concert Neon Club.mkv", "Rando timelapse.mp4", "Soirée jeux.mp4", "Chat qui saute.mov"].forEach((n, i) =>
    add(`${HOME}\\Videos\\${n}`, 120_000_000 + i * 85_000_000, t - i * 9 * DAY - 7200, false, i === 1),
  );
  // Musique (+ bruitages qui doivent être masqués).
  SONGS.forEach(([title, artist], i) => add(`${HOME}\\Music\\${artist}\\${String(i + 1).padStart(2, "0")} ${title}.mp3`, 4_200_000 + i * 310_000, t - i * 6 * DAY - 5000));
  add(`${HOME}\\Music\\sfx\\click.wav`, 24_000, t - 2 * DAY, true);
  // Enregistrements datés (DAW), sons de jeux et bruitages courts : masqués par « Nettoyer la liste ».
  ["21-45-46", "21-44-04", "21-31-10"].forEach((h, i) => add(`${HOME}\\Music\\Projets\\Paragraphe_map1_2026-07-20 ${h}_TRACKING.wav`, 9_800_000, t - 4 * DAY - i * 900));
  add(`${HOME}\\Music\\Projets\\Untitled Bounce 3.wav`, 31_000_000, t - 9 * DAY);
  add(`${HOME}\\Documents\\Enregistrements\\Nouvel enregistrement 12.m4a`, 1_400_000, t - DAY);
  ["impact_metal_03.wav", "ui_hover.wav", "footstep_grass_02.wav"].forEach((n, i) => add(`D:\\Jeux\\Steam\\steamapps\\common\\Hades\\Content\\Audio\\${n}`, 900_000 + i * 50_000, t - 30 * DAY));
  add(`${HOME}\\Music\\Samples\\kick 808.wav`, 260_000, t - 12 * DAY);
  add(`${HOME}\\Downloads\\notification.mp3`, 48_000, t - 3 * 3600, true);
  // Documents, archives et fichiers techniques.
  [["Documents\\Devis client.pdf", 0.4], ["Documents\\Budget 2026.xlsx", 2], ["Documents\\Notes réunion.docx", 26], ["Downloads\\facture_ecran.pdf", 50], ["Documents\\CV 2026.pdf", 75], ["Desktop\\Présentation projet.pptx", 4]].forEach(([p, h]) =>
    add(`${HOME}\\${p}`, 380_000, t - Math.round(Number(h) * 3600), false, Number(h) < 30),
  );
  add(`${HOME}\\Downloads\\Photos vacances.zip`, 840_000_000, t - 5 * DAY);
  add(`${HOME}\\Downloads\\mods.rar`, 52_000_000, t - 40 * DAY);
  ["desktop.ini", "page_sauvegardée.html", "config.json", "debug.log", "cache.tmp", "steam_api.dll"].forEach((n, i) => add(`${HOME}\\Downloads\\${n}`, 2_000 + i * 900, t - i * 1800, true));
  out.sort((a, b) => b.modified - a.modified);
  library = out;
  return out;
}

export function demoMediaLibrary(a: Record<string, unknown>) {
  const kind = a.kind as string | undefined;
  return demoLibrary()
    .filter((f) => a.all || !f.junk)
    .filter((f) => !kind || kind === "all" || f.kind === kind)
    .slice(0, Number(a.limit ?? 5000));
}

export function demoMeta(a: Record<string, unknown>) {
  return (a.paths as string[]).map((p) => {
    const i = SONGS.findIndex(([title]) => p.includes(title));
    if (i >= 0) return { path: p, title: SONGS[i][0], artist: SONGS[i][1], album: SONGS[i][2], duration: SONGS[i][3] };
    const dur = /\.(mp4|mov)$/i.test(p) ? 45 + (p.length * 37) % 900 : /kick|ui_|footstep|impact/i.test(p) ? 1.4 : /\.(wav|m4a)$/i.test(p) ? 95 + (p.length * 13) % 200 : null;
    return { path: p, title: null, artist: null, album: null, duration: dur };
  });
}

/** Contenu d'un dossier : sous-dossiers et fichiers de la bibliothèque. */
export function demoDir(a: Record<string, unknown>) {
  const dir = String(a.path).replace(/\\$/, "");
  const prefix = dir.toLowerCase() + "\\";
  const dirs = new Map<string, number>();
  const files: unknown[] = [];
  for (const f of demoLibrary()) {
    if (!f.path.toLowerCase().startsWith(prefix)) continue;
    const rest = f.path.slice(prefix.length);
    if (rest.includes("\\")) {
      const d = rest.split("\\")[0];
      dirs.set(d, Math.max(dirs.get(d) ?? 0, f.modified));
    } else files.push({ name: f.name, path: f.path, dir: false, size: f.size, modified: f.modified, hidden: f.name === "desktop.ini", target: null });
  }
  if (dir.toLowerCase() === `${HOME}\\desktop`.toLowerCase()) {
    files.push({ name: "Discord.lnk", path: `${dir}\\Discord.lnk`, dir: false, size: 2300, modified: nowS() - 9 * DAY, hidden: false, target: "C:\\Apps\\Discord\\Discord.exe" });
    files.push({ name: "Photos été.lnk", path: `${dir}\\Photos été.lnk`, dir: false, size: 1900, modified: nowS() - 3 * DAY, hidden: false, target: `${HOME}\\Pictures\\Plage\\IMG_2409.jpg` });
  }
  return [...[...dirs].map(([name, modified]) => ({ name, path: `${dir}\\${name}`, dir: true, size: null, modified, hidden: false, target: null })), ...files];
}

const HUES = [12, 28, 45, 160, 190, 210, 260, 300, 330];

/** Image de démo : un dégradé façon photo (ciel, collines, soleil). */
export function demoSrc(p: string): string {
  if (!/\.(jpe?g|png|webp|gif)$/i.test(p)) return p;
  let h = 0;
  for (const c of p) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = HUES[h % HUES.length];
  const b = HUES[(h >> 4) % HUES.length];
  const sx = 20 + (h % 60);
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 90'><defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='hsl(${a},70%,62%)'/><stop offset='1' stop-color='hsl(${b},60%,38%)'/></linearGradient></defs><rect width='120' height='90' fill='url(#g)'/><circle cx='${sx}' cy='28' r='10' fill='hsl(48,95%,78%)' opacity='.85'/><path d='M0 70 Q30 ${45 + (h % 15)} 60 66 T120 ${58 + (h % 10)} V90 H0z' fill='hsl(${b},45%,24%)' opacity='.9'/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
