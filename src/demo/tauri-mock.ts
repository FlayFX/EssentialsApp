/**
 * Mode démo web : remplace le cœur natif (Rust) par des données fictives pour
 * pouvoir essayer l'interface dans un navigateur, sur téléphone par exemple.
 * Les fonctions qui demandent vraiment le PC renvoient un message clair.
 */

import { diskHandlers } from "./disk-mock";
import { drawingsHandlers } from "./drawings-mock";
import { demoDir, demoLibrary, demoMediaLibrary, demoMeta, demoSrc } from "./mock-files";
import { demoYoutubeRecent, visionnageMock } from "./visionnage-mock";

const DESKTOP_ONLY = "Disponible dans l'app Windows / macOS / Linux (pas dans la démo web).";

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const now = () => Math.floor(Date.now() / 1000);
const GB = 1024 ** 3;

const DEMO_FILES = [
  "C:\\Users\\Demo\\Documents\\Devis client.pdf", "C:\\Users\\Demo\\Documents\\Budget 2026.xlsx", "C:\\Users\\Demo\\Videos\\EssentialsApp\\Clips\\clip_valorant_ace.mp4",
  "C:\\Users\\Demo\\Pictures\\EssentialsApp\\capture_2111.png", "C:\\Users\\Demo\\Downloads\\facture_ecran.pdf", "C:\\Users\\Demo\\Downloads\\setup_discord.exe",
  "C:\\Riot Games\\VALORANT\\live\\VALORANT.exe", "C:\\Users\\Demo\\Projets\\essentialsapp", "C:\\Users\\Demo\\Projets\\essentialsapp\\README.md",
  "C:\\Users\\Demo\\Music\\playlist chill.m3u", "D:\\Jeux\\Steam\\steamapps\\common\\Counter-Strike Global Offensive", "C:\\Users\\Demo\\Documents\\Notes réunion.docx",
];
const mix = {
  device: "Casque (démo)", volume: 0.62, muted: false, peak: 0, per_app: true,
  apps: [
    { key: "valorant-win64-shipping.exe", name: "Valorant", volume: 0.8, muted: false, peak: 0 },
    { key: "discord.exe", name: "Discord", volume: 0.55, muted: false, peak: 0 },
    { key: "spotify.exe", name: "Spotify", volume: 0.35, muted: false, peak: 0 },
    { key: "chrome.exe", name: "Chrome", volume: 1, muted: true, peak: 0 },
    { key: "system", name: "Sons système", volume: 0.5, muted: false, peak: 0 },
  ],
};

let outs = [
  { id: "1", name: "Casque (Arctis 7)", default: true },
  { id: "2", name: "Enceintes (Realtek Audio)", default: false },
  { id: "3", name: "Écran LG (HDMI)", default: false },
];

let clip = [
  { id: 3, text: "https://github.com/FlayFX/EssentialsApp", at: Date.now() - 60_000, pinned: true },
  { id: 2, text: "Réunion jeudi 14 h : point sur la v0.5", at: Date.now() - 600_000, pinned: false },
  { id: 1, text: "npm run tauri dev", at: Date.now() - 3_600_000, pinned: false },
];


