/**
 * Mood Auto : crée des « moods » (Travail, Gaming, Chill…) qui lancent tes
 * apps, les placent sur le bon écran et dans la bonne zone, réduisent ou
 * ferment le reste, en un clic ou un raccourci clavier.
 */

import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { installedApps } from "../../core/registry";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, modal, pageHeader } from "../../core/ui";
import { chooseHotkey, prettyKey } from "../../shared/media";
import {
  getMoods, type Monitor, type Mood, type MoodStep, newMood, PLACEMENTS, runMood, setMoods, STEP_INFO,
  type StepKind, stepTitle, templates, zoneRect,
} from "../../shared/moods";
import { api } from "../../shared/spotify";

const ICONS = ["✨", "💼", "🎯", "🎮", "🛋️", "🎧", "📚", "🎬", "🌙", "☀️", "🔥", "🧠", "🏋️", "🍿", "💬", "🚀"];
const COLORS = ["#4f8cff", "#8b5cf6", "#ec4899", "#ff4655", "#f59e0b", "#10b981", "#06b6d4", "#64748b"];

/** Plan des écrans avec les fenêtres placées par le mood. */
function monitorMap(monitors: Monitor[], steps: MoodStep[], color: string): string {
  if (!monitors.length) return `<p class="sub">Écrans non détectés.</p>`;
  const minX = Math.min(...monitors.map((m) => m.x));
  const minY = Math.min(...monitors.map((m) => m.y));
  const maxX = Math.max(...monitors.map((m) => m.x + m.width));
  const maxY = Math.max(...monitors.map((m) => m.y + m.height));
  const W = maxX - minX;
  const H = maxY - minY;
  return `<div class="mon-map" style="aspect-ratio:${W}/${H}">${monitors.map((m) => {
    const wins = steps
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => (s.kind === "launch" || s.kind === "place") && (s.monitor ?? 0) === m.index && s.placement && s.placement !== "none");
    return `<div class="mon" style="left:${((m.x - minX) / W) * 100}%;top:${((m.y - minY) / H) * 100}%;width:${(m.width / W) * 100}%;height:${(m.height / H) * 100}%">
      <span class="mon-name">${m.index + 1}${m.primary ? " · principal" : ""}</span>
      ${wins.map(({ s, i }) => {
        const [x, y, w, h] = zoneRect(s.placement);
        return `<div class="mon-win" style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%;--c:${color}"><b>${i + 1}</b> ${esc(stepTitle(s))}</div>`;
      }).join("")}
    </div>`;
  }).join("")}</div>`;
}

