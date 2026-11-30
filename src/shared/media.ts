/**
 * Outils partagés par les apps vidéo : vérification de FFmpeg / yt-dlp,
 * suivi des tâches longues, choix d'un raccourci clavier.
 */

import { listen } from "@tauri-apps/api/event";
import type { ModuleContext } from "../core/types";
import { load, save } from "../core/storage";
import { esc, modal } from "../core/ui";

export interface ToolsStatus { ffmpeg: string | null; ffprobe: string | null; ytdlp: string | null }
type Tool = "ffmpeg" | "yt-dlp";

const LABELS: Record<Tool, [string, string]> = {
  ffmpeg: ["FFmpeg", "Enregistrement, montage et conversion vidéo"],
  "yt-dlp": ["yt-dlp", "Téléchargement de vidéos (YouTube et plus de 1 000 sites)"],
};

const has = (s: ToolsStatus, t: Tool) => (t === "ffmpeg" ? !!s.ffmpeg && !!s.ffprobe : !!s.ytdlp);

/**
 * Affiche l'écran « Outils nécessaires » tant qu'un outil manque, puis appelle
 * `ready` quand tout est installé. Renvoie une fonction d'arrêt.
 */
export function requireTools(el: HTMLElement, ctx: ModuleContext, tools: Tool[], ready: () => void | (() => void)): () => void {
  let stop: void | (() => void);
  let timer: ReturnType<typeof setInterval> | undefined;
  const check = async () => {
    const s = await ctx.invoke<ToolsStatus>("tools_status").catch(() => null);
    if (!el.isConnected) return;
    if (s && tools.every((t) => has(s, t))) {
      clearInterval(timer);
      stop = ready();
      return;
    }
    el.innerHTML = `<section class="panel tools-gate">
      <h2>Outils nécessaires</h2>
      <p>Cette app s'appuie sur des outils gratuits et open source, installés une seule fois sur ton PC.</p>
      ${tools.map((t) => `<div class="tool-row ${s && has(s, t) ? "ok" : ""}">
        <span class="tool-state">${s && has(s, t) ? "✅" : "⬜"}</span>
        <div class="grow"><b>${LABELS[t][0]}</b><div class="sub">${LABELS[t][1]}</div></div>
        ${s && has(s, t) ? `<span class="sub">Installé</span>` : `<button class="btn small" data-install="${t}">Installer</button>`}
      </div>`).join("")}
      <p class="sub mt">Sur Windows, l'installation se fait avec WinGet dans une petite fenêtre : laisse-la se terminer.
        L'app détecte l'outil toute seule ensuite. Sur macOS : <code>brew install ffmpeg yt-dlp</code>.
        Sur Linux : <code>sudo apt install ffmpeg yt-dlp</code>.</p>
    </section>`;
    el.querySelectorAll<HTMLElement>("[data-install]").forEach((b) => {
      b.onclick = () => ctx.invoke("tool_install", { name: b.dataset.install }).then(
        () => ctx.toast("Installation lancée : termine-la dans la fenêtre qui s'est ouverte"),
        (e) => ctx.toast(String(e), true),
      );
    });
  };
  check();
  timer = setInterval(check, 4000);
  return () => {
    clearInterval(timer);
    if (typeof stop === "function") stop();
  };
}

export interface JobEvents {
  progress?: (percent: number, text: string) => void;
  done: (ok: boolean, path: string | null, error: string | null) => void;
}

/** Suit une tâche longue (téléchargement, export…) par son identifiant. */
export function followJob(id: string, ev: JobEvents): () => void {
  const a = listen<{ id: string; percent: number; text: string }>("media-progress", (e) => {
    if (e.payload.id === id) ev.progress?.(e.payload.percent, e.payload.text);
  });
  const b = listen<{ id: string; ok: boolean; path: string | null; error: string | null }>("media-done", (e) => {
    if (e.payload.id === id) ev.done(e.payload.ok, e.payload.path, e.payload.error);
  });
  return () => {
    a.then((f) => f());
    b.then((f) => f());
  };
}

export const jobId = () => Math.random().toString(36).slice(2, 10);

export function fmtTime(s: number): string {
  s = Math.max(0, s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** « Control+Alt+F10 » -> « Ctrl + Alt + F10 ». */
export function prettyKey(accel: string | null | undefined): string {
  if (!accel) return "Aucun";
  const map: Record<string, string> = {
    control: "Ctrl", ctrl: "Ctrl", shift: "Maj", alt: "Alt", super: "Win", commandorcontrol: "Ctrl", printscreen: "Impr. écran",
  };
  return accel.split("+").map((k) => map[k.trim().toLowerCase()] ?? k.trim().replace(/^Key/i, "").replace(/^Digit/i, "")).join(" + ");
}

/** Fenêtre « appuie sur une touche » pour changer le raccourci d'une action. */
export function chooseHotkey(ctx: ModuleContext, action: string, label: string, done: (accel: string) => void) {
  const { el, close } = modal(`Raccourci : ${label}`, `
    <p>Appuie sur la touche ou la combinaison à utiliser (par exemple <b>Alt + F10</b>).</p>
    <div class="hotkey-box" id="hk">En attente d'une touche…</div>
    <div class="row"><span class="grow"></span><button class="btn" id="ok" disabled>Utiliser ce raccourci</button></div>`);
  let accel = "";
  const box = el.querySelector<HTMLElement>("#hk")!;
  const ok = el.querySelector<HTMLButtonElement>("#ok")!;
  const onKey = (e: KeyboardEvent) => {
    if (["Control", "Shift", "Alt", "Meta"].includes(e.key) && e.type === "keydown") return;
    e.preventDefault();
    e.stopPropagation();
    const mods = [e.ctrlKey && "Control", e.shiftKey && "Shift", e.altKey && "Alt", e.metaKey && "Super"].filter(Boolean);
    accel = [...mods, e.code].join("+");
    box.textContent = prettyKey(accel);
    ok.disabled = false;
  };
  const onUp = (e: KeyboardEvent) => e.code === "PrintScreen" && onKey(e);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onUp, true);
  const cleanup = () => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("keyup", onUp, true);
  };
  ok.onclick = async () => {
    try {
      const set = await ctx.invoke<string>("hotkey_set", { action, accelerator: accel });
      save("hotkeys", { ...load<Record<string, string>>("hotkeys", {}), [action]: set });
      cleanup();
      close();
      done(set);
    } catch (e) {
      ctx.toast(String(e), true);
    }
  };
  // Si la fenêtre est fermée autrement, on arrête d'écouter le clavier.
  const obs = new MutationObserver(() => {
    if (!el.isConnected) {
      cleanup();
      obs.disconnect();
    }
  });
  obs.observe(document.body, { childList: true });
}

export const escPath = (p: string) => esc(p.split(/[\\/]/).pop() ?? p);
