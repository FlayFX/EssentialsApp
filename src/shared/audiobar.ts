/**
 * Lecteur audio intégré de l'app Fichiers : une barre flottante en bas de
 * la fenêtre (titre, précédent / lecture / suivant, position, volume).
 * Elle reste affichée quand on change d'onglet, jusqu'à ce qu'on la ferme.
 */

import { convertFileSrc } from "@tauri-apps/api/core";
import { load, save } from "../core/storage";
import { esc, toast } from "../core/ui";
import { icon } from "../core/icons";
import { fmtDuration } from "./filelib";

export interface Track { path: string; name: string; title?: string | null; artist?: string | null }

let queue: Track[] = [];
let index = 0;
let bar: HTMLElement | null = null;
let audio: HTMLAudioElement | null = null;
const listeners = new Set<(t: Track | null, playing: boolean) => void>();

/** Prévient quand le morceau change ou passe en pause (pour surligner la liste). */
export function onPlayerChange(fn: (t: Track | null, playing: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export const currentTrack = () => (bar && audio ? queue[index] ?? null : null);
export const isPlaying = () => !!audio && !audio.paused;

const emit = () => listeners.forEach((l) => l(currentTrack(), isPlaying()));
const label = (t: Track) => t.title || t.name.replace(/\.[^.]+$/, "");

function build() {
  bar = document.createElement("div");
  bar.className = "abar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Lecteur audio");
  bar.innerHTML = `<div class="abar-art" aria-hidden="true">${icon("music", 20)}</div>
    <div class="abar-info"><b class="ellipsis abar-title"></b><span class="ellipsis sub abar-artist"></span></div>
    <div class="abar-ctrl">
      <button class="icon-btn" data-a="prev" aria-label="Précédent" title="Précédent">${icon("prev", 16)}</button>
      <button class="abar-play" data-a="toggle" aria-label="Lecture" title="Lecture / pause">${icon("play", 18)}</button>
      <button class="icon-btn" data-a="next" aria-label="Suivant" title="Suivant">${icon("next", 16)}</button>
    </div>
    <div class="abar-seek"><span class="sub abar-cur">0:00</span><input type="range" min="0" max="1000" value="0" aria-label="Position" /><span class="sub abar-dur">0:00</span></div>
    <label class="abar-vol" title="Volume"><span class="sr-only">Volume</span><input type="range" min="0" max="100" aria-label="Volume" /></label>
    <button class="icon-btn abar-close" data-a="close" aria-label="Fermer le lecteur" title="Fermer">×</button>`;
  document.body.appendChild(bar);
  audio = new Audio();
  audio.volume = load<number>("files.player.volume", 0.8);
  const seek = bar.querySelector<HTMLInputElement>(".abar-seek input")!;
  const vol = bar.querySelector<HTMLInputElement>(".abar-vol input")!;
  vol.value = String(Math.round(audio.volume * 100));
  vol.oninput = () => {
    audio!.volume = Number(vol.value) / 100;
    save("files.player.volume", audio!.volume);
  };
  let dragging = false;
  seek.onpointerdown = () => (dragging = true);
  seek.onchange = () => {
    dragging = false;
    if (audio!.duration) audio!.currentTime = (Number(seek.value) / 1000) * audio!.duration;
  };
  audio.ontimeupdate = () => {
    if (!bar || !audio) return;
    bar.querySelector(".abar-cur")!.textContent = fmtDuration(audio.currentTime) || "0:00";
    if (!dragging && audio.duration) seek.value = String(Math.round((audio.currentTime / audio.duration) * 1000));
  };
  audio.onloadedmetadata = () => bar && audio && (bar.querySelector(".abar-dur")!.textContent = fmtDuration(audio.duration));
  audio.onended = () => (index < queue.length - 1 ? go(index + 1) : (emit(), drawState()));
  audio.onplay = audio.onpause = () => (drawState(), emit());
  audio.onerror = () => (audio?.pause(), drawState(), emit(), toast(`Impossible de lire « ${queue[index]?.name ?? ""} » ici. Essaie « Ouvrir avec… ».`, true));
  bar.querySelectorAll<HTMLElement>("[data-a]").forEach((b) => (b.onclick = () => act(b.dataset.a!)));
}

function drawState() {
  if (!bar || !audio) return;
  const t = queue[index];
  bar.querySelector(".abar-title")!.textContent = t ? label(t) : "";
  bar.querySelector(".abar-artist")!.textContent = t?.artist || "";
  bar.querySelector(".abar-title")!.setAttribute("title", t?.path ?? "");
  const play = bar.querySelector<HTMLElement>(".abar-play")!;
  play.innerHTML = icon(audio.paused ? "play" : "pause", 18);
  play.setAttribute("aria-label", audio.paused ? "Lecture" : "Pause");
  bar.querySelector<HTMLElement>("[data-a=prev]")!.toggleAttribute("disabled", index <= 0);
  bar.querySelector<HTMLElement>("[data-a=next]")!.toggleAttribute("disabled", index >= queue.length - 1);
}

function go(i: number) {
  if (!audio || !queue[i]) return;
  index = i;
  audio.src = convertFileSrc(queue[i].path);
  audio.play().catch(() => {});
  drawState();
  emit();
}

function act(a: string) {
  if (!audio) return;
  if (a === "toggle") audio.paused ? audio.play().catch(() => {}) : audio.pause();
  else if (a === "prev") audio.currentTime > 3 ? (audio.currentTime = 0) : go(index - 1);
  else if (a === "next") go(index + 1);
  else if (a === "close") closePlayer();
}

/** Joue `list[start]`, puis la suite de la liste. */
export function playTracks(list: Track[], start: number) {
  if (!list.length) return;
  queue = list.slice();
  if (!bar) build();
  go(Math.max(0, Math.min(start, list.length - 1)));
}

/** Met à jour titre / artiste d'un morceau de la file (étiquettes lues plus tard). */
export function updateTrack(path: string, info: Partial<Track>) {
  const t = queue.find((x) => x.path === path);
  if (t) Object.assign(t, info);
  if (queue[index]?.path === path) drawState();
}

export function togglePlay() {
  act("toggle");
}

export function closePlayer() {
  audio?.pause();
  audio?.removeAttribute("src");
  audio = null;
  bar?.remove();
  bar = null;
  queue = [];
  emit();
}

export const trackTitle = (t: Track) => esc(label(t));