function stepFields(s: MoodStep, i: number, monitors: Monitor[]): string {
  const monSel = `<select class="input small" data-f="monitor" data-i="${i}">${monitors.map((m) => `<option value="${m.index}" ${(s.monitor ?? 0) === m.index ? "selected" : ""}>Écran ${m.index + 1}${m.primary ? " (principal)" : ""}</option>`).join("") || `<option value="0">Écran 1</option>`}</select>`;
  const placeSel = `<select class="input small" data-f="placement" data-i="${i}">${PLACEMENTS.map(([v, l]) => `<option value="${v}" ${(s.placement || "none") === v ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  const input = (f: keyof MoodStep, ph: string, wide = true) =>
    `<input class="input small ${wide ? "grow" : ""}" data-f="${f}" data-i="${i}" value="${esc(String(s[f] ?? ""))}" placeholder="${esc(ph)}" />`;
  switch (s.kind) {
    case "launch":
      return `<div class="row">${input("path", "Programme, raccourci .lnk, steam://rungameid/…")}<button class="chip" data-browse="${i}">Parcourir</button></div>
        <div class="row">${input("args", "Arguments (facultatif)")}${input("process", "Processus de la fenêtre (ex. Discord.exe)")}<button class="chip" data-pickwin="${i}">Choisir…</button></div>
        <div class="row">${monSel}${placeSel}${input("label", "Nom affiché (facultatif)")}</div>`;
    case "url":
      return `<div class="row">${input("url", "https://…")}${input("label", "Nom affiché (facultatif)")}</div>
        <p class="sub">Pour placer la page, ajoute ensuite « Placer une fenêtre » avec ton navigateur (chrome.exe, msedge.exe…).</p>`;
    case "place":
      return `<div class="row">${input("process", "Processus (ex. chrome.exe)")}<button class="chip" data-pickwin="${i}">Choisir…</button></div><div class="row">${monSel}${placeSel}</div>`;
    case "close":
      return `<div class="row">${input("process", "Processus à fermer (ex. Code.exe)")}<button class="chip" data-pickwin="${i}">Choisir…</button></div>`;
    case "wait":
      return `<div class="row"><input class="input small" type="number" min="0" max="120" step="0.5" data-f="seconds" data-i="${i}" value="${s.seconds ?? 2}" /> secondes</div>`;
    case "power":
      return `<div class="row"><select class="input small" data-f="guid" data-i="${i}" data-power></select></div>`;
    case "page":
      return `<div class="row"><select class="input small" data-f="route" data-i="${i}">
        <option value="home">Accueil</option><option value="desk" ${s.route === "desk" ? "selected" : ""}>Bureau</option>
        ${installedApps().map((a) => `<option value="app:${a.id}" ${s.route === `app:${a.id}` ? "selected" : ""}>${esc(a.icon)} ${esc(a.name)}</option>`).join("")}</select></div>`;
    case "volume":
      return `<div class="row">${input("process", "App (ex. Spotify.exe) ou « master » pour le volume général")}<button class="chip" data-pickaudio="${i}">Choisir…</button></div>
        <div class="row"><input type="range" min="0" max="100" step="1" data-f="level" data-i="${i}" value="${s.level ?? 50}" class="grow" /><b>${s.level ?? 50} %</b></div>
        <p class="sub">Réglé dès que l'app fait du son (jusqu'à 45 s après), sans bloquer les étapes suivantes.</p>`;
    case "audio_output":
      return `<div class="row"><select class="input small grow" data-f="name" data-i="${i}" data-outputs><option value="${esc(s.name ?? "")}">${esc(s.name || "Choisir une sortie…")}</option></select></div>`;
    case "spotify":
      return `<div class="row">${input("uri", "Lien de la playlist (Partager → Copier le lien)")}<button class="chip" data-pickpl="${i}">Mes playlists…</button></div>
        <div class="row">${input("label", "Nom affiché (facultatif)")}<label class="check">Volume <input class="input small" type="number" min="0" max="100" data-f="volume" data-i="${i}" value="${s.volume ?? ""}" placeholder="—" style="width:70px" /> %</label></div>
        <p class="sub">Spotify est ouvert s'il ne l'est pas, puis la lecture démarre (compte Spotify connecté dans l'app).</p>`;
    default:
      return `<p class="sub">Toutes les fenêtres qui ne font pas partie de ce setup (étapes précédentes) seront réduites.</p>`;
  }
}

async function editor(el: HTMLElement, ctx: ModuleContext, mood: Mood, back: () => void) {
  const monitors = await ctx.invoke<Monitor[]>("mood_monitors").catch(() => []);
  const plans = await ctx.invoke<{ guid: string; name: string }[]>("power_plans").catch(() => []);
  const isNew = !getMoods().some((m) => m.id === mood.id);
  const status: Record<number, [string, string]> = {};

  const save = () => {
    const list = getMoods();
    setMoods(list.some((m) => m.id === mood.id) ? list.map((m) => (m.id === mood.id ? mood : m)) : [...list, mood]);
  };

  const draw = () => {
    el.innerHTML =
      pageHeader(`${mood.icon} ${mood.name}`, `${mood.steps.length} étape${mood.steps.length > 1 ? "s" : ""}`,
        `<button class="btn secondary" id="back">← Mes setups</button>
         <button class="btn secondary" id="save">💾 Enregistrer</button>
         <button class="btn" id="run" style="background:${mood.color}">▶ Lancer</button>`) +
      `<div class="mood-editor">
        <section class="panel">
          <h2>Réglages</h2>
          <label class="field"><span>Nom</span><input class="input" id="name" value="${esc(mood.name)}" maxlength="40" /></label>
          <div class="field"><span>Icône</span><div class="icon-pick">${ICONS.map((i) => `<button class="${i === mood.icon ? "active" : ""}" data-icon="${i}">${i}</button>`).join("")}
            <input class="input small" id="icon" value="${esc(mood.icon)}" maxlength="4" style="width:56px" /></div></div>
          <div class="field"><span>Couleur</span><div class="icon-pick">${COLORS.map((c) => `<button class="color-dot ${c === mood.color ? "active" : ""}" data-color="${c}" style="background:${c}"></button>`).join("")}
            <input type="color" id="color" value="${mood.color}" /></div></div>
          <div class="field"><span>Raccourci clavier</span><div class="row"><b>${esc(prettyKey(mood.hotkey))}</b>
            <button class="chip" id="hotkey">${mood.hotkey ? "Changer" : "Ajouter"}</button>${mood.hotkey ? `<button class="chip" id="nokey">Retirer</button>` : ""}</div></div>
          <label class="check"><input type="checkbox" id="startup" ${mood.onStartup ? "checked" : ""} /> Lancer au démarrage d'EssentialsApp</label>
          ${isNew ? "" : `<button class="btn danger small mt" id="delete">Supprimer ce setup</button>`}
        </section>
        <section class="panel">
          <h2>Ce qui s'ouvre où</h2>
          ${monitorMap(monitors, mood.steps, mood.color)}
          <p class="sub">${monitors.length} écran${monitors.length > 1 ? "s" : ""} détecté${monitors.length > 1 ? "s" : ""}. Les jeux en plein écran s'ouvrent sur l'écran principal de Windows.</p>
        </section>
      </div>
      <section class="panel">
        <h2>Étapes</h2>
        <div class="steps-list">${mood.steps.map((s, i) => `<div class="mood-step ${status[i]?.[0] ?? ""}">
          <div class="row"><span class="step-num" style="background:${mood.color}">${i + 1}</span>
            <b class="grow">${STEP_INFO[s.kind][0]} ${STEP_INFO[s.kind][1]}</b>
            ${status[i] ? `<span class="sub">${status[i][0] === "ok" ? "✅" : status[i][0] === "err" ? "⚠️" : "⏳"} ${esc(status[i][1])}</span>` : ""}
            <button class="icon-btn" data-up="${i}" ${i === 0 ? "disabled" : ""}>↑</button>
            <button class="icon-btn" data-down="${i}" ${i === mood.steps.length - 1 ? "disabled" : ""}>↓</button>
            <button class="icon-btn" data-del="${i}">×</button></div>
          ${stepFields(s, i, monitors)}
        </div>`).join("") || `<p class="muted">Aucune étape. Ajoute-en ci-dessous.</p>`}</div>
        <div class="add-steps">${(Object.keys(STEP_INFO) as StepKind[]).map((k) => `<button class="chip" data-add="${k}">${STEP_INFO[k][0]} ${STEP_INFO[k][1]}</button>`).join("")}</div>
        <p class="sub mt">Astuce : pour trouver le nom de processus d'une app, ouvre-la puis clique sur « Choisir… ». Les chemins peuvent utiliser %LOCALAPPDATA%, %APPDATA%, %ProgramFiles%.</p>
      </section>`;
    bind();
  };

  const bind = () => {
    const $ = <T extends HTMLElement>(s: string) => el.querySelector<T>(s);
    $("#back")!.onclick = back;
    $("#save")!.onclick = () => (save(), ctx.toast("Setup enregistré"));
    $("#run")!.onclick = () => (save(), runMood(mood));
    $<HTMLInputElement>("#name")!.oninput = (e) => (mood.name = (e.target as HTMLInputElement).value);
    $<HTMLInputElement>("#icon")!.onchange = (e) => ((mood.icon = (e.target as HTMLInputElement).value || "✨"), draw());
    $<HTMLInputElement>("#color")!.onchange = (e) => ((mood.color = (e.target as HTMLInputElement).value), draw());
    $<HTMLInputElement>("#startup")!.onchange = (e) => (mood.onStartup = (e.target as HTMLInputElement).checked);
    el.querySelectorAll<HTMLElement>("[data-icon]").forEach((b) => (b.onclick = () => ((mood.icon = b.dataset.icon!), draw())));
    el.querySelectorAll<HTMLElement>("[data-color]").forEach((b) => (b.onclick = () => ((mood.color = b.dataset.color!), draw())));
    $("#hotkey")!.onclick = () => chooseHotkey(ctx, `mood:${mood.id}`, mood.name, (k) => ((mood.hotkey = k), save(), draw()));
    $("#nokey")?.addEventListener("click", () => {
      ctx.invoke("hotkey_clear", { action: `mood:${mood.id}` });
      mood.hotkey = undefined;
      save();
      draw();
    });
    $("#delete")?.addEventListener("click", () => {
      ctx.invoke("hotkey_clear", { action: `mood:${mood.id}` });
      setMoods(getMoods().filter((m) => m.id !== mood.id));
      back();
    });

    // Champs des étapes
    el.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-f]").forEach((f) => {
      f.onchange = () => {
        const s = mood.steps[Number(f.dataset.i)];
        const k = f.dataset.f as keyof MoodStep;
        const v = k === "monitor" || k === "seconds" || k === "level" ? Number(f.value) : k === "volume" ? (f.value === "" ? null : Number(f.value)) : f.value;
        (s as unknown as Record<string, unknown>)[k] = v;
        draw();
      };
    });
    el.querySelectorAll<HTMLSelectElement>("[data-outputs]").forEach(async (sel) => {
      const s = mood.steps[Number(sel.dataset.i)];
      const outs = await ctx.invoke<{ id: string; name: string; default: boolean }[]>("audio_outputs").catch(() => []);
      if (!outs.length) return;
      sel.innerHTML = `<option value="">Choisir une sortie…</option>` + outs.map((o) => `<option value="${esc(o.name)}" ${o.name === s.name ? "selected" : ""}>${esc(o.name)}${o.default ? " (actuelle)" : ""}</option>`).join("");
    });
    el.querySelectorAll<HTMLElement>("[data-pickaudio]").forEach((b) => {
      b.onclick = async () => {
        const mix = await ctx.invoke<{ apps: { key: string; name: string }[] }>("audio_mixer").catch(() => null);
        const apps = [{ key: "master", name: "Volume général" }, ...(mix?.apps ?? [])];
        const { el: body, close } = modal("Apps qui font du son", `<p class="sub">Lance l'app (et un son) pour qu'elle apparaisse ici, ou tape son nom à la main.</p>${apps.map((a, j) => `<div class="picker-row" data-a="${j}" style="cursor:pointer"><b>${esc(a.name)}</b><span class="sub">${esc(a.key)}</span></div>`).join("")}`);
        body.querySelectorAll<HTMLElement>("[data-a]").forEach((r) => {
          r.onclick = () => {
            mood.steps[Number(b.dataset.pickaudio)].process = apps[Number(r.dataset.a)].key;
            close();
            draw();
          };
        });
      };
    });
    el.querySelectorAll<HTMLElement>("[data-pickpl]").forEach((b) => {
      b.onclick = async () => {
        const res = await api<{ items: { name: string; uri: string }[] }>("/me/playlists?limit=50").catch(() => null);
        const list = res?.items ?? [];
        const { el: body, close } = modal("Mes playlists Spotify", list.length
          ? list.map((p, j) => `<div class="picker-row" data-p="${j}" style="cursor:pointer"><b>${esc(p.name)}</b></div>`).join("")
          : `<p class="muted">Connecte Spotify (app Spotify → En écoute) pour choisir une playlist, ou colle son lien.</p>`);
        body.querySelectorAll<HTMLElement>("[data-p]").forEach((r) => {
          r.onclick = () => {
            const st = mood.steps[Number(b.dataset.pickpl)];
            st.uri = list[Number(r.dataset.p)].uri;
            if (!st.label) st.label = list[Number(r.dataset.p)].name;
            close();
            draw();
          };
        });
      };
    });
    el.querySelectorAll<HTMLSelectElement>("[data-power]").forEach((sel) => {
      const s = mood.steps[Number(sel.dataset.i)];
      sel.innerHTML = plans.length
        ? plans.map((p) => `<option value="${esc(p.guid)}" ${p.guid === s.guid ? "selected" : ""}>${esc(p.name)}</option>`).join("")
        : `<option value="">Disponible sur Windows</option>`;
      if (!s.guid && plans[0]) s.guid = plans[0].guid;
    });
    el.querySelectorAll<HTMLElement>("[data-add]").forEach((b) => {
      b.onclick = () => {
        const kind = b.dataset.add as StepKind;
        const primary = monitors.find((m) => m.primary)?.index ?? 0;
        mood.steps.push({ kind, monitor: primary, placement: kind === "launch" || kind === "place" ? "maximize" : undefined, seconds: kind === "wait" ? 2 : undefined, route: kind === "page" ? "home" : undefined, level: kind === "volume" ? 50 : undefined });
        draw();
      };
    });
    const move = (i: number, d: number) => {
      [mood.steps[i], mood.steps[i + d]] = [mood.steps[i + d], mood.steps[i]];
      draw();
    };
    el.querySelectorAll<HTMLElement>("[data-up]").forEach((b) => (b.onclick = () => move(Number(b.dataset.up), -1)));
    el.querySelectorAll<HTMLElement>("[data-down]").forEach((b) => (b.onclick = () => move(Number(b.dataset.down), 1)));
    el.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => (b.onclick = () => (mood.steps.splice(Number(b.dataset.del), 1), draw())));
    el.querySelectorAll<HTMLElement>("[data-browse]").forEach((b) => {
      b.onclick = async () => {
        const p = await open({ title: "Programme, raccourci ou jeu", filters: [{ name: "Programmes", extensions: ["exe", "lnk", "url", "bat", "app", "*"] }] });
        if (typeof p !== "string") return;
        const s = mood.steps[Number(b.dataset.browse)];
        s.path = p;
        if (!s.process && /\.exe$/i.test(p)) s.process = p.split(/[\\/]/).pop();
        draw();
      };
    });
    el.querySelectorAll<HTMLElement>("[data-pickwin]").forEach((b) => {
      b.onclick = async () => {
        const wins = await ctx.invoke<{ process: string; title: string }[]>("mood_windows").catch(() => []);
        const { el: body, close } = modal("Fenêtres ouvertes", wins.length
          ? `<p class="sub">Choisis l'app dont la fenêtre doit être placée.</p>${wins.map((w, i) => `<div class="picker-row" data-w="${i}" style="cursor:pointer"><b>${esc(w.process)}</b><span class="sub ellipsis grow">${esc(w.title)}</span></div>`).join("")}`
          : `<p class="muted">Aucune fenêtre trouvée (disponible sur Windows). Ouvre l'app puis réessaie.</p>`);
        body.querySelectorAll<HTMLElement>("[data-w]").forEach((r) => {
          r.onclick = () => {
            mood.steps[Number(b.dataset.pickwin)].process = wins[Number(r.dataset.w)].process;
            close();
            draw();
          };
        });
      };
    });
  };

  // Suivi en direct quand le mood est lancé depuis l'éditeur.
  const un = listen<{ run: string; index: number; status: string; message: string }>("mood-step", (e) => {
    if (e.payload.run !== mood.id) return;
    status[e.payload.index] = [e.payload.status, e.payload.message];
    if (el.isConnected) draw();
  });
  draw();
  return () => void un.then((f) => f());
}

