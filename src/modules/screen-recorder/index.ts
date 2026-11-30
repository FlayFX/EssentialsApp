import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, fmtBytes, pageHeader } from "../../core/ui";
import { chooseHotkey, fmtTime, prettyKey, requireTools } from "../../shared/media";

interface Status { recording: boolean; since: number; path: string | null; replay: boolean; replay_seconds: number }
interface MediaFile { name: string; path: string; size: number; modified: number }

/** Réglages de capture mémorisés. */
const opts = (ctx: ModuleContext) => ({
  fps: ctx.storage.get<number>("fps", 30),
  audio: ctx.storage.get<string | null>("audio", null),
});

/** Écoute les événements de capture et renvoie la fonction d'arrêt. */
function onMediaEvents(ctx: ModuleContext, redraw: () => void): () => void {
  const subs = [
    listen("record-changed", redraw),
    listen<string>("clip-saved", (e) => (ctx.toast(`🎬 Clip enregistré : ${e.payload.split(/[\\/]/).pop()}`), redraw())),
    listen<string>("recording-saved", (e) => (ctx.toast(`Enregistrement terminé : ${e.payload.split(/[\\/]/).pop()}`), redraw())),
    listen<string>("media-error", (e) => ctx.toast(e.payload, true)),
  ];
  return () => subs.forEach((s) => s.then((f) => f()));
}

async function toggleRecord(ctx: ModuleContext, s: Status) {
  try {
    if (s.recording) await ctx.invoke("record_stop");
    else await ctx.invoke("record_start", { options: opts(ctx) });
  } catch (e) {
    ctx.toast(String(e), true);
  }
}

async function toggleClips(ctx: ModuleContext, s: Status) {
  try {
    if (s.replay) await ctx.invoke("clips_stop");
    else await ctx.invoke("clips_start", { seconds: ctx.storage.get<number>("clipSeconds", 30), options: opts(ctx) });
  } catch (e) {
    ctx.toast(String(e), true);
  }
}

function filesHtml(files: MediaFile[], label: string): string {
  if (!files.length) return `<p class="muted">Aucun ${label} pour l'instant.</p>`;
  return `<div class="video-grid">${files.slice(0, 24).map((f) => `<div class="video-card">
    <video src="${convertFileSrc(f.path)}#t=0.5" preload="metadata" muted></video>
    <div class="video-meta"><span class="ellipsis" title="${esc(f.name)}">${esc(f.name.replace(/\.\w+$/, ""))}</span><span class="sub">${fmtBytes(f.size)}</span></div>
    <div class="video-actions"><button class="chip" data-open="${esc(f.path)}">▶ Lire</button><button class="chip" data-edit="${esc(f.path)}">✂️ Monter</button></div>
  </div>`).join("")}</div>`;
}

