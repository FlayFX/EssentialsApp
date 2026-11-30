import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isModuleInstalled } from "../../core/registry";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, modal, pageHeader } from "../../core/ui";
import { bindToolbar, createAnnotator, type Tool, toolbarHtml } from "../../shared/annotate";

interface FileEntry { name: string; path: string; modified: number }
interface WindowInfo { id: number; title: string; app: string }

const EDIT_TOOLS: Tool[] = ["arrow", "rect", "ellipse", "line", "pen", "highlight", "text", "counter", "pixelate", "crop"];
const EXPIRY_KEY = "essentials.module.screenshot.expiry";

/** « Control+Shift+KeyS » -> « Ctrl + Maj + S ». */
export function prettyHotkey(accel: string | null): string {
  if (!accel) return "Aucun";
  return accel
    .split("+")
    .map((p) => {
      const k = p.trim();
      const map: Record<string, string> = {
        control: "Ctrl", ctrl: "Ctrl", shift: "Maj", alt: "Alt", super: "Win", commandorcontrol: "Ctrl",
        printscreen: "Impr. écran", space: "Espace", escape: "Échap",
      };
      return map[k.toLowerCase()] ?? k.replace(/^Key/i, "").replace(/^Digit/i, "").replace(/^Numpad/i, "Pavé ");
    })
    .join(" + ");
}

/** Copie, lien temporaire ou envoi vers Discord d'une image (data URL). */
async function shareData(ctx: ModuleContext, dataUrl: string, how: "copy" | "link" | "discord") {
  try {
    if (how === "link") {
      ctx.toast("Envoi en cours…");
      const url = await ctx.invoke<string>("screenshot_upload", { dataUrl, expiry: localStorage.getItem(EXPIRY_KEY) ?? "24h" });
      await navigator.clipboard.writeText(url).catch(() => {});
      modal("Lien temporaire", `<p>Le lien est copié dans ton presse-papiers. Il expire après ${esc(localStorage.getItem(EXPIRY_KEY) ?? "24h")}.</p>
        <input class="input search-wide" value="${esc(url)}" readonly onclick="this.select()" />
        <p class="sub mt">Hébergé anonymement par Litterbox (catbox.moe). Toute personne qui a le lien peut voir l'image.</p>`);
      return;
    }
    await ctx.invoke("screenshot_copy_data", { dataUrl });
    if (how === "discord" && isModuleInstalled("discord")) {
      ctx.toast("Image copiée : colle-la (Ctrl+V) dans la conversation Discord");
      ctx.openModule("discord");
    } else {
      ctx.toast("Image copiée : colle-la (Ctrl+V) où tu veux");
    }
  } catch (e) {
    ctx.toast(String(e), true);
  }
}

