/**
 * Raccourcis clavier, tous modifiables dans Personnaliser → Raccourcis.
 *
 * - Raccourcis de l'app : actifs quand la fenêtre d'EssentialsApp a le focus
 *   (Ctrl+K pour la recherche, Ctrl+1 pour l'Accueil…).
 * - Raccourcis globaux : marchent partout dans Windows, même en jeu
 *   (recherche rapide, presse-papiers, capture, clip…). Ils sont gérés par le
 *   cœur natif (src-tauri/src/hotkeys.rs) et réappliqués au démarrage.
 */

import { invoke } from "@tauri-apps/api/core";
import { load, save } from "./storage";
import { modal, toast } from "./ui";

export interface ShortcutDef { id: string; label: string; default: string }

export const APP_SHORTCUTS: ShortcutDef[] = [
  { id: "search", label: "Ouvrir la recherche", default: "Control+KeyK" },
  { id: "home", label: "Aller à l'Accueil", default: "Control+Digit1" },
  { id: "desk", label: "Aller au Bureau", default: "Control+Digit2" },
  { id: "library", label: "Ouvrir la Bibliothèque", default: "Control+KeyB" },
  { id: "settings", label: "Ouvrir les Paramètres", default: "Control+Comma" },
  { id: "customize", label: "Ouvrir Personnaliser", default: "Control+Shift+Comma" },
];

export const GLOBAL_SHORTCUTS: { id: string; label: string }[] = [
  { id: "search", label: "Recherche rapide (au centre de l'écran)" },
  { id: "clipboard", label: "Historique du presse-papiers" },
  { id: "screenshot", label: "Capture d'écran" },
  { id: "clip", label: "Garder un clip (dernières secondes)" },
  { id: "record", label: "Démarrer / arrêter l'enregistrement" },
];

const APP_KEY = "shortcuts.app";

export const appShortcut = (id: string): string =>
  load<Record<string, string>>(APP_KEY, {})[id] ?? APP_SHORTCUTS.find((s) => s.id === id)?.default ?? "";

export function setAppShortcut(id: string, accel: string | null) {
  const all = load<Record<string, string>>(APP_KEY, {});
  if (accel === null) delete all[id];
  else all[id] = accel;
  save(APP_KEY, all);
  window.dispatchEvent(new Event("shortcuts-changed"));
}

/** Combinaison d'un événement clavier, au format « Control+Shift+KeyK ». */
export function comboOf(e: KeyboardEvent): string {
  const mods = [(e.ctrlKey || e.metaKey) && "Control", e.shiftKey && "Shift", e.altKey && "Alt"].filter(Boolean);
  return [...mods, e.code].join("+");
}

/** « Control+Shift+KeyK » → « Ctrl + Maj + K ». */
export function pretty(accel: string): string {
  if (!accel) return "Aucun";
  const names: Record<string, string> = {
    control: "Ctrl", commandorcontrol: "Ctrl", ctrl: "Ctrl", shift: "Maj", alt: "Alt", super: "Win", meta: "Win",
    space: "Espace", comma: ",", period: ".", printscreen: "Impr. écran", escape: "Échap", enter: "Entrée", backquote: "²",
  };
  return accel
    .split("+")
    .map((k) => {
      const t = k.trim();
      return names[t.toLowerCase()] ?? t.replace(/^Key/, "").replace(/^Digit/, "").replace(/^Numpad/, "Pavé ");
    })
    .join(" + ");
}

/** Raccourcis de l'app : appelle `run(id)` quand une combinaison correspond. */
export function bindAppShortcuts(run: (id: string) => void): void {
  window.addEventListener("keydown", (e) => {
    if (["Control", "Shift", "Alt", "Meta"].includes(e.key) || capturing) return;
    const combo = comboOf(e);
    const hit = APP_SHORTCUTS.find((s) => appShortcut(s.id) === combo);
    if (!hit) return;
    // Sans modificateur, on ne vole pas les touches quand on écrit dans un champ.
    const typing = (e.target as HTMLElement).closest?.("input, textarea, [contenteditable]");
    if (typing && !/Control|Alt/.test(combo)) return;
    e.preventDefault();
    run(hit.id);
  });
}

let capturing = false;

/** Fenêtre « appuie sur une touche » ; renvoie la combinaison choisie ou null. */
export function captureCombo(title: string): Promise<string | null> {
  return new Promise((resolve) => {
    capturing = true;
    const { el, close } = modal(title, `
      <p>Appuie sur la touche ou la combinaison à utiliser (par exemple <b>Ctrl + K</b> ou <b>Alt + Espace</b>).</p>
      <div class="hotkey-box" id="hk">En attente d'une touche…</div>
      <div class="row"><span class="grow"></span><button class="btn" id="ok" disabled>Utiliser ce raccourci</button></div>`);
    let combo = "";
    const box = el.querySelector<HTMLElement>("#hk")!;
    const ok = el.querySelector<HTMLButtonElement>("#ok")!;
    const onKey = (e: KeyboardEvent) => {
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key) && e.type === "keydown") return;
      if (e.key === "Escape" && !combo) return finish(null);
      e.preventDefault();
      e.stopPropagation();
      combo = comboOf(e);
      box.textContent = pretty(combo);
      ok.disabled = false;
    };
    const onUp = (e: KeyboardEvent) => e.code === "PrintScreen" && onKey(e);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onUp, true);
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      capturing = false;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onUp, true);
      obs.disconnect();
      close();
      resolve(v);
    };
    ok.onclick = () => finish(combo);
    const obs = new MutationObserver(() => !el.isConnected && finish(null));
    obs.observe(document.body, { childList: true });
  });
}

// ---------- Raccourcis globaux ----------

export const globalShortcuts = () => invoke<Record<string, string>>("hotkey_get_all").catch(() => ({}) as Record<string, string>);
export const globalDefaults = () => invoke<Record<string, string>>("hotkey_defaults").catch(() => ({}) as Record<string, string>);

/** Change un raccourci global et le retient pour les prochains démarrages. */
export async function setGlobalShortcut(action: string, accel: string): Promise<boolean> {
  try {
    const set = await invoke<string>("hotkey_set", { action, accelerator: accel });
    save("hotkeys", { ...load<Record<string, string>>("hotkeys", {}), [action]: set });
    window.dispatchEvent(new Event("shortcuts-changed"));
    return true;
  } catch (e) {
    toast(String(e), true);
    return false;
  }
}