// ---------- Maintenance PC : gestionnaire de tâches, test de débit, état des services ----------
const killed: number[] = [];
const DEMO_APPS: [string, string, string, number, number, number, boolean, boolean][] = [
  // exe, titre, chemin, instances, CPU max, Mo, fenêtre, Windows
  ["chrome", "Google Chrome", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", 18, 9, 2300, true, false],
  ["Discord", "Discord", "C:\\Users\\Demo\\AppData\\Local\\Discord\\app-1.0.9\\Discord.exe", 6, 3, 620, true, false],
  ["Spotify", "Spotify", "C:\\Users\\Demo\\AppData\\Roaming\\Spotify\\Spotify.exe", 5, 2, 410, true, false],
  ["Code", "Visual Studio Code", "C:\\Users\\Demo\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe", 9, 4, 1200, true, false],
  ["VALORANT-Win64-Shipping", "VALORANT", "C:\\Riot Games\\VALORANT\\live\\VALORANT-Win64-Shipping.exe", 1, 28, 3100, true, false],
  ["essentialsapp", "EssentialsApp", "C:\\Program Files\\EssentialsApp\\essentialsapp.exe", 1, 1.5, 180, true, false],
  ["explorer", "Explorateur Windows", "C:\\Windows\\explorer.exe", 1, 0.8, 150, true, true],
  ["steamwebhelper", "Steam Client WebHelper", "C:\\Program Files (x86)\\Steam\\bin\\cef\\steamwebhelper.exe", 7, 1, 380, false, false],
  ["OneDrive", "Microsoft OneDrive", "C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe", 1, 0.5, 90, false, false],
  ["RiotClientServices", "Riot Client", "C:\\Riot Games\\Riot Client\\RiotClientServices.exe", 2, 0.4, 160, false, false],
  ["NVIDIA Share", "NVIDIA Share", "C:\\Program Files\\NVIDIA Corporation\\NVIDIA app\\CEF\\NVIDIA Share.exe", 3, 0.3, 120, false, false],
  ["MsMpEng", "Antimalware Service Executable", "C:\\ProgramData\\Microsoft\\Windows Defender\\MsMpEng.exe", 1, 2, 240, false, false],
  ["svchost", "Processus hôte pour les services Windows", "C:\\Windows\\System32\\svchost.exe", 64, 0.3, 30, false, true],
  ["dwm", "Gestionnaire de fenêtrage", "C:\\Windows\\System32\\dwm.exe", 1, 2.5, 140, false, true],
  ["csrss", "Processus d'exécution client-serveur", "C:\\Windows\\System32\\csrss.exe", 2, 0.2, 6, false, true],
  ["SearchHost", "Recherche", "C:\\Windows\\SystemApps\\SearchHost.exe", 1, 0, 110, false, true],
];
function demoProcs() {
  let pid = 1000;
  const procs = DEMO_APPS.flatMap(([name, title, exe, n, cpu, mb, win, sys]) =>
    Array.from({ length: n }, (_, i) => {
      pid += 4 + ((pid * 7) % 13);
      return {
        pid, parent: i ? pid - 4 : 800, name, exe, title,
        cpu: i === 0 ? rand(cpu * 0.4, cpu) : rand(0, cpu / 4), mem: ((i === 0 ? mb * 0.5 : (mb * 0.5) / n) + rand(0, 20)) * 1024 * 1024,
        disk: Math.random() < 0.15 ? rand(0, 6) * 1024 * 1024 : 0, window: win && i === 0, system: sys,
        protected: ["csrss", "dwm", "essentialsapp"].includes(name),
      };
    }),
  ).filter((p) => !killed.includes(p.pid));
  return { procs, self_pid: procs.find((p) => p.name === "essentialsapp")?.pid ?? 0, cpu_total: rand(14, 38), mem_total: 32 * GB, mem_used: rand(13, 16) * GB };
}

let speedCancel = false;
function demoSpeedtest(ch: { onmessage: (m: unknown) => void }) {
  speedCancel = false;
  const target = { ping: rand(8, 16), jitter: rand(0.8, 3), download: rand(380, 620), upload: rand(160, 280) };
  const base = { mbps: 0, progress: 0, ping: null as number | null, jitter: null as number | null, download: null as number | null, upload: null as number | null };
  return new Promise((resolve, reject) => {
    let t = 0;
    const id = setInterval(() => {
      if (speedCancel) return clearInterval(id), reject("Test annulé.");
      t += 150;
      if (t <= 1500) ch.onmessage({ ...base, phase: "ping", progress: t / 1500, ping: target.ping + rand(-1, 2) });
      else if (t <= 6000) {
        const k = (t - 1500) / 4500;
        Object.assign(base, { ping: target.ping, jitter: target.jitter });
        ch.onmessage({ ...base, phase: "download", progress: k, mbps: target.download * Math.min(1, k * 3) * rand(0.9, 1.06) });
      } else if (t <= 10500) {
        const k = (t - 6000) / 4500;
        base.download = target.download;
        ch.onmessage({ ...base, phase: "upload", progress: k, mbps: target.upload * Math.min(1, k * 3) * rand(0.9, 1.06) });
      } else {
        clearInterval(id);
        base.upload = target.upload;
        ch.onmessage({ ...base, phase: "done", progress: 1 });
        resolve({ ...target, server: "Paris (CDG)", isp: "Orange" });
      }
    }, 150);
  });
}

function demoStatus(c: { id: string; statuspage: string | null }) {
  const official = !!c.statuspage;
  const problem: Record<string, ["degraded" | "down", string]> = {
    discord: ["degraded", "Partial System Outage"],
    sfr: ["down", "Pas de réponse en 6 secondes depuis ton PC."],
  };
  const [status, description] = problem[c.id] ?? ["ok", official ? "All Systems Operational" : "Le site répond normalement depuis ton PC."];
  return {
    id: c.id, source: official ? "official" : "probe", status, description,
    ms: status === "down" ? null : Math.round(rand(40, 380)), reachable: status !== "down", http: status === "down" ? null : 200,
    incidents: c.id === "discord" ? [{ name: "Problèmes de connexion aux salons vocaux", status: "identified", impact: "minor", updated_at: new Date(Date.now() - 1_800_000).toISOString(), url: "", body: "Nous avons identifié la cause et un correctif est en cours de déploiement." }] : [],
    components: c.id === "discord" ? ["Voice", "Europe West"] : [],
  };
}

// ---- Nettoyeur / Pilotes / Démarrage (démo)
const MB = 1024 ** 2;
const cleaned = new Set<string>();
const top = (dir: string, names: string[], size: number) =>
  names.map((n, i) => ({ name: n, path: `${dir}\\${n}`, bytes: size / (i + 1.6), days: 3 + i * 11 }));
const junk = (id: string, label: string, description: string, group: string, emoji: string, bytes: number, files: number, extra: Record<string, unknown> = {}) => ({
  id, label, description, group, emoji, app_icon: null as string | null, exists: true, files, bytes,
  admin: false, opt_in: false, running: null as string | null, note: null as string | null,
  top: top(`C:\\Users\\Demo\\AppData\\Local\\${label.split(" ")[0]}`, ["data_3", "f_00a1b2", "index", "data_1", "f_00c4d9"], bytes / 4), ...extra,
});
const JUNK = [
  junk("user_temp", "Fichiers temporaires", "Fichiers laissés par les programmes et les installations", "windows", "🗂️", 2.4 * GB, 1843, { app_icon: "C:\\Windows\\explorer.exe" }),
  junk("windows_temp", "Temporaires de Windows", "Dossier Windows\\Temp", "windows", "🪟", 612 * MB, 312, { admin: true, app_icon: "C:\\Windows\\explorer.exe" }),
  junk("thumbnails", "Miniatures des images", "Aperçus des photos et vidéos, Windows les recrée au besoin", "windows", "🖼️", 184 * MB, 9),
  junk("windows_update", "Cache de Windows Update", "Mises à jour déjà installées, téléchargées en double", "windows", "🔄", 3.1 * GB, 77, { admin: true }),
  junk("crash_dumps", "Rapports de plantage", "Fichiers créés quand un programme plante", "windows", "💥", 0, 0, { top: [] }),
  junk("logs", "Journaux de Windows", "Fichiers de suivi (.log) de plus d'une semaine", "windows", "📜", 96 * MB, 140, { admin: true }),
  junk("recycle_bin", "Corbeille", "Fichiers que tu as déjà supprimés", "windows", "🗑️", 1.3 * GB, 58, { top: [] }),
  junk("chrome", "Google Chrome", "Cache des pages web (tes mots de passe et ton historique restent)", "browsers", "🟡", 1.2 * GB, 8211, { app_icon: "chrome.exe", running: "Chrome" }),
  junk("edge", "Microsoft Edge", "Cache des pages web (tes mots de passe et ton historique restent)", "browsers", "🔵", 420 * MB, 3120, { app_icon: "msedge.exe" }),
  junk("firefox", "Mozilla Firefox", "Cache des pages web (tes mots de passe et ton historique restent)", "browsers", "🦊", 268 * MB, 1904, { app_icon: "firefox.exe" }),
  junk("discord", "Discord", "Images et vidéos déjà vues dans les salons", "apps", "💬", 730 * MB, 4410, { app_icon: "discord.exe" }),
  junk("spotify", "Spotify", "Musiques gardées en cache (elles se rechargent en streaming)", "apps", "🎵", 2.2 * GB, 610, { app_icon: "spotify.exe" }),
  junk("steam", "Steam", "Cache web et shaders des jeux (recréés au besoin)", "apps", "🎮", 1.6 * GB, 2380, { app_icon: "steam.exe", note: "Le premier lancement d'un jeu peut être un peu plus long." }),
  junk("shaders", "Shaders de la carte graphique", "Cache DirectX / NVIDIA / AMD, recréé par les jeux", "apps", "🖥️", 540 * MB, 1203),
  junk("old_downloads", "Anciens téléchargements", "Fichiers du dossier Téléchargements pas modifiés depuis plus de 90 jours", "optional", "📥", 4.7 * GB, 36,
    { opt_in: true, note: "Ils vont dans la corbeille : tu peux encore les récupérer.", top: [{ name: "Win11_24H2_French_x64.iso", path: "C:\\Users\\Demo\\Downloads\\Win11_24H2_French_x64.iso", bytes: 5.4 * GB, days: 212 }, { name: "setup_jeu.exe", path: "C:\\Users\\Demo\\Downloads\\setup_jeu.exe", bytes: 380 * MB, days: 140 }] }),
];

const ICON_COLORS: [RegExp, string, string][] = [
  [/chrome/i, "#fbbc04", "C"], [/edge/i, "#0c8fd6", "e"], [/firefox/i, "#ff7139", "F"], [/discord/i, "#5865f2", "D"],
  [/spotify/i, "#1db954", "S"], [/steam/i, "#1b2838", "S"], [/explorer/i, "#f5b400", "▤"], [/onedrive/i, "#0364b8", "☁"],
  [/teams/i, "#5b5fc7", "T"], [/nvidia/i, "#76b900", "N"], [/realtek/i, "#2a6ebb", "R"], [/security/i, "#0078d4", "⛨"], [/epic/i, "#2a2a2a", "E"],
];
function demoIcon(path: string): string | null {
  const m = ICON_COLORS.find(([re]) => re.test(path));
  if (!m) return null;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect x="2" y="2" width="44" height="44" rx="11" fill="${m[1]}"/><text x="24" y="33" font-family="Segoe UI,Arial" font-size="24" font-weight="700" fill="#fff" text-anchor="middle">${m[2]}</text></svg>`;
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
}

const drv = (name: string, cls: string, manufacturer: string, version: string, date: string, extra: Record<string, unknown> = {}) =>
  ({ name, class: cls, manufacturer, version, date, provider: manufacturer, device_id: `PCI\\${name.replace(/\W+/g, "_")}`, error_code: 0, ...extra });
const DRIVERS = [
  drv("NVIDIA GeForce RTX 4070", "Display", "NVIDIA", "32.0.15.6614", "2025-10-28"),
  drv("Realtek High Definition Audio", "MEDIA", "Realtek", "6.0.9549.1", "2023-06-12"),
  drv("NVIDIA High Definition Audio", "MEDIA", "NVIDIA", "1.4.2.6", "2025-01-09"),
  drv("Realtek PCIe 2.5GbE Family Controller", "Net", "Realtek", "10.61.1004.2022", "2022-10-04"),
  drv("Intel(R) Wi-Fi 6E AX211 160MHz", "Net", "Intel Corporation", "23.60.0.10", "2025-03-14"),
  drv("Intel(R) Wireless Bluetooth(R)", "Bluetooth", "Intel Corporation", "22.250.0.2", "2023-09-01"),
  drv("AMD SMBus", "System", "Advanced Micro Devices, Inc", "5.12.0.38", "2021-02-08"),
  drv("AMD GPIO Controller", "System", "Advanced Micro Devices, Inc", "2.2.0.130", "2024-05-21"),
  drv("Port racine USB 3.0", "USB", "(Contrôleur USB standard)", "10.0.22621.1", "2006-06-21", { provider: "Microsoft" }),
  drv("Concentrateur USB générique", "USB", "(Concentrateur USB standard)", "10.0.22621.3672", "2006-06-21", { provider: "Microsoft" }),
  drv("Samsung SSD 990 PRO 2TB", "DiskDrive", "(Lecteurs de disque standard)", "10.0.22621.3672", "2006-06-21", { provider: "Microsoft" }),
  drv("Contrôleur NVM Express standard", "SCSIAdapter", "Contrôleur NVM Express standard", "10.0.22621.3672", "2006-06-21", { provider: "Microsoft" }),
  drv("Souris HID", "Mouse", "Microsoft", "10.0.22621.1", "2006-06-21", { provider: "Microsoft" }),
  drv("Manette Xbox", "XnaComposite", "Microsoft", "10.0.22621.1", "2006-06-21", { provider: "Microsoft" }),
  drv("Logitech BRIO", "Camera", "Logitech", "1.0.85.0", "2019-03-11"),
  drv("HP DeskJet 2700 series", "Printer", "HP", "48.4.4542.18069", "2018-09-12"),
  drv("Périphérique inconnu", "", "", "", "", { error_code: 28, provider: "" }),
];

const st = (id: string, name: string, publisher: string, path: string, impact: string, enabled = true, all_users = false) =>
  ({ id, name, entry: name, publisher, command: `"${path}" --autostart`, path, enabled, impact, size: 0, all_users });
const STARTUP = [
  st("hkcu_run|Discord", "Discord", "Discord Inc.", "C:\\Users\\Demo\\AppData\\Local\\Discord\\Update.exe discord", "high"),
  st("hkcu_run|Spotify", "Spotify", "Spotify Ltd", "C:\\Users\\Demo\\AppData\\Roaming\\Spotify\\Spotify.exe", "high"),
  st("hkcu_run|Steam", "Steam", "Valve Corporation", "C:\\Program Files (x86)\\Steam\\steam.exe", "high", false),
  st("hkcu_run|OneDrive", "Microsoft OneDrive", "Microsoft Corporation", "C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe", "high"),
  st("hklm_run|SecurityHealth", "Notification de Sécurité Windows", "Microsoft Corporation", "C:\\Windows\\System32\\SecurityHealthSystray.exe", "low", true, true),
  st("hklm_run|RtkAudUService", "Realtek HD Audio Universal Service", "Realtek Semiconductor", "C:\\Windows\\System32\\RtkAudUService64.exe", "medium", true, true),
  st("hkcu_run|EpicGamesLauncher", "Epic Games Launcher", "Epic Games, Inc.", "C:\\Program Files (x86)\\Epic Games\\Launcher\\EpicGamesLauncher.exe", "high", false),
  st("user_folder|NVIDIA Broadcast.lnk", "NVIDIA Broadcast", "NVIDIA Corporation", "C:\\Program Files\\NVIDIA Corporation\\NVIDIA Broadcast\\NVIDIA Broadcast.exe", "medium"),
];


// ---------- Sobriété : mémoire de l'app, veille des pages web, mode jeu ----------
let demoWebSleeping = 0;
let demoGameMode = true;

/** Bibliothèque de jeux de la démo : vrais identifiants Steam (jaquettes en ligne), les autres boutiques sans image. */
function demoGames() {
  const steam = (appid: number, name: string, process: string, dir: string) => {
    const b = `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}`;
    return { name, path: `steam://rungameid/${appid}`, args: "", process, source: "Steam", image: `${b}/header.jpg`, last_used: 0,
      cover: `${b}/library_600x900.jpg`, hero: `${b}/library_hero.jpg`, logo: `${b}/logo.png`, dir: `D:\\SteamLibrary\\steamapps\\common\\${dir}`, appid: String(appid) };
  };
  const other = (name: string, source: string, path: string, process: string, dir: string, args = "") =>
    ({ name, path, args, process, source, image: "", last_used: 0, cover: "", hero: "", logo: "", dir, appid: "" });
  const epic = (name: string, app: string, process: string) => other(name, "Epic", `com.epicgames.launcher://apps/${app}?action=launch&silent=true`, process, `C:\\Program Files\\Epic Games\\${name.replace(/[^\w ]/g, "")}`);
  const riot = "C:\\Riot Games\\Riot Client\\RiotClientServices.exe";
  return [
    steam(730, "Counter-Strike 2", "cs2.exe", "Counter-Strike Global Offensive"),
    steam(1086940, "Baldur's Gate 3", "bg3.exe", "Baldurs Gate 3"),
    steam(1091500, "Cyberpunk 2077", "Cyberpunk2077.exe", "Cyberpunk 2077"),
    steam(1245620, "ELDEN RING", "eldenring.exe", "ELDEN RING"),
    steam(1145350, "Hades II", "Hades2.exe", "Hades II"),
    steam(367520, "Hollow Knight", "hollow_knight.exe", "Hollow Knight"),
    steam(413150, "Stardew Valley", "Stardew Valley.exe", "Stardew Valley"),
    steam(1172470, "Apex Legends", "r5apex.exe", "Apex Legends"),
    epic("Rocket League", "Sugar%3A9773aa1aa54f4f7b80e44bef04986cea%3ASugar", "RocketLeague.exe"),
    epic("Fortnite", "fn%3A4fe75bbc5a674f4f9b356b5c90567da5%3AFortnite", "FortniteClient-Win64-Shipping.exe"),
    epic("Alan Wake 2", "dc9d2e595d0e4650b35d659f90d41059%3A4f0c34d469bb47b2bcf5b377f47ccfe3%3ADawnwalker", "AlanWake2.exe"),
    other("VALORANT", "Riot", riot, "VALORANT-Win64-Shipping.exe", "", "--launch-product=valorant --launch-patchline=live"),
    other("League of Legends", "Riot", riot, "League of Legends.exe", "", "--launch-product=league_of_legends --launch-patchline=live"),
    other("Forza Horizon 5", "Xbox", "%SystemRoot%\\explorer.exe", "ForzaHorizon5.exe", "D:\\XboxGames\\Forza Horizon 5\\Content", "shell:AppsFolder\\Microsoft.624F8B84B80_8wekyb3d8bbwe!Game"),
    other("Halo Infinite", "Xbox", "%SystemRoot%\\explorer.exe", "HaloInfinite.exe", "D:\\XboxGames\\Halo Infinite\\Content", "shell:AppsFolder\\Microsoft.254428597CFE2_8wekyb3d8bbwe!Game"),
    other("The Witcher 3: Wild Hunt", "GOG", "C:\\GOG Games\\The Witcher 3 Wild Hunt\\bin\\x64\\witcher3.exe", "witcher3.exe", "C:\\GOG Games\\The Witcher 3 Wild Hunt"),
    other("Disco Elysium", "GOG", "C:\\GOG Games\\Disco Elysium\\disco.exe", "disco.exe", "C:\\GOG Games\\Disco Elysium"),
    other("Assassin's Creed Mirage", "Ubisoft", "uplay://launch/13227/0", "ACMirage.exe", "C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\games\\Assassin's Creed Mirage"),
    other("Rainbow Six Siege", "Ubisoft", "uplay://launch/635/0", "RainbowSix.exe", "C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\games\\Tom Clancy's Rainbow Six Siege"),
  ];
}