/** Éditeur plein écran d'une capture existante. */
async function openEditor(root: HTMLElement, ctx: ModuleContext, path: string, back: () => void) {
  const dataUrl = await ctx.invoke<string>("screenshot_read", { path });
  const img = new Image();
  img.src = dataUrl;
  await img.decode();

  root.innerHTML = `<div class="shot-editor">
    <div class="shot-editor-top">
      <button class="btn secondary small" id="back">← Toutes les captures</button>
      <span class="sub ellipsis grow">${esc(path.split(/[\\/]/).pop() ?? "")}</span>
      <button class="btn small" id="copy">📋 Copier</button>
      <button class="btn small secondary" id="save">💾 Enregistrer une copie</button>
      <select class="input small" id="exp">${["1h", "12h", "24h", "72h"].map((e) => `<option ${e === (localStorage.getItem(EXPIRY_KEY) ?? "24h") ? "selected" : ""}>${e}</option>`).join("")}</select>
      <button class="btn small secondary" id="link">🔗 Lien temporaire</button>
      ${isModuleInstalled("discord") ? `<button class="btn small secondary" id="discord">💬 Discord</button>` : ""}
      <button class="btn small danger" id="del">🗑</button>
    </div>
    <div class="shot-editor-tools"></div>
    <div class="shot-stage"><canvas></canvas><div class="crop-box" hidden></div></div>
    <div id="crop-hint" class="sub" hidden>Trace la zone à garder, puis <button class="chip" id="crop-apply">Appliquer le recadrage</button></div>
  </div>`;

  const canvas = root.querySelector("canvas")!;
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d")!.drawImage(img, 0, 0);
  const hint = root.querySelector<HTMLElement>("#crop-hint")!;
  const ann = createAnnotator(canvas, {
    cropBox: root.querySelector<HTMLElement>(".crop-box")!,
    onCropChange: (has) => (hint.hidden = !has),
  });
  const tools = root.querySelector<HTMLElement>(".shot-editor-tools")!;
  tools.innerHTML = toolbarHtml(EDIT_TOOLS, ann);
  bindToolbar(tools, ann, (t) => {
    if (t !== "crop") hint.hidden = true;
  });
  root.querySelector<HTMLElement>("#crop-apply")!.onclick = () => ann.applyCrop();

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey && e.key.toLowerCase() === "z") ann.undo();
  };
  document.addEventListener("keydown", onKey);
  const leave = () => {
    document.removeEventListener("keydown", onKey);
    ann.destroy();
    back();
  };

  root.querySelector<HTMLElement>("#back")!.onclick = leave;
  root.querySelector<HTMLElement>("#copy")!.onclick = () => shareData(ctx, ann.toDataURL(), "copy");
  root.querySelector<HTMLElement>("#link")!.onclick = () => shareData(ctx, ann.toDataURL(), "link");
  root.querySelector<HTMLElement>("#discord")?.addEventListener("click", () => shareData(ctx, ann.toDataURL(), "discord"));
  root.querySelector<HTMLSelectElement>("#exp")!.onchange = (e) => localStorage.setItem(EXPIRY_KEY, (e.target as HTMLSelectElement).value);
  root.querySelector<HTMLElement>("#save")!.onclick = async () => {
    await ctx.invoke("screenshot_save_data", { dataUrl: ann.toDataURL() }).catch((e) => ctx.toast(String(e), true));
    ctx.toast("Copie enregistrée");
  };
  root.querySelector<HTMLElement>("#del")!.onclick = async () => {
    await ctx.invoke("screenshot_delete", { path }).catch((e) => ctx.toast(String(e), true));
    leave();
  };
}

/** Fenêtre « Changer la touche » : enregistre la prochaine touche / combinaison. */
function hotkeyDialog(ctx: ModuleContext, done: () => void) {
  const { el, close } = modal("Touche de capture", `
    <p>Appuie sur la touche ou la combinaison à utiliser (par exemple <b>Impr. écran</b>, <b>F12</b> ou <b>Ctrl + Maj + S</b>).</p>
    <div class="hotkey-box" id="hk">En attente d'une touche…</div>
    <p class="sub mt">Sur Windows 11, pour utiliser <b>Impr. écran</b>, désactive d'abord : Paramètres → Accessibilité → Clavier →
      « Utiliser la touche Impr. écran pour ouvrir la capture d'écran ».</p>
    <div class="row"><button class="btn secondary" id="reset">Remettre Impr. écran</button><span class="grow"></span><button class="btn" id="ok" disabled>Utiliser cette touche</button></div>`);
  let accel = "";
  const box = el.querySelector<HTMLElement>("#hk")!;
  const ok = el.querySelector<HTMLButtonElement>("#ok")!;
  const capture = (e: KeyboardEvent) => {
    if (["Control", "Shift", "Alt", "Meta"].includes(e.key) && e.type === "keydown") return;
    e.preventDefault();
    e.stopPropagation();
    const mods = [e.ctrlKey && "Control", e.shiftKey && "Shift", e.altKey && "Alt", e.metaKey && "Super"].filter(Boolean);
    accel = [...mods, e.code].join("+");
    box.textContent = prettyHotkey(accel);
    ok.disabled = false;
  };
  // Impr. écran n'envoie souvent que « keyup » : on écoute les deux.
  const onUp = (e: KeyboardEvent) => e.code === "PrintScreen" && capture(e);
  window.addEventListener("keydown", capture, true);
  window.addEventListener("keyup", onUp, true);
  const apply = async (a: string) => {
    try {
      const set = await ctx.invoke<string>("screenshot_set_hotkey", { accelerator: a });
      ctx.storage.set("hotkey", set);
      ctx.toast(`Touche de capture : ${prettyHotkey(set)}`);
      window.removeEventListener("keydown", capture, true);
      window.removeEventListener("keyup", onUp, true);
      close();
      done();
    } catch (e) {
      ctx.toast(String(e), true);
    }
  };
  ok.onclick = () => apply(accel);
  el.querySelector<HTMLElement>("#reset")!.onclick = () => apply("PrintScreen");
}

