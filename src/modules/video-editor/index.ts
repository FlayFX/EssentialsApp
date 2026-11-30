/**
 * Éditeur vidéo simple : ajoute des clips, coupe le début et la fin de
 * chacun, change l'ordre, la vitesse et le volume, puis exporte le montage
 * (MP4, WebM, GIF ou MP3) avec FFmpeg.
 */

import { convertFileSrc } from "@tauri-apps/api/core";
import { open, save as saveDialog } from "@tauri-apps/plugin-dialog";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";
import { escPath, fmtTime, followJob, jobId, requireTools } from "../../shared/media";

interface Probe { duration: number; width: number; height: number; has_audio: boolean }
interface Clip { path: string; duration: number; start: number; end: number; width: number; height: number }

const VIDEO_EXT = ["mp4", "mov", "mkv", "webm", "avi", "m4v", "ts", "gif"];
const COLORS = ["#4f8cff", "#8b5cf6", "#ec4899", "#f59e0b", "#10b981", "#06b6d4", "#ef4444"];

function full(el: HTMLElement, ctx: ModuleContext) {
  return requireTools(el, ctx, ["ffmpeg"], () => {
    let clips = ctx.storage.get<Clip[]>("project", []);
    let sel = 0;
    let stopJob: (() => void) | null = null;
    const persist = () => ctx.storage.set("project", clips);

    async function add(paths: string[]) {
      for (const path of paths) {
        try {
          const p = await ctx.invoke<Probe>("video_probe", { path });
          clips.push({ path, duration: p.duration, start: 0, end: p.duration, width: p.width, height: p.height });
        } catch (e) {
          ctx.toast(`${path.split(/[\\/]/).pop()} : ${e}`, true);
        }
      }
      persist();
      draw();
    }

    const total = () => clips.reduce((a, c) => a + (c.end - c.start), 0);

    function draw() {
      const c = clips[sel];
      const opts = ctx.storage.get("options", { format: "mp4", height: 0, mute: false, speed: 1, volume: 1 });
      el.innerHTML =
        pageHeader("Éditeur vidéo", clips.length ? `${clips.length} clip${clips.length > 1 ? "s" : ""} · ${fmtTime(total() / opts.speed)} au total` : "Assemble et découpe tes vidéos",
          `<button class="btn" id="add">＋ Ajouter des vidéos</button>${clips.length ? `<button class="btn secondary" id="clear">Nouveau projet</button>` : ""}`) +
        (!clips.length
          ? `<section class="panel photo-drop">🎞️<p>Ajoute une ou plusieurs vidéos : enregistrements, clips, téléchargements…</p></section>`
          : `<div class="ve-layout">
            <section class="panel ve-preview">
              <video id="player" src="${convertFileSrc(c.path)}#t=${c.start}" controls preload="metadata"></video>
              <div class="ve-trim">
                <div class="ve-range"><div class="ve-range-in" style="left:${(c.start / c.duration) * 100}%;width:${((c.end - c.start) / c.duration) * 100}%"></div></div>
                <div class="row">
                  <button class="chip" id="set-in">⇤ Début ici</button>
                  <input class="input small" type="number" step="0.1" min="0" id="in" value="${c.start.toFixed(1)}" />
                  <span class="grow center sub">${fmtTime(c.start)} → ${fmtTime(c.end)} (${fmtTime(c.end - c.start)})</span>
                  <input class="input small" type="number" step="0.1" min="0" id="out" value="${c.end.toFixed(1)}" />
                  <button class="chip" id="set-out">Fin ici ⇥</button>
                </div>
              </div>
            </section>
            <section class="panel ve-export">
              <h2>Exporter</h2>
              <label class="field"><span>Format</span><select class="input" id="format">
                ${[["mp4", "MP4 (vidéo)"], ["webm", "WebM (vidéo web)"], ["gif", "GIF animé"], ["mp3", "MP3 (audio seul)"]].map(([v, l]) => `<option value="${v}" ${opts.format === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
              <label class="field"><span>Résolution</span><select class="input" id="height">
                ${[[0, "Comme le premier clip"], [2160, "4K"], [1440, "1440p"], [1080, "1080p"], [720, "720p"], [480, "480p"]].map(([v, l]) => `<option value="${v}" ${opts.height === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
              <label class="field"><span>Vitesse : <b id="sv">${opts.speed}×</b></span><input type="range" id="speed" min="0.5" max="2" step="0.25" value="${opts.speed}" /></label>
              <label class="field"><span>Volume : <b id="vv">${Math.round(opts.volume * 100)} %</b></span><input type="range" id="volume" min="0" max="2" step="0.1" value="${opts.volume}" /></label>
              <label class="check"><input type="checkbox" id="mute" ${opts.mute ? "checked" : ""} /> Sans le son</label>
              <button class="btn mt" id="export">🎬 Exporter le montage</button>
              <div id="job"></div>
            </section>
          </div>
          <section class="panel"><h2>Ordre des clips</h2>
            <div class="ve-timeline">${clips.map((k, i) => `<button class="ve-clip ${i === sel ? "sel" : ""}" data-i="${i}" style="flex:${Math.max(k.end - k.start, 1)};--clip:${COLORS[i % COLORS.length]}">
              <span class="ellipsis">${escPath(k.path)}</span><span class="sub">${fmtTime(k.end - k.start)}</span></button>`).join("")}</div>
            <div class="row mt"><button class="chip" id="left" ${sel === 0 ? "disabled" : ""}>← Avancer</button>
              <button class="chip" id="right" ${sel === clips.length - 1 ? "disabled" : ""}>Reculer →</button>
              <button class="chip" id="split">✂️ Couper ici en deux</button>
              <span class="grow"></span><button class="chip danger" id="remove">Retirer ce clip</button></div>
            <p class="sub">La lecture n'est possible que pour les vidéos de ton dossier personnel ; l'export fonctionne avec toutes.</p>
          </section>`);

      el.querySelector<HTMLElement>("#add")!.onclick = async () => {
        const r = await open({ multiple: true, filters: [{ name: "Vidéos", extensions: VIDEO_EXT }] });
        const paths = Array.isArray(r) ? r : typeof r === "string" ? [r] : [];
        if (paths.length) add(paths);
      };
      el.querySelector<HTMLElement>("#clear")?.addEventListener("click", () => ((clips = []), (sel = 0), persist(), draw()));
      if (!c) return;

      const player = el.querySelector<HTMLVideoElement>("#player")!;
      const setTrim = (start: number, end: number) => {
        c.start = Math.max(0, Math.min(start, c.duration - 0.1));
        c.end = Math.max(c.start + 0.1, Math.min(end, c.duration));
        persist();
        draw();
      };
      // La lecture s'arrête à la fin de la découpe, pour vérifier le résultat.
      player.ontimeupdate = () => {
        if (player.currentTime >= c.end) player.pause();
      };
      el.querySelector<HTMLElement>("#set-in")!.onclick = () => setTrim(player.currentTime, c.end);
      el.querySelector<HTMLElement>("#set-out")!.onclick = () => setTrim(c.start, player.currentTime);
      el.querySelector<HTMLInputElement>("#in")!.onchange = (e) => setTrim(Number((e.target as HTMLInputElement).value), c.end);
      el.querySelector<HTMLInputElement>("#out")!.onchange = (e) => setTrim(c.start, Number((e.target as HTMLInputElement).value));
      el.querySelectorAll<HTMLElement>("[data-i]").forEach((b) => (b.onclick = () => ((sel = Number(b.dataset.i)), draw())));
      const move = (d: number) => {
        [clips[sel], clips[sel + d]] = [clips[sel + d], clips[sel]];
        sel += d;
        persist();
        draw();
      };
      el.querySelector<HTMLElement>("#left")!.onclick = () => move(-1);
      el.querySelector<HTMLElement>("#right")!.onclick = () => move(1);
      el.querySelector<HTMLElement>("#remove")!.onclick = () => {
        clips.splice(sel, 1);
        sel = Math.max(0, sel - 1);
        persist();
        draw();
      };
      el.querySelector<HTMLElement>("#split")!.onclick = () => {
        const t = player.currentTime;
        if (t <= c.start + 0.2 || t >= c.end - 0.2) return ctx.toast("Place la lecture au milieu du clip pour le couper.", true);
        clips.splice(sel + 1, 0, { ...c, start: t });
        c.end = t;
        persist();
        draw();
      };

      const opt = () => ({
        format: el.querySelector<HTMLSelectElement>("#format")!.value,
        height: Number(el.querySelector<HTMLSelectElement>("#height")!.value),
        mute: el.querySelector<HTMLInputElement>("#mute")!.checked,
        speed: Number(el.querySelector<HTMLInputElement>("#speed")!.value),
        volume: Number(el.querySelector<HTMLInputElement>("#volume")!.value),
      });
      el.querySelector(".ve-export")!.addEventListener("input", () => {
        const o = opt();
        ctx.storage.set("options", o);
        el.querySelector("#sv")!.textContent = `${o.speed}×`;
        el.querySelector("#vv")!.textContent = `${Math.round(o.volume * 100)} %`;
      });

      el.querySelector<HTMLElement>("#export")!.onclick = async () => {
        const o = opt();
        const dir = await ctx.invoke<string>("media_dir", { kind: "exports" });
        const dest = await saveDialog({ defaultPath: `${dir}${dir.includes("\\") ? "\\" : "/"}Montage.${o.format}`, filters: [{ name: o.format.toUpperCase(), extensions: [o.format] }] });
        if (!dest) return;
        const id = jobId();
        const box = el.querySelector<HTMLElement>("#job")!;
        box.innerHTML = `<div class="meter mt"><div style="width:0%"></div></div><div class="row"><span class="sub" id="jt">Préparation…</span><span class="grow"></span><button class="chip" id="cancel">Annuler</button></div>`;
        box.querySelector<HTMLElement>("#cancel")!.onclick = () => ctx.invoke("job_cancel", { id });
        stopJob?.();
        stopJob = followJob(id, {
          progress: (p, t) => {
            (box.querySelector(".meter > div") as HTMLElement).style.width = `${p}%`;
            box.querySelector("#jt")!.textContent = `${p.toFixed(0)} % · ${t}`;
          },
          done: (ok, path, error) => {
            box.innerHTML = ok
              ? `<p>✅ Montage exporté.</p><button class="btn small" id="play">▶ Ouvrir</button>`
              : `<p class="error">⚠️ ${esc(error ?? "Échec de l'export")}</p>`;
            box.querySelector<HTMLElement>("#play")?.addEventListener("click", () => ctx.invoke("launch_path", { path }));
            stopJob?.();
            stopJob = null;
          },
        });
        ctx.invoke("video_export", {
          id,
          spec: { ...o, dest, clips: clips.map(({ path, start, end }) => ({ path, start, end })) },
        }).catch((e) => (box.innerHTML = `<p class="error">${esc(String(e))}</p>`));
      };
    }

    // Vidéos envoyées depuis « Enregistrement d'écran » (bouton « Monter »).
    try {
      const pending = JSON.parse(localStorage.getItem("essentials.data.editor.import") ?? "null") as string[] | null;
      localStorage.removeItem("essentials.data.editor.import");
      if (pending?.length) add(pending);
      else draw();
    } catch {
      draw();
    }
    return () => stopJob?.();
  });
}

const module: EssentialsModule = {
  id: "video-editor",
  name: "Éditeur vidéo",
  description: "Assemble tes vidéos, coupe le début et la fin, change la vitesse et le volume, exporte en MP4, WebM, GIF ou MP3.",
  icon: "🎞️",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["montage"],
  category: "médias",
  permissions: ["media", "apps.launch"],
  full,
};

export default module;