function full(el: HTMLElement, ctx: ModuleContext) {
  let stopEditor: (() => void) | void;
  const list = () => {
    stopEditor?.();
    const moods = getMoods();
    el.innerHTML =
      pageHeader("Setups", "Un clic pour préparer ton PC : les bonnes apps, sur les bons écrans, le reste rangé",
        `<button class="btn" id="new">＋ Nouveau setup</button>`) +
      (moods.length ? `<div class="mood-grid">${moods.map((m) => `<article class="mood-card" style="--mood:${m.color}">
          <div class="mood-head"><span class="mood-icon">${esc(m.icon)}</span><div class="grow"><h3>${esc(m.name)}</h3>
            <span class="sub">${m.steps.length} étapes${m.hotkey ? ` · ${esc(prettyKey(m.hotkey))}` : ""}${m.onStartup ? " · au démarrage" : ""}</span></div></div>
          <div class="mood-steps-mini">${m.steps.slice(0, 6).map((s) => `<span>${STEP_INFO[s.kind][0]} ${esc(stepTitle(s))}</span>`).join("")}</div>
          <div class="row"><button class="btn small mood-run" data-run="${m.id}">▶ Lancer</button><span class="grow"></span><button class="chip" data-edit="${m.id}">✎ Modifier</button></div>
        </article>`).join("")}</div>` : `<section class="panel"><p>Aucun setup pour l'instant. Pars d'un modèle :</p></section>`) +
      `<h2 class="mt">Modèles</h2><div class="mood-grid">${templates().map((t, i) => `<article class="mood-card template" style="--mood:${t.color}">
        <div class="mood-head"><span class="mood-icon">${t.icon}</span><div class="grow"><h3>${esc(t.name)}</h3><span class="sub">${t.steps.length} étapes · à adapter</span></div></div>
        <div class="mood-steps-mini">${t.steps.map((s) => `<span>${STEP_INFO[s.kind][0]} ${esc(stepTitle(s))}</span>`).join("")}</div>
        <button class="chip" data-tpl="${i}">Utiliser ce modèle</button></article>`).join("")}</div>`;
    el.querySelector<HTMLElement>("#new")!.onclick = () => edit(newMood());
    el.querySelectorAll<HTMLElement>("[data-run]").forEach((b) => (b.onclick = () => runMood(getMoods().find((m) => m.id === b.dataset.run)!)));
    el.querySelectorAll<HTMLElement>("[data-edit]").forEach((b) => (b.onclick = () => edit(structuredClone(getMoods().find((m) => m.id === b.dataset.edit)!))));
    el.querySelectorAll<HTMLElement>("[data-tpl]").forEach((b) => (b.onclick = () => edit(newMood(templates()[Number(b.dataset.tpl)]))));
  };
  const edit = async (m: Mood) => {
    stopEditor = await editor(el, ctx, m, list);
  };
  list();
  return () => stopEditor?.();
}

const module: EssentialsModule = {
  id: "moods",
  name: "Éditeur de setups",
  description: "Crée des scénarios façon Raccourcis iOS : lance tes apps, place chaque fenêtre sur le bon écran, range le reste.",
  icon: "🪄",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["mood-auto"],
  category: "productivité",
  permissions: ["apps.run", "media", "system.optimize"],
  full,
};

export default module;