const handlers: Record<string, (args: Record<string, unknown>) => unknown> = {
  ...diskHandlers,
  ...drawingsHandlers,
  app_memory: () => ({ bytes: Math.round((demoWebSleeping ? 268 : 412) * 1024 ** 2 + rand(-6, 6) * 1024 ** 2), processes: demoWebSleeping ? 7 : 11, web_views: demoWebSleeping ? 1 : 3, sleeping: demoWebSleeping }),
  web_sleep_config: () => null,
  web_sleep_now: () => {
    const n = demoWebSleeping ? 0 : 2;
    demoWebSleeping += n;
    return n;
  },
  game_mode_status: () => ({ active: false, enabled: demoGameMode }),
  game_mode_config: (a) => ((demoGameMode = !!a.enabled), { active: false, enabled: demoGameMode }),
  // Titres des pages web (pastilles de non-lus de l'app Social).
  web_title: (a) => ({ whatsapp: "(3) WhatsApp", discord: "(12) Discord | Amis" } as Record<string, string>)[String(a.id).replace(/^(sb|hub)-/, "").replace(/-.*$/, "")] ?? null,
  system_info: () => ({ os: "Windows", os_version: "11 Pro (démo)", host: "PC-GAMER", cpu: "AMD Ryzen 7 7800X3D", cores: 16, uptime: 3 * 3600 + 1240 }),
  media_now: () => ({ app: "Spotify", title: "Blinding Lights", artist: "The Weeknd", album: "After Hours", playing: true, position_ms: 74000, duration_ms: 200000, spotify: true,
    cover: "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff2d55"/><stop offset="1" stop-color="#5e17eb"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><circle cx="150" cy="150" r="70" fill="none" stroke="#fff" stroke-width="10" opacity=".8"/></svg>') }),
  media_control: () => null,
  setup_shortcut: () => "C:\\Users\\demo\\Desktop\\Setup.lnk",
  launch_setup: () => null,
  system_details: () => ({
    cores: Array.from({ length: 12 }, () => rand(2, 60)), freq_mhz: 4200, swap_used: 2 * GB, swap_total: 8 * GB,
    procs_cpu: [{ name: "chrome", cpu: rand(4, 12), mem: 2.1 * GB, count: 24 }, { name: "Discord", cpu: rand(1, 4), mem: 0.6 * GB, count: 6 }, { name: "Spotify", cpu: rand(0, 3), mem: 0.4 * GB, count: 5 }],
    procs_mem: [{ name: "chrome", cpu: 8, mem: 2.1 * GB, count: 24 }, { name: "Code", cpu: 2, mem: 1.2 * GB, count: 12 }, { name: "Discord", cpu: 2, mem: 0.6 * GB, count: 6 }],
    net_rx: rand(20, 900) * 1024, net_tx: rand(5, 120) * 1024,
    gpus: [{ name: "NVIDIA GeForce RTX 4070", vendor: "NVIDIA", usage: rand(3, 40), mem_used: 3.1 * GB, mem_total: 12 * GB, power: rand(25, 120), power_limit: 200, clock: rand(600, 2600), clock_mem: 10501 }],
    nvidia_smi: true,
  }),
  process_list: () => demoProcs(),
  process_kill: (a) => {
    const pids = a.pids as number[];
    killed.push(...pids);
    return { killed: pids.length, failed: 0, message: null };
  },
  speedtest_run: (a) => demoSpeedtest(a.onProgress as { onmessage: (m: unknown) => void }),
  speedtest_cancel: () => ((speedCancel = true), null),
  services_status: (a) => new Promise((res) => setTimeout(() => res((a.checks as { id: string; statuspage: string | null }[]).map(demoStatus)), 700)),
  system_stats: () => ({ cpu_usage: rand(6, 38), mem_total: 32 * GB, mem_used: rand(11, 15) * GB }),
  list_disks: () => [
    { name: "Système", mount: "C:\\", total: 1000 * GB, available: 312 * GB },
    { name: "Jeux", mount: "D:\\", total: 2000 * GB, available: 1404 * GB },
  ],
  scan_junk: () => JUNK.map((j) => ({ ...j, bytes: cleaned.has(j.id) ? 0 : j.bytes, files: cleaned.has(j.id) ? 0 : j.files, top: cleaned.has(j.id) ? [] : j.top })),
  clean_junk: async (a) => {
    await new Promise((r) => setTimeout(r, 700));
    return (a.ids as string[]).map((id) => {
      const j = JUNK.find((x) => x.id === id);
      cleaned.add(id);
      return { id, deleted_files: Math.round((j?.files ?? 0) * 0.97), freed_bytes: (j?.bytes ?? 0) * 0.96, skipped: j?.running ? 14 : 2, note: null };
    });
  },
  exe_icon: (a) => demoIcon(String(a.path)),
  drivers_list: () => DRIVERS,
  drivers_check_updates: async () => {
    await new Promise((r) => setTimeout(r, 1500));
    return [
      { id: "6b3f1c2a-1111-4c1e-9a8b-0d2f3e4a5b6c", title: "Realtek Semiconductor Corp. - Net - 10.68.815.2023", model: "Realtek PCIe 2.5GbE Family Controller", manufacturer: "Realtek Semiconductor Corp.", class: "Net", date: "2025-08-15", size: 2.1 * 1024 ** 2 },
      { id: "7c4a2d3b-2222-4d2f-8b9c-1e3f4a5b6c7d", title: "Intel - Bluetooth - 23.100.1.1", model: "Intel(R) Wireless Bluetooth(R)", manufacturer: "Intel", class: "Bluetooth", date: "2025-06-02", size: 11.4 * 1024 ** 2 },
    ];
  },
  drivers_restore_point: async () => (await new Promise((r) => setTimeout(r, 800)), "ok"),
  drivers_install_updates: async (a) => (await new Promise((r) => setTimeout(r, 1500)), { installed: (a.ids as string[]).length, failed: 0, reboot: true }),
  startup_list: () => STARTUP,
  startup_set: (a) => {
    const it = STARTUP.find((s) => s.id === a.id);
    if (it) it.enabled = !!a.enabled;
    return null;
  },
  list_system_tools: () => [
    { id: "taskmgr", label: "Gestionnaire des tâches" }, { id: "devmgmt", label: "Gestionnaire de périphériques" },
    { id: "control", label: "Panneau de configuration" }, { id: "services", label: "Services" },
  ],
  user_folders: () => [
    { id: "home", label: "Dossier personnel", path: "C:\\Users\\Demo" }, { id: "desktop", label: "Bureau", path: "C:\\Users\\Demo\\Desktop" },
    { id: "documents", label: "Documents", path: "C:\\Users\\Demo\\Documents" }, { id: "downloads", label: "Téléchargements", path: "C:\\Users\\Demo\\Downloads" },
    { id: "pictures", label: "Images", path: "C:\\Users\\Demo\\Pictures" }, { id: "videos", label: "Vidéos", path: "C:\\Users\\Demo\\Videos" }, { id: "music", label: "Musique", path: "C:\\Users\\Demo\\Music" },
  ],
  recent_files: () => ["Devis client.pdf", "Budget 2026.xlsx", "Montage vlog.mp4", "Notes réunion.docx", "Logo final.png", "Sauvegarde.zip"]
    .map((n, i) => ({ name: n, path: `C:\\Users\\Demo\\Documents\\${n}`, modified: now() - i * 5400, size: 1e6, dir: false })),
  list_images: () => demoLibrary().filter((f) => f.kind === "photo"),
  dev_status: () => ({ available: true, branch: "main", head: "280eb57 Setups: no duplicate games", behind: 2, changes: ["Paramètres : bouton Récupérer les nouveautés", "Setups : plus de doublons dans les jeux"], dirty: false }),
  games_list: () => demoGames(),
  process_running: () => [],
  apps_recent: () => ["Discord", "Spotify", "Google Chrome", "Visual Studio Code", "OBS Studio"].map((n, i) => ({ name: n, path: `C:\\Apps\\${n}.lnk`, args: "", process: `${n.split(" ")[0]}.exe`, source: "Récent", image: "", last_used: now() - i * 7200 })),
  apps_installed: () => ["7-Zip", "Discord", "Google Chrome", "OBS Studio", "Spotify", "Steam", "VibranceGUI", "Visual Studio Code"].map((n) => ({ name: n, path: `C:\\Apps\\${n}.lnk`, args: "", process: `${n.split(" ")[0]}.exe`, source: "Menu Démarrer", image: "", last_used: 0 })),
  dir_list: (a) => demoDir(a),
  media_library: (a) => demoMediaLibrary(a),
  media_meta: (a) => demoMeta(a),
  clipboard_get_files: () => ({ paths: [], cut: false }),
  finder_search: (a) => {
    const raw = String(a.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const exts = raw.filter((w) => w.startsWith("ext:")).flatMap((w) => w.slice(4).split(","));
    const q = raw.filter((w) => !w.includes(":"));
    const all = [...DEMO_FILES.map((p, i) => ({ path: p, size: /\.\w+$/.test(p) ? (i + 1) * 734_003 : null, modified: now() - i * 7200, junk: false })), ...demoLibrary()];
    const hits = all.filter((f) => {
      const name = f.path.toLowerCase().split("\\").pop()!;
      return (!a.clean || !f.junk) && q.every((w) => name.includes(w)) && (!exts.length || exts.some((e) => name.endsWith("." + e)));
    });
    return {
      results: hits.slice(0, Number(a.limit ?? 50)).map((f) => ({ name: f.path.split("\\").pop(), path: f.path, dir: !/\.\w+$/.test(f.path), size: f.size, modified: f.modified })),
      total: hits.length, indexed: 1_284_512, building: false, took_ms: 4,
    };
  },
  finder_status: () => ({ indexed: 1_284_512, building: false, scanned: 1_284_512, built_at: now(), took_ms: 41_000 }),
  audio_mixer: () => {
    mix.peak = Math.random() * 0.6;
    mix.apps.forEach((x) => (x.peak = x.key === "system" ? 0 : Math.random() * 0.8));
    return mix;
  },
  audio_outputs: () => outs,
  audio_set_output: (a) => ((outs = outs.map((o) => ({ ...o, default: o.id === a.id }))), null),
  audio_set: (a) => {
    const t = a.key === "master" ? mix : mix.apps.find((x) => x.key === a.key);
    if (t && typeof a.volume === "number") t.volume = a.volume;
    if (t && typeof a.muted === "boolean") t.muted = a.muted;
    return null;
  },
  clipboard_history: () => clip,
  clipboard_copy: () => null,
  clipboard_pin: (a) => ((clip = clip.map((c) => (c.id === a.id ? { ...c, pinned: !!a.pinned } : c))), null),
  clipboard_delete: (a) => ((clip = clip.filter((c) => c.id !== a.id)), null),
  clipboard_clear: () => ((clip = clip.filter((c) => c.pinned)), null),
  clipboard_is_paused: () => false,
  claude_status: () => ({ claude_code_found: false, projects: 0 }),
  claude_sessions: () => [],
  project_git_summary: () => ({
    is_repo: true, branch: "main", total_commits: 42, first_commit: now() - 30 * 86400, last_commit: now() - 3600,
    estimated_minutes: 1860, sessions: 14, commits_7d: 9, uncommitted_files: 3,
    recent: ["Bureau façon HUD", "Capture de zone", "Apps et modules", "Thèmes", "Premier lancement"]
      .map((m, i) => ({ hash: `a1b2c${i}d`, message: m, author: "FlayFX", date: now() - i * 86400 })),
  }),
  screenshot_dir: () => "C:\\Users\\Demo\\Pictures\\Screenshots\\EssentialsApp",
  screenshot_windows: () => [],
  screenshot_get_hotkey: () => "PrintScreen",
  phone_status: () => ({ adb: true, scrcpy: true, devices: [{ id: "R58M12345", state: "device", model: "Galaxy S24", battery: 76, charging: false, storage_used: 92 * GB, storage_total: 256 * GB }] }),
  tools_status: () => ({ ffmpeg: "ffmpeg", ffprobe: "ffprobe", ytdlp: "yt-dlp" }),
  record_status: () => ({ recording: false, since: 0, path: null, replay: false, replay_seconds: 0 }),
  audio_devices: () => ["Microphone (Realtek Audio)", "Mixage stéréo (Realtek Audio)"],
  media_list: () => [],
  media_dir: () => "C:\\Users\\Demo\\Videos\\EssentialsApp",
  hotkey_get_all: () => ({ screenshot: "PrintScreen", clip: "Alt+F10", record: "Alt+F9" }),
  ytdlp_info: () => ({ title: "Vidéo d'exemple (démo)", uploader: "Chaîne démo", duration: 754, thumbnail: "", site: "Youtube", heights: [2160, 1080, 720, 480] }),
  mood_monitors: () => [
    { index: 0, name: "Écran principal", x: 0, y: 0, width: 2560, height: 1440, primary: true, scale: 1.25, work_width: 2560, work_height: 1392 },
    { index: 1, name: "Écran 2", x: 2560, y: 180, width: 1920, height: 1080, primary: false, scale: 1, work_width: 1920, work_height: 1032 },
  ],
  spotify_engine_state: () => ({ connected: true, connecting: false, saved_login: true, username: "demo", device_name: "EssentialsApp (PC)", device_id: "demo-pc", active: false, playing: false, track: null, position_ms: 0, position_at: 0, volume: 62, shuffle: false, repeat: "off", error: "", supported: true }),
  spotify_engine_connect: () => ({ connected: true, connecting: false, saved_login: true, username: "demo", device_name: "EssentialsApp (PC)", device_id: "demo-pc", active: false, playing: false, track: null, position_ms: 0, position_at: 0, volume: 62, shuffle: false, repeat: "off", error: "", supported: true }),
  spotify_engine_cmd: () => null,
  spotify_engine_stop: () => null,
  spotify_players: () => ({ spotify: true, spotifast: true, chosen: "auto" }),
  spotify_player_set: () => null,
  mood_min_sizes: (a) => ((a.processes as string[]) ?? []).filter((p) => /discord|spotify/i.test(p)).map((p) => (/discord/i.test(p) ? { process: "Discord.exe", width: 940, height: 500, scale: 1 } : { process: "Spotify.exe", width: 1000, height: 750, scale: 1 })),
  mood_window_rects: () => [{ process: "Discord.exe", title: "Discord", monitor: 1, x: 0, y: 0, w: 0.585, h: 1, maximized: false }, { process: "Spotify.exe", title: "Spotify Premium", monitor: 1, x: 0.585, y: 0, w: 0.415, h: 1, maximized: false }],
  mood_windows: () => [{ process: "Discord.exe", title: "Discord" }, { process: "Spotify.exe", title: "Spotify Premium" }, { process: "msedge.exe", title: "Tracker" }],
  power_plans: () => [{ guid: "381b4222-f694-41f0-9685-ff5bb260df2e", name: "Utilisation normale", active: true }, { guid: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c", name: "Performances élevées", active: false }, { guid: "a1841308-3541-4fab-bc81-f71556f20b4a", name: "Économie d'énergie", active: false }],
  visionnage_fetch: (a) => visionnageMock(String(a.url)),
  "plugin:dialog|open": () => null,
  "plugin:dialog|save": () => null,
  "plugin:event|listen": () => Math.floor(Math.random() * 1e6),
  "plugin:event|unlisten": () => null,
  "plugin:event|emit": () => null,
  "plugin:event|emit_to": () => null,
};

/** Commandes qui n'ont pas de sens hors du PC. */
const DESKTOP = /^(ytdlp_download|record_start|record_stop|clips_|clip_save|video_|image_|tool_install|mood_run|hotkey_set|hotkey_clear|wallpaper_import|job_cancel|drivers_|startup_|power_|open_windows_settings|phone_mirror|phone_connect|web_|overlay_|screenshot_(region|capture|copy|upload|set_hotkey|save|delete|read)|project_run|project_open_editor|launch_path|open_this_pc|files_paste|files_trash|file_rename|folder_create|archive_extract|file_properties|clipboard_set_files|plugin:drag|spotify_launch|reveal_path|finder_reindex|dev_launcher|dev_update|audio_set_app_output|game_art|open_system_tool|oauth_listen|clipboard_set_paused|read_text_file|write_text_file)/;

let cb = 1;
(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
  metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
  transformCallback: () => cb++,
  unregisterCallback: () => {},
  convertFileSrc: (p: string) => demoSrc(p),
  async invoke(cmd: string, args: Record<string, unknown> = {}) {
    if (cmd === "open_url") return null;
    if (handlers[cmd]) return handlers[cmd](args);
    if (DESKTOP.test(cmd)) throw DESKTOP_ONLY;
    return null;
  },
};

(window as unknown as { __TAURI_EVENT_PLUGIN_INTERNALS__: unknown }).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
  unregisterListener: () => {},
};

// Premier lancement de la démo : quelques apps en plus et un exemple de projet.
try {
  if (!localStorage.getItem("essentials.demo.seeded")) {
    localStorage.setItem("essentials.demo.seeded", "1");
    localStorage.setItem("essentials.apps.installed", JSON.stringify(["systeme", "fichiers", "organisation", "claude", "captures", "spotify", "social", "visionnage"]));
    localStorage.setItem("essentials.data.tasks", JSON.stringify([
      { id: "t1", text: "Tester l'app sur Windows", done: false, date: new Date().toISOString().slice(0, 10) },
      { id: "t2", text: "Choisir la licence (MIT ou GPL)", done: false },
      { id: "t3", text: "Installer l'app GitHub Claude", done: true },
    ]));
    localStorage.setItem("essentials.data.claude.projects", JSON.stringify([{
      id: "p1", name: "EssentialsApp", path: "C:\\Projets\\EssentialsApp", command: "npm run tauri dev", claudeLinks: [],
      status: "en-cours", progress: 55, notes: "- Fait : apps, modules, thèmes, captures\n- À faire : tests Windows, pilotes", time: [], running: null,
      color: "#4f8cff", createdAt: Date.now(),
    }]));
  }
} catch {
  /* stockage indisponible : la démo marche quand même */
}

// Démo : l'app YouTube avec une clé fictive (tendances simulées) et quelques vidéos à reprendre.
if (localStorage.getItem("essentials.module.youtube.apiKey") === null) {
  localStorage.setItem("essentials.module.youtube.apiKey", JSON.stringify("demo-cle-fictive"));
  localStorage.setItem("essentials.module.youtube.recent", JSON.stringify(demoYoutubeRecent()));
  localStorage.setItem("essentials.module.youtube.searches", JSON.stringify(["recette pâtes carbonara", "lofi pour travailler"]));
}

// Démo : quelques setups prêts à essayer sur l'Accueil.
import { newMood, templates } from "../shared/moods";
if (localStorage.getItem("essentials.data.moods") === null) {
  localStorage.setItem("essentials.data.moods", JSON.stringify(templates().map((t) => newMood(t))));
}

// Démo : une bibliothèque de jeux déjà vécue (favoris, temps de jeu, carrousel, un jeu ajouté à la main).
import { gameId } from "../shared/games";
if (localStorage.getItem("essentials.data.games.meta") === null) {
  const day = 86400000;
  const t = Date.now();
  const all = demoGames();
  const id = (name: string) => gameId(all.find((g) => g.name === name)!);
  const minecraft = { name: "Minecraft", path: "C:\\XboxGames\\Minecraft Launcher\\Content\\Minecraft.exe", args: "", process: "Minecraft.exe", source: "Manuel", image: "", last_used: 0 };
  localStorage.setItem("essentials.data.games.manual", JSON.stringify([minecraft]));
  const meta: Record<string, Record<string, unknown>> = {
    [id("Counter-Strike 2")]: { favorite: true, inCarousel: true, carouselOrder: 0, playMinutes: 3126, lastPlayed: t - 3 * 3600000, addedAt: t - 200 * day },
    [id("VALORANT")]: { favorite: true, inCarousel: true, carouselOrder: 1, playMinutes: 1874, lastPlayed: t - day, addedAt: t - 160 * day, outline: "fire" },
    [id("Baldur's Gate 3")]: { inCarousel: true, carouselOrder: 2, playMinutes: 412, lastPlayed: t - 2 * day, addedAt: t - 40 * day },
    [id("Hades II")]: { favorite: true, inCarousel: true, carouselOrder: 3, playMinutes: 96, lastPlayed: t - 5 * day, addedAt: t - 9 * day },
    [id("Rocket League")]: { inCarousel: true, carouselOrder: 4, playMinutes: 640, lastPlayed: t - 12 * day, addedAt: t - 300 * day },
    [id("Forza Horizon 5")]: { inCarousel: true, carouselOrder: 5, playMinutes: 205, lastPlayed: t - 20 * day, addedAt: t - 90 * day },
    [id("ELDEN RING")]: { inCarousel: true, carouselOrder: 6, playMinutes: 7310, lastPlayed: t - 30 * day, addedAt: t - 400 * day },
    [id("Stardew Valley")]: { favorite: true, playMinutes: 2290, lastPlayed: t - 45 * day, addedAt: t - 500 * day },
    [id("The Witcher 3: Wild Hunt")]: { playMinutes: 4400, lastPlayed: t - 120 * day, addedAt: t - 700 * day },
    [id("Rainbow Six Siege")]: { hidden: true, addedAt: t - 350 * day },
    [gameId(minecraft)]: { inCarousel: true, carouselOrder: 7, playMinutes: 860, lastPlayed: t - 8 * day, addedAt: t - 3 * day },
  };
  localStorage.setItem("essentials.data.games.meta", JSON.stringify(meta));
}
