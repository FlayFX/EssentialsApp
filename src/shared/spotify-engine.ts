/**
 * Pont vers le lecteur Spotify intégré (src-tauri/src/spotify_engine.rs) :
 * état partagé par tous les modules, mis à jour par l'événement natif
 * « spotify-engine », et commandes de lecture.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface EngineTrack { uri: string; name: string; artists: string[]; album: string; cover: string; duration_ms: number }
export interface EngineState {
  connected: boolean; connecting: boolean; saved_login: boolean; username: string; device_name: string; device_id: string;
  active: boolean; playing: boolean; track: EngineTrack | null; position_ms: number; position_at: number; volume: number;
  shuffle: boolean; repeat: "off" | "context" | "track"; error: string; supported: boolean;
}

let current: EngineState | null = null;
const subs = new Set<(s: EngineState) => void>();
let started = false;

function start() {
  if (started) return;
  started = true;
  listen<EngineState>("spotify-engine", (e) => set(e.payload)).catch(() => {});
  invoke<EngineState>("spotify_engine_state").then(set).catch(() => {});
}
function set(s: EngineState) {
  current = s;
  subs.forEach((f) => f(s));
}

/** S'abonne à l'état du lecteur intégré (appelé tout de suite si connu). */
export function onEngine(fn: (s: EngineState) => void): () => void {
  start();
  subs.add(fn);
  if (current) fn(current);
  return () => subs.delete(fn);
}
export const engineState = () => current;

/** Position actuelle en tenant compte du temps écoulé depuis le dernier relevé. */
export const positionNow = (s: EngineState) =>
  Math.min(s.track?.duration_ms ?? 0, s.position_ms + (s.playing && s.position_at ? Date.now() - s.position_at : 0));

export const engineCmd = (cmd: string, value?: unknown) => invoke("spotify_engine_cmd", { cmd, value: value ?? null });
export const engineConnect = (fresh = false) => invoke<EngineState>("spotify_engine_connect", { fresh }).then((s) => (set(s), s));
export const engineStop = (forget = false) => invoke("spotify_engine_stop", { forget });
