/**
 * Mode démo web : remplace le cœur natif (Rust) par des données fictives pour
 * pouvoir essayer l'interface dans un navigateur, sur téléphone par exemple.
 * Les fonctions qui demandent vraiment le PC renvoient un message clair.
 */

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

function diskTree(path: string, depth: number): unknown {
  const names = ["Windows", "Program Files", "Users", "Jeux", "ProgramData", "Steam", "Vidéos", "Téléchargements", "Projets", "Temp"];
  const children = depth > 0
    ? names.map((n, i) => ({ ...(diskTree(`${path}\\${n}`, depth - 1) as object), name: n, size: Math.round((names.length - i) ** 2 * rand(1, 4) * GB) }))
    : ["film.mkv", "jeu.pak", "archive.zip", "photo.raw", "setup.exe"].map((n, i) => ({ name: n, path: `${path}\\${n}`, size: Math.round((6 - i) * rand(0.2, 2) * GB), files: 1, is_dir: false, grouped: false, children: [] }));
  const size = (children as { size: number }[]).reduce((a, c) => a + c.size, 0);
  return { name: path, path, size, files: Math.round(size / 3e6), is_dir: true, grouped: false, children };
}

const handlers: Record<string, (args: Record<string, unknown>) => unknown> = {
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
    gpus: [{ name: "NVIDIA GeForce RTX 4070", vendor: "NVIDIA", usage: rand(3, 40), mem_used: 3.1 * GB, mem_total: 12 * GB, temp: rand(42, 61), power: rand(25, 120), power_limit: 200, fan: rand(0, 45), clock: rand(600, 2600), clock_mem: 10501 }],
    sensors: [
      { hardware: "AMD Ryzen 7 7800X3D", label: "Core (Tctl/Tdie)", value: rand(45, 68), max: 82, kind: "temp" },
      { hardware: "NVIDIA GeForce RTX 4070", label: "GPU Core", value: rand(42, 61), max: 71, kind: "temp" },
      { hardware: "Samsung SSD 990 PRO", label: "Temperature", value: rand(35, 48), max: 55, kind: "temp" },
      { hardware: "Nuvoton NCT6799D", label: "Fan #2", value: rand(700, 1300), max: 1600, kind: "fan" },
    ],
    lhm: true, nvidia_smi: true,
  }),
  system_stats: () => ({ cpu_usage: rand(6, 38), mem_total: 32 * GB, mem_used: rand(11, 15) * GB }),
  list_disks: () => [
    { name: "Système", mount: "C:\\", total: 1000 * GB, available: 312 * GB },
    { name: "Jeux", mount: "D:\\", total: 2000 * GB, available: 1404 * GB },
  ],
  scan_junk: () => [
    { id: "user_temp", label: "Fichiers temporaires", description: "Dossier temporaire de l'utilisateur", path: "%TEMP%", exists: true, files: 1843, bytes: 2.4 * GB },
    { id: "windows_temp", label: "Temporaires Windows", description: "C:\\Windows\\Temp", path: "C:\\Windows\\Temp", exists: true, files: 312, bytes: 0.6 * GB },
    { id: "inet_cache", label: "Cache Internet (Edge / IE)", description: "Fichiers Internet temporaires", path: "INetCache", exists: true, files: 5210, bytes: 0.9 * GB },
  ],
  clean_junk: (a) => (a.ids as string[]).map((id) => ({ id, deleted_files: 500, freed_bytes: 0.8 * GB, skipped: 3 })),
  list_system_tools: () => [
    { id: "taskmgr", label: "Gestionnaire des tâches" }, { id: "devmgmt", label: "Gestionnaire de périphériques" },
    { id: "control", label: "Panneau de configuration" }, { id: "services", label: "Services" },
  ],
  disk_scan: (a) => diskTree(String(a.path), 2),
  user_folders: () => [
    { id: "home", label: "Dossier personnel", path: "C:\\Users\\Demo" }, { id: "desktop", label: "Bureau", path: "C:\\Users\\Demo\\Desktop" },
    { id: "documents", label: "Documents", path: "C:\\Users\\Demo\\Documents" }, { id: "downloads", label: "Téléchargements", path: "C:\\Users\\Demo\\Downloads" },
    { id: "pictures", label: "Images", path: "C:\\Users\\Demo\\Pictures" }, { id: "videos", label: "Vidéos", path: "C:\\Users\\Demo\\Videos" },
  ],
  recent_files: () => ["Devis client.pdf", "Budget 2026.xlsx", "Montage vlog.mp4", "Notes réunion.docx", "Logo final.png", "Sauvegarde.zip"]
    .map((n, i) => ({ name: n, path: `C:\\Users\\Demo\\Documents\\${n}`, modified: now() - i * 5400, size: 1e6, dir: false })),
  list_images: () => [],
  dev_status: () => ({ available: true, branch: "main", head: "280eb57 Setups: no duplicate games", behind: 2, changes: ["Paramètres : bouton Récupérer les nouveautés", "Setups : plus de doublons dans les jeux"], dirty: false }),
  games_list: () => [
    { name: "Counter-Strike 2", path: "steam://rungameid/730", args: "", process: "cs2.exe", source: "Steam", image: "", last_used: 0 },
    { name: "Rocket League", path: "com.epicgames.launcher://apps/rl", args: "", process: "RocketLeague.exe", source: "Epic", image: "", last_used: 0 },
    { name: "VALORANT", path: "C:\\Riot Games\\Riot Client\\RiotClientServices.exe", args: "--launch-product=valorant --launch-patchline=live", process: "VALORANT-Win64-Shipping.exe", source: "Riot", image: "", last_used: 0 },
  ],
  apps_recent: () => ["Discord", "Spotify", "Google Chrome", "Visual Studio Code", "OBS Studio"].map((n, i) => ({ name: n, path: `C:\\Apps\\${n}.lnk`, args: "", process: `${n.split(" ")[0]}.exe`, source: "Récent", image: "", last_used: now() - i * 7200 })),
  apps_installed: () => ["7-Zip", "Discord", "Google Chrome", "OBS Studio", "Spotify", "Steam", "VibranceGUI", "Visual Studio Code"].map((n) => ({ name: n, path: `C:\\Apps\\${n}.lnk`, args: "", process: `${n.split(" ")[0]}.exe`, source: "Menu Démarrer", image: "", last_used: 0 })),
  dir_list: (a) => DEMO_FILES.filter((p) => p.toLowerCase().startsWith(String(a.path).toLowerCase() + "\\") && !p.slice(String(a.path).length + 1).includes("\\"))
    .map((p, i) => ({ name: p.split("\\").pop(), path: p, dir: !/\.\w+$/.test(p), size: 1_200_000 + i * 50_000, modified: now() - i * 3600 })),
  clipboard_get_files: () => ({ paths: [], cut: false }),
  finder_search: (a) => {
    const q = String(a.query ?? "").toLowerCase().split(/\s+/).filter((w) => w && !w.includes(":"));
    const hits = DEMO_FILES.filter((p) => q.every((w) => p.toLowerCase().split("\\").pop()!.includes(w)));
    return {
      results: hits.slice(0, Number(a.limit ?? 50)).map((p, i) => ({ name: p.split("\\").pop(), path: p, dir: !/\.\w+$/.test(p), size: /\.\w+$/.test(p) ? (i + 1) * 734_003 : null, modified: now() - i * 7200 })),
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
    { index: 0, name: "Écran principal", x: 0, y: 0, width: 2560, height: 1440, primary: true },
    { index: 1, name: "Écran 2", x: 2560, y: 180, width: 1920, height: 1080, primary: false },
  ],
  mood_windows: () => [{ process: "Discord.exe", title: "Discord" }, { process: "Spotify.exe", title: "Spotify Premium" }, { process: "msedge.exe", title: "Tracker" }],
  power_plans: () => [{ guid: "381b4222-f694-41f0-9685-ff5bb260df2e", name: "Utilisation normale", active: true }, { guid: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c", name: "Performances élevées", active: false }],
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
  convertFileSrc: (p: string) => p,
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
    localStorage.setItem("essentials.apps.installed", JSON.stringify(["systeme", "fichiers", "organisation", "claude", "captures", "spotify", "social"]));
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

// Démo : quelques setups prêts à essayer sur l'Accueil.
import { newMood, templates } from "../shared/moods";
if (localStorage.getItem("essentials.data.moods") === null) {
  localStorage.setItem("essentials.data.moods", JSON.stringify(templates().map((t) => newMood(t))));
}
