import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";
import { escPath, fmtTime, followJob, jobId, requireTools } from "../../shared/media";

interface Info { title: string; uploader: string; duration: number; thumbnail: string; site: string; heights: number[] }
interface Item { id: string; title: string; mode: string; percent: number; text: string; state: "run" | "ok" | "err"; path?: string; error?: string }

/** Liste des téléchargements de la session (partagée entre la vue et les modules de l'accueil). */
const items: Item[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

function startDownload(ctx: ModuleContext, url: string, title: string, mode: string, quality: number, audioFormat: string) {
  const id = jobId();
  const item: Item = { id, title, mode, percent: 0, text: "Démarrage…", state: "run" };
  items.unshift(item);
  changed();
  const stop = followJob(id, {
    progress: (p, t) => ((item.percent = p), (item.text = t), changed()),
    done: (ok, path, error) => {
      Object.assign(item, { state: ok ? "ok" : "err", percent: ok ? 100 : item.percent, path: path ?? undefined, error: error ?? undefined });
      ctx.toast(ok ? `Téléchargé : ${title}` : `Échec : ${error ?? "erreur inconnue"}`, !ok);
      changed();
      stop();
    },
  });
  ctx.invoke("ytdlp_download", { id, url, mode, quality, audioFormat }).catch((e) => {
    Object.assign(item, { state: "err", error: String(e) });
    changed();
    stop();
  });
}

function listHtml(compact: boolean): string {
  if (!items.length) return `<p class="muted">Aucun téléchargement pour l'instant.</p>`;
  return `<div class="dl-list">${items.slice(0, compact ? 4 : 50).map((i) => `<div class="dl-item ${i.state}">
    <div class="row"><b class="ellipsis grow">${i.mode === "audio" ? "🎵" : "🎬"} ${esc(i.title)}</b>
      ${i.state === "run" ? `<button class="icon-btn" data-cancel="${i.id}" title="Annuler">✕</button>` : ""}
      ${i.state === "ok" && i.path ? `<button class="chip" data-open="${esc(i.path)}">Ouvrir</button>` : ""}</div>
    <div class="meter"><div style="width:${i.percent}%"></div></div>
    <div class="sub">${i.state === "err" ? `⚠️ ${esc(i.error ?? "")}` : i.state === "ok" ? `✅ ${i.path ? escPath(i.path) : "Terminé"}` : `${i.percent.toFixed(0)} % · ${esc(i.text)}`}</div>
  </div>`).join("")}</div>`;
}

function bindList(el: HTMLElement, ctx: ModuleContext) {
  el.querySelectorAll<HTMLElement>("[data-cancel]").forEach((b) => (b.onclick = () => ctx.invoke("job_cancel", { id: b.dataset.cancel })));
  el.querySelectorAll<HTMLElement>("[data-open]").forEach((b) => (b.onclick = () => ctx.invoke("launch_path", { path: b.dataset.open })));
}

function full(el: HTMLElement, ctx: ModuleContext) {
  return requireTools(el, ctx, ["yt-dlp", "ffmpeg"], () => {
    let info: Info | null = null;
    let url = "";
    el.innerHTML =
      pageHeader("Téléchargeur vidéo", "YouTube, TikTok, X, Twitch, Vimeo et plus de 1 000 sites, enregistrés sur ton PC",
        `<button class="btn secondary" id="folder">📁 Dossier</button>`) +
      `<form class="row dl-form" id="form"><input class="input grow" name="url" placeholder="Colle le lien d'une vidéo…" autocomplete="off" />
        <button class="btn">Analyser</button></form>
      <div id="preview"></div>
      <section class="panel mt"><h2>Téléchargements</h2><div id="list"></div></section>
      <p class="sub">Télécharge uniquement des contenus que tu as le droit de conserver (tes vidéos, contenus libres, autorisation de l'auteur).</p>`;

    const preview = el.querySelector<HTMLElement>("#preview")!;
    const list = el.querySelector<HTMLElement>("#list")!;
    const drawList = () => ((list.innerHTML = listHtml(false)), bindList(list, ctx));
    listeners.add(drawList);
    drawList();

    el.querySelector<HTMLElement>("#folder")!.onclick = async () =>
      ctx.invoke("launch_path", { path: await ctx.invoke<string>("media_dir", { kind: "downloads" }) });

    el.querySelector<HTMLFormElement>("#form")!.onsubmit = async (e) => {
      e.preventDefault();
      url = ((e.currentTarget as HTMLFormElement).elements.namedItem("url") as HTMLInputElement).value.trim();
      if (!url) return;
      preview.innerHTML = `<div class="loading">Analyse du lien…</div>`;
      try {
        info = await ctx.invoke<Info>("ytdlp_info", { url });
      } catch (err) {
        preview.innerHTML = `<p class="error">${esc(String(err))}</p>`;
        return;
      }
      const heights = info.heights.filter((h) => [2160, 1440, 1080, 720, 480, 360].includes(h));
      preview.innerHTML = `<section class="panel dl-preview">
        ${info.thumbnail ? `<img src="${esc(info.thumbnail)}" alt="" />` : ""}
        <div class="grow">
          <h2>${esc(info.title)}</h2>
          <p class="sub">${esc(info.uploader)} · ${esc(info.site)}${info.duration ? ` · ${fmtTime(info.duration)}` : ""}</p>
          <div class="dl-options">
            <label class="field"><span>Type</span><select class="input" id="mode"><option value="video">🎬 Vidéo (MP4)</option><option value="audio">🎵 Audio seulement</option></select></label>
            <label class="field" id="q-field"><span>Qualité</span><select class="input" id="quality"><option value="0">Meilleure</option>${heights.map((h) => `<option value="${h}">${h}p</option>`).join("")}</select></label>
            <label class="field" id="a-field" hidden><span>Format audio</span><select class="input" id="afmt"><option>mp3</option><option>m4a</option><option>wav</option></select></label>
          </div>
          <button class="btn" id="go">⬇ Télécharger</button>
        </div></section>`;
      const mode = preview.querySelector<HTMLSelectElement>("#mode")!;
      mode.onchange = () => {
        preview.querySelector<HTMLElement>("#q-field")!.hidden = mode.value === "audio";
        preview.querySelector<HTMLElement>("#a-field")!.hidden = mode.value !== "audio";
      };
      preview.querySelector<HTMLElement>("#go")!.onclick = () => {
        startDownload(ctx, url, info!.title, mode.value,
          Number(preview.querySelector<HTMLSelectElement>("#quality")!.value),
          preview.querySelector<HTMLSelectElement>("#afmt")!.value);
        preview.innerHTML = "";
        (el.querySelector("input[name=url]") as HTMLInputElement).value = "";
      };
    };
    return () => listeners.delete(drawList);
  });
}

const module: EssentialsModule = {
  id: "video-downloader",
  name: "Téléchargeur vidéo",
  description: "Enregistre sur ton PC des vidéos ou leur audio depuis YouTube, TikTok, X, Twitch et plus de 1 000 sites (yt-dlp).",
  icon: "⬇️",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["downloader"],
  category: "médias",
  permissions: ["media", "apps.launch"],
  full,
  widgets: {
    medium: (el, ctx) => {
      const draw = () => {
        el.innerHTML = `<form class="row" id="q"><input class="input grow" name="url" placeholder="Lien de la vidéo…" /><button class="btn small">⬇</button></form>
          <div class="mt">${listHtml(true)}</div>`;
        bindList(el, ctx);
        el.querySelector<HTMLFormElement>("#q")!.onsubmit = async (e) => {
          e.preventDefault();
          const url = ((e.currentTarget as HTMLFormElement).elements.namedItem("url") as HTMLInputElement).value.trim();
          if (!url) return;
          try {
            const info = await ctx.invoke<Info>("ytdlp_info", { url });
            startDownload(ctx, url, info.title, "video", 0, "mp3");
          } catch (err) {
            ctx.toast(String(err), true);
          }
        };
      };
      listeners.add(draw);
      draw();
      return () => listeners.delete(draw);
    },
  },
};

export default module;