function full(el: HTMLElement, ctx: ModuleContext) {
  return requireTools(el, ctx, ["ffmpeg"], () => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const draw = async () => {
      const [s, devices, recs, clips] = await Promise.all([
        ctx.invoke<Status>("record_status"),
        ctx.invoke<string[]>("audio_devices").catch(() => []),
        ctx.invoke<MediaFile[]>("media_list", { kind: "recordings" }).catch(() => []),
        ctx.invoke<MediaFile[]>("media_list", { kind: "clips" }).catch(() => []),
      ]);
      const keys = await ctx.invoke<Record<string, string>>("hotkey_get_all").catch(() => ({} as Record<string, string>));
      const o = opts(ctx);
      el.innerHTML =
        pageHeader("Enregistrement d'écran & clips", "Filme ton écran ou garde les dernières secondes d'une partie en un raccourci",
          `<button class="btn secondary" id="folder">📁 Dossier</button>`) +
        `<div class="rec-grid">
          <section class="panel rec-card ${s.recording ? "live" : ""}">
            <h2>⏺ Enregistrement</h2>
            <div class="rec-big" id="rec-time">${s.recording ? fmtTime(Date.now() / 1000 - s.since) : "Prêt"}</div>
            <button class="btn ${s.recording ? "danger" : ""}" id="rec">${s.recording ? "⏹ Arrêter" : "⏺ Démarrer l'enregistrement"}</button>
            <p class="sub">Raccourci : <b>${esc(prettyKey(keys.record))}</b> <button class="chip" data-key="record">Changer</button></p>
          </section>
          <section class="panel rec-card ${s.replay ? "live" : ""}">
            <h2>🎬 Clips</h2>
            <p class="sub">L'app garde en continu les dernières secondes ; un raccourci les enregistre en clip (comme ShadowPlay).</p>
            <label class="field"><span>Durée d'un clip</span><select class="input" id="secs" ${s.replay ? "disabled" : ""}>
              ${[15, 30, 60, 120, 300].map((x) => `<option value="${x}" ${x === ctx.storage.get("clipSeconds", 30) ? "selected" : ""}>${x < 60 ? `${x} s` : `${x / 60} min`}</option>`).join("")}</select></label>
            <div class="row"><button class="btn ${s.replay ? "danger" : ""}" id="replay">${s.replay ? "Désactiver les clips" : "Activer les clips"}</button>
              ${s.replay ? `<button class="btn" id="clip">💾 Enregistrer un clip</button>` : ""}</div>
            <p class="sub">Raccourci : <b>${esc(prettyKey(keys.clip))}</b> <button class="chip" data-key="clip">Changer</button></p>
          </section>
          <section class="panel">
            <h2>Réglages</h2>
            <label class="field"><span>Images par seconde</span><select class="input" id="fps" ${s.recording || s.replay ? "disabled" : ""}>
              ${[24, 30, 60].map((f) => `<option ${f === o.fps ? "selected" : ""}>${f}</option>`).join("")}</select></label>
            <label class="field"><span>Son</span><select class="input" id="audio" ${s.recording || s.replay ? "disabled" : ""}>
              <option value="">🔇 Sans son</option>${devices.map((d) => `<option value="${esc(d)}" ${d === o.audio ? "selected" : ""}>🎙 ${esc(d)}</option>`).join("")}</select></label>
            <p class="sub">Pour enregistrer le son du PC sur Windows, active « Mixage stéréo » dans les paramètres de son, il apparaîtra dans la liste.</p>
          </section>
        </div>
        <h2>Clips</h2>${filesHtml(clips, "clip")}
        <h2 class="mt">Enregistrements</h2>${filesHtml(recs.filter((f) => f.path !== s.path), "enregistrement")}`;

      el.querySelector<HTMLElement>("#rec")!.onclick = () => toggleRecord(ctx, s);
      el.querySelector<HTMLElement>("#replay")!.onclick = () => toggleClips(ctx, s);
      el.querySelector<HTMLElement>("#clip")?.addEventListener("click", () => ctx.invoke("clip_save").catch((e) => ctx.toast(String(e), true)));
      el.querySelector<HTMLSelectElement>("#secs")!.onchange = (e) => ctx.storage.set("clipSeconds", Number((e.target as HTMLSelectElement).value));
      el.querySelector<HTMLSelectElement>("#fps")!.onchange = (e) => ctx.storage.set("fps", Number((e.target as HTMLSelectElement).value));
      el.querySelector<HTMLSelectElement>("#audio")!.onchange = (e) => ctx.storage.set("audio", (e.target as HTMLSelectElement).value || null);
      el.querySelector<HTMLElement>("#folder")!.onclick = async () =>
        ctx.invoke("launch_path", { path: await ctx.invoke<string>("media_dir", { kind: "recordings" }) });
      el.querySelectorAll<HTMLElement>("[data-key]").forEach((b) => {
        b.onclick = () => chooseHotkey(ctx, b.dataset.key!, b.dataset.key === "clip" ? "enregistrer un clip" : "démarrer / arrêter", draw);
      });
      el.querySelectorAll<HTMLElement>("[data-open]").forEach((b) => (b.onclick = () => ctx.invoke("launch_path", { path: b.dataset.open })));
      el.querySelectorAll<HTMLElement>("[data-edit]").forEach((b) => {
        b.onclick = () => {
          localStorage.setItem("essentials.data.editor.import", JSON.stringify([b.dataset.edit]));
          ctx.openModule("video-editor");
        };
      });
      clearInterval(timer);
      if (s.recording) {
        timer = setInterval(() => {
          const t = el.querySelector("#rec-time");
          if (t) t.textContent = fmtTime(Date.now() / 1000 - s.since);
        }, 1000);
      }
    };
    draw();
    const stop = onMediaEvents(ctx, draw);
    return () => (stop(), clearInterval(timer));
  });
}

const module: EssentialsModule = {
  id: "screen-recorder",
  name: "Enregistrement d'écran",
  description: "Enregistre ton écran (avec ou sans son) et garde les dernières secondes en clip avec un raccourci, comme ShadowPlay.",
  icon: "🎥",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["recorder", "gaming"],
  category: "médias",
  permissions: ["media", "apps.launch"],
  full,
  widgets: {
    small: (el, ctx) => {
      const draw = async () => {
        const s = await ctx.invoke<Status>("record_status").catch(() => null);
        if (!s) return;
        el.innerHTML = `<div class="rec-mini">
          <button class="btn small ${s.recording ? "danger" : ""}" id="r">${s.recording ? "⏹ Stop" : "⏺ Enregistrer"}</button>
          <button class="btn small ${s.replay ? "" : "secondary"}" id="c">${s.replay ? "💾 Clip" : "🎬 Clips off"}</button></div>`;
        el.querySelector<HTMLElement>("#r")!.onclick = () => toggleRecord(ctx, s);
        el.querySelector<HTMLElement>("#c")!.onclick = () => (s.replay ? ctx.invoke("clip_save").catch((e) => ctx.toast(String(e), true)) : toggleClips(ctx, s));
      };
      draw();
      return onMediaEvents(ctx, draw);
    },
  },
};

export default module;
