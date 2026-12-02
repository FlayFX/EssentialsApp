/**
 * Mode jeu : quand un jeu (ou une vidéo) occupe tout l'écran, le cœur natif
 * envoie l'événement `game-mode`. L'app se fait alors oublier :
 * - `every()` (ui.ts) saute ses tours : plus aucun rafraîchissement de widget ;
 * - les pages web restent cachées (le cœur natif les cache, webpane.ts arrête
 *   de les suivre) et la couche du Bureau est cachée ;
 * - les animations CSS sont en pause (classe `game-mode` sur <body>).
 * Tout reprend à la fin du jeu.
 *
 * Ce fichier n'importe rien de l'interface : ui.ts peut le lire sans boucle.
 */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface GameModeState {
  active: boolean;
  enabled: boolean;
}

let state: GameModeState = { active: false, enabled: true };
const listeners = new Set<(s: GameModeState) => void>();

/** Un jeu en plein écran est en cours (et le mode jeu est activé). */
export const isGaming = () => state.active;
export const gameModeState = (): GameModeState => ({ ...state });

/** Prévient `fn` à chaque changement ; renvoie la fonction de désabonnement. */
export function onGameMode(fn: (s: GameModeState) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function set(next: GameModeState) {
  const changed = next.active !== state.active || next.enabled !== state.enabled;
  state = { active: !!next.active, enabled: next.enabled !== false };
  document.body?.classList.toggle("game-mode", state.active);
  if (changed) listeners.forEach((l) => l(gameModeState()));
}

let listening = false;

/** Écoute le cœur natif (fenêtre principale et Bureau). */
export function listenGameMode(): void {
  if (listening) return;
  listening = true;
  listen<GameModeState>("game-mode", (e) => set(e.payload)).catch(() => {});
  invoke<GameModeState>("game_mode_status").then((s) => s && set(s)).catch(() => {});
}

/** Envoie le réglage « Mode jeu automatique » au cœur natif. */
export function configureGameMode(enabled: boolean): void {
  invoke<GameModeState>("game_mode_config", { enabled }).then((s) => s && set(s)).catch(() => {});
}