function full(el: HTMLElement, ctx: ModuleContext) {
  let dir = "";
  let view: "grid" | "editor" = "grid";

  const grid = async () => {
    view = "grid";
    dir = dir || (await ctx.invoke<string>("screenshot_dir"));
    const [hotkey, windows, list] = await Promise.all([
      ctx.invoke<string | null>("screenshot_get_hotkey"),
      ctx.invoke<WindowInfo[]>("screenshot_windows").catch(() => []),
      ctx.invoke<FileEntry[]>("list_images", { dir, limit: 500 }).catch(() => []),
    ]);
    if (view !== "grid") return;
    el.innerHTML =
      pageHeader(
        "Captures d'écran",
        `${list.length} capture${list.length > 1 ? "s" : ""} · Touche : <b>${esc(prettyHotkey(hotkey))}</b> <button class="chip" id="hotkey">Changer</button>`,
        `<button class="btn" id="zone">⬚ Zone</button>
         <button class="btn secondary" id="screen">🖥 Écran entier</button>
         <select class="input" id="win"><option value="">🪟 Fenêtre…</option>${windows
           .map((w) => `<option value="${w.id}">${esc(w.title.slice(0, 50))}</option>`).join("")}</select>
         <select class="input" id="delay"><option value="0">Sans délai</option><option value="3000">3 s</option><option value="5000">5 s</option><option value="10000">10 s</option></select>
         <button class="btn secondary" id="folder">📁</button>`,
      ) +
      (list.length
        ? `<div class="shot-grid">${list.map((f) => `<div class="shot-card">
            <button class="shot-open" data-open="${esc(f.path)}"><img loading="lazy" src="${convertFileSrc(f.path)}" alt="" /></button>
            <div class="shot-meta"><span class="sub">${new Date(f.modified * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
              <span class="shot-actions"><button class="icon-btn" data-copy="${esc(f.path)}" title="Copier">📋</button>
              <button class="icon-btn" data-link="${esc(f.path)}" title="Lien temporaire">🔗</button>
              <button class="icon-btn" data-del="${esc(f.path)}" title="Supprimer">🗑</button></span></div>
          </div>`).join("")}</div>`
        : `<section class="panel"><p>Aucune capture pour l'instant.</p>
           <p class="muted">Appuie sur <b>${esc(prettyHotkey(hotkey))}</b> n'importe où : l'écran se fige, trace une zone (ou Entrée pour l'écran entier), annote, puis copie, enregistre ou partage.</p></section>`);

    const delay = () => Number((el.querySelector("#delay") as HTMLSelectElement).value);
    el.querySelector<HTMLElement>("#zone")!.onclick = () => ctx.invoke("screenshot_region", { delayMs: delay() }).catch((e) => ctx.toast(String(e), true));
    el.querySelector<HTMLElement>("#screen")!.onclick = async () => {
      const shot = await ctx.invoke<{ path: string }>("screenshot_capture", { delayMs: delay() }).catch((e) => (ctx.toast(String(e), true), null));
      if (shot) editor(shot.path);
    };
    el.querySelector<HTMLSelectElement>("#win")!.onchange = async (e) => {
      const id = Number((e.target as HTMLSelectElement).value);
      if (!id) return;
      const shot = await ctx.invoke<{ path: string }>("screenshot_capture", { windowId: id, delayMs: delay() }).catch((err) => (ctx.toast(String(err), true), null));
      if (shot) editor(shot.path);
    };
    el.querySelector<HTMLElement>("#folder")!.onclick = () => ctx.invoke("launch_path", { path: dir });
    el.querySelector<HTMLElement>("#hotkey")!.onclick = () => hotkeyDialog(ctx, grid);
    el.querySelectorAll<HTMLElement>("[data-open]").forEach((b) => (b.onclick = () => editor(b.dataset.open!)));
    el.querySelectorAll<HTMLElement>("[data-copy]").forEach((b) => {
      b.onclick = async () => shareData(ctx, await ctx.invoke<string>("screenshot_read", { path: b.dataset.copy }), "copy");
    });
    el.querySelectorAll<HTMLElement>("[data-link]").forEach((b) => {
      b.onclick = async () => shareData(ctx, await ctx.invoke<string>("screenshot_read", { path: b.dataset.link }), "link");
    });
    el.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => {
      b.onclick = async () => {
        await ctx.invoke("screenshot_delete", { path: b.dataset.del }).catch((e) => ctx.toast(String(e), true));
        grid();
      };
    });
  };

  const editor = (path: string) => {
    view = "editor";
    openEditor(el, ctx, path, grid).catch(() => {
      ctx.toast("Capture introuvable", true);
      grid();
    });
  };

  // Capture ouverte depuis la fenêtre de sélection (« ⤢ Éditer »).
  const pending = ctx.storage.get<string | null>("open", null);
  ctx.storage.set("open", null);
  if (pending) editor(pending);
  else grid();

  const un = listen("screenshots-changed", () => view === "grid" && grid());
  return () => void un.then((f) => f());
}

const module: EssentialsModule = {
  id: "screenshot",
  name: "Captures d'écran",
  description: "Appuie sur Impr. écran (ou la touche de ton choix) : zone ou écran entier, annotations, copie, enregistrement et lien de partage temporaire.",
  icon: "📸",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["captures"],
  category: "productivité",
  permissions: ["screenshot", "fs.images", "apps.launch"],
  full,
  widgets: {
    small: (el, ctx) => {
      el.innerHTML = `<button class="web-shortcut" style="--brand:var(--accent)"><span class="web-shortcut-icon">📸</span><span>Capturer une zone</span></button>`;
      el.querySelector("button")!.onclick = () => ctx.invoke("screenshot_region", {}).catch((e) => ctx.toast(String(e), true));
    },
    medium: async (el, ctx) => {
      const dir = await ctx.invoke<string>("screenshot_dir");
      const draw = async () => {
        const list = await ctx.invoke<FileEntry[]>("list_images", { dir, limit: 6 }).catch(() => []);
        el.innerHTML = `<div class="shot-mini">${list.map((f) => `<button class="shot-open" data-open="${esc(f.path)}"><img src="${convertFileSrc(f.path)}" alt="" /></button>`).join("")}</div>
          <button class="btn small mt" id="cap">⬚ Capturer une zone</button>`;
        el.querySelector<HTMLElement>("#cap")!.onclick = () => ctx.invoke("screenshot_region", {}).catch((e) => ctx.toast(String(e), true));
        el.querySelectorAll<HTMLElement>("[data-open]").forEach((b) => {
          b.onclick = () => {
            ctx.storage.set("open", b.dataset.open);
            ctx.openModule("screenshot");
          };
        });
      };
      await draw();
      const un = listen("screenshots-changed", draw);
      return () => void un.then((f) => f());
    },
  },
};

export default module;
