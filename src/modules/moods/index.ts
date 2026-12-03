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
  setupArt, type StepKind, stepTitle, zoneRect,
} from "../../shared/moods";
import { showMenu } from "../../shared/filegrid";
import { api } from "../../shared/spotify";
import { icon } from "../../core/icons";
import { allMeta } from "../../shared/games";
import { layoutEditor } from "./layout";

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

interface Launchable { name: string; path: string; args: string; process: string; source: string; image: string; last_used: number }
type Picked = { kind: "app"; item: Launchable } | { kind: "spotify"; uri: string; name: string };

/** Liste des playlists Spotify du compte ; renvoie celle choisie. */
async function choosePlaylist(): Promise<{ uri: string; name: string } | null> {
  const res = await api<{ items: { name: string; uri: string; images: { url: string }[] | null }[] }>("/me/playlists?limit=50").catch(() => null);
  const list = res?.items ?? [];
  return new Promise((resolve) => {
    const { el: body, close } = modal("Quelle playlist ?", list.length
      ? `<div class="pick-grid">${list.map((p, j) => `<button class="pick-tile" data-p="${j}">${p.images?.[0] ? `<img src="${esc(p.images[0].url)}" alt="" />` : `<span class="pick-noimg">🎵</span>`}<span class="ellipsis">${esc(p.name)}</span></button>`).join("")}</div>`
      : `<p class="muted">Connecte Spotify (app Spotify → En écoute) pour voir tes playlists, ou colle le lien d'une playlist dans l'étape.</p>`);
    let done = false;
    body.querySelectorAll<HTMLElement>("[data-p]").forEach((r) => {
      r.onclick = () => {
        done = true;
        close();
        resolve({ uri: list[Number(r.dataset.p)].uri, name: list[Number(r.dataset.p)].name });
      };
    });
    const obs = new MutationObserver(() => !body.isConnected && (obs.disconnect(), !done && resolve(null)));
    obs.observe(document.body, { childList: true });
  });
}

/** Choisir une app ou un jeu (Jeux / Récentes / Toutes), ou Spotify + une playlist. */
async function pickLaunchable(ctx: ModuleContext, start: "games" | "recent" | "all" = "games"): Promise<Picked | null> {
  const [games, recent, all] = await Promise.all([
    ctx.invoke<Launchable[]>("games_list").catch(() => [] as Launchable[]),
    ctx.invoke<Launchable[]>("apps_recent").catch(() => [] as Launchable[]),
    ctx.invoke<Launchable[]>("apps_installed").catch(() => [] as Launchable[]),
  ]);
  // Pas de doublons dans les listes (même nom = même app).
  const uniq = (l: Launchable[]) => {
    const seen = new Set<string>();
    return l.filter((x) => {
      const k = x.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      return !seen.has(k) && !!seen.add(k);
    });
  };
  const lists = { games: uniq(games), recent: uniq(recent), all: uniq(all) };
  let tab = start;
  let q = "";
  return new Promise((resolve) => {
    const { el: body, close } = modal("Choisir une app ou un jeu", `
      <button class="pick-spotify" data-spotify>🎵<span class="grow"><b>Spotify + une playlist</b><span class="sub">Ouvre Spotify et lance la musique en même temps que le reste</span></span>›</button>
      <div class="tabs pick-tabs" role="tablist">
        <button class="tab" role="tab" data-tab="games">🎮 Jeux (${lists.games.length})</button>
        <button class="tab" role="tab" data-tab="recent">🕘 Récentes (${lists.recent.length})</button>
        <button class="tab" role="tab" data-tab="all">▦ Toutes les apps (${lists.all.length})</button>
      </div>
      <label class="picker-search">${icon("search", 16)}<span class="sr-only">Rechercher</span><input type="search" placeholder="Rechercher…" autocomplete="off" /></label>
      <div class="pick-list"></div>`);
    let done = false;
    const finish = (v: Picked | null) => {
      done = true;
      close();
      resolve(v);
    };
    const draw = () => {
      body.querySelectorAll<HTMLElement>("[data-tab]").forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
      const items = lists[tab].filter((x) => !q || x.name.toLowerCase().includes(q));
      const box = body.querySelector<HTMLElement>(".pick-list")!;
      box.innerHTML = !items.length
        ? `<p class="muted">${tab === "games" ? "Aucun jeu trouvé (Steam, Epic, Riot, Xbox, GOG et Ubisoft sont détectés). Regarde dans Récentes ou Toutes les apps." : "Rien ici pour l'instant."}</p>`
        : tab === "games"
          ? `<div class="pick-grid">${items.map((g, j) => `<button class="pick-tile" data-j="${j}">${g.image ? `<img src="${esc(g.image)}" alt="" loading="lazy" onerror="this.remove()" />` : `<span class="pick-noimg">🎮</span>`}<span class="ellipsis"><b>${esc(g.name)}</b></span><span class="sub">${esc(g.source)}</span></button>`).join("")}</div>`
          : items.map((a, j) => `<button class="pick-row" data-j="${j}"><span class="pick-letter">${esc(a.name.slice(0, 1).toUpperCase())}</span><span class="grow ellipsis"><b>${esc(a.name)}</b><span class="sub ellipsis">${esc(a.process || a.path)}</span></span>${a.last_used ? `<span class="sub">${new Date(a.last_used * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</span>` : ""}</button>`).join("");
      box.querySelectorAll<HTMLElement>("[data-j]").forEach((b) => (b.onclick = () => finish({ kind: "app", item: items[Number(b.dataset.j)] })));
    };
    body.querySelectorAll<HTMLElement>("[data-tab]").forEach((t) => (t.onclick = () => ((tab = t.dataset.tab as typeof tab), draw())));
    const input = body.querySelector<HTMLInputElement>(".picker-search input")!;
    input.oninput = () => ((q = input.value.trim().toLowerCase()), draw());
    input.focus();
    body.querySelector<HTMLElement>("[data-spotify]")!.onclick = async () => {
      done = true;
      close();
      const pl = await choosePlaylist();
      resolve(pl ? { kind: "spotify", ...pl } : null);
    };
    const obs = new MutationObserver(() => !body.isConnected && (obs.disconnect(), !done && resolve(null)));
    obs.observe(document.body, { childList: true });
    draw();
  });
}

/** Applique un choix à une étape (lancement d'app, ou Spotify + playlist). */
function applyPick(s: MoodStep, p: Picked, primary: number) {
  if (p.kind === "spotify") {
    Object.assign(s, { kind: "spotify", uri: p.uri, label: p.name, volume: s.volume ?? null });
    return;
  }
  Object.assign(s, {
    kind: "launch", label: p.item.name, path: p.item.path, args: p.item.args, process: p.item.process,
    monitor: s.monitor ?? primary, placement: s.placement || (p.item.source === "Steam" || p.item.source === "Epic" || p.item.source === "Riot" ? "none" : "maximize"),
  });
}

function stepFields(s: MoodStep, i: number, monitors: Monitor[]): string {
  const monSel = `<select class="input small" data-f="monitor" data-i="${i}">${monitors.map((m) => `<option value="${m.index}" ${(s.monitor ?? 0) === m.index ? "selected" : ""}>Écran ${m.index + 1}${m.primary ? " (principal)" : ""}</option>`).join("") || `<option value="0">Écran 1</option>`}</select>`;
  const custom = s.placement?.startsWith("custom:");
  const placeSel = `<select class="input small" data-f="placement" data-i="${i}">${custom ? `<option value="${esc(s.placement!)}" selected>Sur mesure (dessinée)</option>` : ""}${PLACEMENTS.map(([v, l]) => `<option value="${v}" ${!custom && (s.placement || "none") === v ? "selected" : ""}>${l}</option>`).join("")}</select><button class="chip" data-layout title="Dessiner la place de chaque fenêtre">Disposer…</button>`;
  const input = (f: keyof MoodStep, ph: string, wide = true) =>
    `<input class="input small ${wide ? "grow" : ""}" data-f="${f}" data-i="${i}" value="${esc(String(s[f] ?? ""))}" placeholder="${esc(ph)}" />`;
  switch (s.kind) {
    case "launch":
      return `<div class="row"><button class="btn small" data-pickapp="${i}">🎮 Choisir une app ou un jeu…</button>${s.label ? `<b class="ellipsis">${esc(s.label)}</b>` : ""}</div>
        <div class="row">${input("path", "…ou un programme, raccourci .lnk, steam://rungameid/…")}<button class="chip" data-browse="${i}">Parcourir</button></div>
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
    case "music":
      return `<p class="sub">Spotify est ouvert s'il ne l'est pas, puis la musique reprend là où tu l'avais laissée — en même temps que les autres étapes.</p>
        <div class="row"><label class="check">Volume de Spotify <input class="input small" type="number" min="0" max="100" data-f="volume" data-i="${i}" value="${s.volume ?? ""}" placeholder="—" style="width:70px" /> %</label></div>`;
    case "spotify":
      return `<div class="row"><button class="btn small" data-pickpl="${i}">🎵 Choisir la playlist…</button>${s.label ? `<b class="ellipsis">${esc(s.label)}</b>` : ""}</div>
        <div class="row">${input("uri", "…ou colle le lien de la playlist (Partager → Copier le lien)")}</div>
        <div class="row">${input("label", "Nom affiché (facultatif)")}<label class="check">Volume <input class="input small" type="number" min="0" max="100" data-f="volume" data-i="${i}" value="${s.volume ?? ""}" placeholder="—" style="width:70px" /> %</label></div>
        <p class="sub">Spotify est ouvert s'il ne l'est pas, puis la lecture démarre (compte Spotify connecté dans l'app).</p>`;
    default:
      return `<p class="sub">Toutes les fenêtres qui ne font pas partie de ce setup (étapes précédentes) seront réduites.</p>`;
  }
}

/**
 * Éditeur d'un setup, réutilisé par la Bibliothèque de jeux (setup d'un jeu).
 * `backLabel` : texte du bouton retour.
 */
export async function editor(el: HTMLElement, ctx: ModuleContext, mood: Mood, back: () => void, backLabel = "← Setups libres") {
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
        `<button class="btn secondary" id="back">${esc(backLabel)}</button>
         ${isNew ? "" : `<button class="btn secondary" id="shortcut" title="Crée une icône sur le Bureau Windows qui lance ce setup">${icon("pc", 16)} Raccourci Bureau</button>`}
         <button class="btn secondary" id="save">Enregistrer</button>
         <button class="btn" id="run" style="background:${mood.color}">${icon("play", 16)} Lancer</button>`) +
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
          <div class="field"><span>Image de la carte (Accueil)</span>
            <div class="row"><button class="chip" id="img-file">Choisir une image…</button><button class="chip" id="img-auto" ${mood.image ? "" : "disabled"}>Image du jeu (auto)</button></div>
            <input class="input small" id="img-url" value="${esc(mood.image ?? "")}" placeholder="…ou colle un lien d'image (https://…)" />
            <span class="sub">${mood.image ? "Image personnalisée." : "Automatique : l'image du jeu du setup est cherchée toute seule."}</span></div>
          ${isNew ? "" : `<div class="row mt"><button class="btn secondary small" id="dup">Dupliquer</button><button class="btn danger small" id="delete">Supprimer ce setup</button></div>`}
        </section>
        <section class="panel">
          <h2>Ce qui s'ouvre où</h2>
          <button class="lay-open" data-layout title="Disposer les fenêtres visuellement">${monitorMap(monitors, mood.steps, mood.color)}</button>
          <div class="row"><button class="btn small" data-layout>${icon("grid", 14)} Disposer les fenêtres visuellement</button></div>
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
        <h3 class="su-add-title">Ajouter</h3>
        <div class="su-add">
          <button class="su-tile" data-quick="games"><span>🎮</span><b>Un jeu</b><small>Steam, Epic, Xbox, Riot…</small></button>
          <button class="su-tile" data-quick="recent"><span>🚀</span><b>Une app</b><small>Discord, navigateur…</small></button>
          <button class="su-tile" data-add="music"><span>🎶</span><b>De la musique</b><small>Reprend Spotify</small></button>
          <button class="su-tile" data-addspotify><span>🎵</span><b>Une playlist</b><small>Spotify</small></button>
          <button class="su-tile" data-add="volume"><span>🔊</span><b>Le volume</b><small>d'une app</small></button>
          <button class="su-tile" data-add="audio_output"><span>🎧</span><b>La sortie son</b><small>Casque ou enceintes</small></button>
          <button class="su-tile" data-add="url"><span>🌐</span><b>Un site</b><small>Dans le navigateur</small></button>
          <button class="su-tile" data-add="minimize_others"><span>🧹</span><b>Ranger le reste</b><small>Réduit les autres fenêtres</small></button>
        </div>
        <details class="su-more"><summary>Plus d'actions</summary>
          <div class="add-steps">${(["place", "close", "wait", "power", "page"] as StepKind[]).map((k) => `<button class="chip" data-add="${k}">${STEP_INFO[k][0]} ${STEP_INFO[k][1]}</button>`).join("")}</div>
        </details>
        <p class="sub mt">Astuce : pour trouver le nom de processus d'une app, ouvre-la puis clique sur « Choisir… ». Les chemins peuvent utiliser %LOCALAPPDATA%, %APPDATA%, %ProgramFiles%.</p>
      </section>`;
    bind();
  };

  const bind = () => {
    const $ = <T extends HTMLElement>(s: string) => el.querySelector<T>(s);
    $("#back")!.onclick = back;
    el.querySelectorAll<HTMLElement>("[data-layout]").forEach((b) => (b.onclick = () => layoutEditor(ctx, mood.steps, monitors, () => (save(), draw()))));
    $("#shortcut")?.addEventListener("click", () => desktopShortcut(ctx, mood));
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
    $("#img-file")?.addEventListener("click", async () => {
      const p = await open({ title: "Image de la carte", filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }] });
      if (typeof p === "string") ((mood.image = p), draw());
    });
    $("#img-auto")?.addEventListener("click", () => ((mood.image = undefined), draw()));
    $<HTMLInputElement>("#img-url")?.addEventListener("change", (e) => ((mood.image = (e.target as HTMLInputElement).value.trim() || undefined), draw()));
    $("#dup")?.addEventListener("click", () => {
      const { id: _id, hotkey: _hk, onStartup: _st, lastRun: _lr, ...rest } = structuredClone(mood);
      const copy = newMood({ ...rest, name: `${mood.name} (copie)` });
      setMoods([...getMoods(), copy]);
      ctx.toast(`« ${copy.name} » créé`);
      back();
    });
    el.querySelector<HTMLElement>("[data-addspotify]")?.addEventListener("click", async () => {
      const pl = await choosePlaylist();
      if (!pl) return;
      mood.steps.push({ kind: "spotify", uri: pl.uri, label: pl.name, volume: null });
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
        const pl = await choosePlaylist();
        if (!pl) return;
        const st = mood.steps[Number(b.dataset.pickpl)];
        st.uri = pl.uri;
        st.label = pl.name;
        draw();
      };
    });
    el.querySelectorAll<HTMLElement>("[data-pickapp]").forEach((b) => {
      b.onclick = async () => {
        const picked = await pickLaunchable(ctx);
        if (!picked) return;
        applyPick(mood.steps[Number(b.dataset.pickapp)], picked, monitors.find((m) => m.primary)?.index ?? 0);
        draw();
      };
    });
    el.querySelectorAll<HTMLElement>("[data-quick]").forEach((b) => {
      b.onclick = async () => {
        const primary = monitors.find((m) => m.primary)?.index ?? 0;
        const picked = await pickLaunchable(ctx, b.dataset.quick as "games" | "recent" | "all");
        if (!picked) return;
        const st: MoodStep = { kind: "launch", monitor: primary };
        applyPick(st, picked, primary);
        mood.steps.push(st);
        draw();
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

/** Raccourci sur le Bureau Windows qui lance ce setup, même app fermée. */
function desktopShortcut(ctx: ModuleContext, m: Mood) {
  ctx.invoke<string>("setup_shortcut", { id: m.id, name: m.name })
    .then(() => ctx.toast(`Raccourci « ${m.name} » créé sur le Bureau`))
    .catch((e) => ctx.toast(String(e), true));
}

/** Nouveau setup à partir d'un jeu ou d'une app : nom et première étape remplis. */
async function startFrom(ctx: ModuleContext, kind: "games" | "recent"): Promise<Mood | null> {
  const picked = await pickLaunchable(ctx, kind);
  if (!picked) return null;
  const st: MoodStep = { kind: "launch", monitor: 0 };
  applyPick(st, picked, 0);
  const name = picked.kind === "app" ? picked.item.name : picked.name;
  return newMood({ name, icon: kind === "games" ? "🎮" : "🚀", color: COLORS[getMoods().length % COLORS.length], steps: [st] });
}

function full(el: HTMLElement, ctx: ModuleContext) {
  let stopEditor: (() => void) | void;
  const list = () => {
    stopEditor?.();
    // Les setups reliés à un jeu sont dans la Bibliothèque (fiche du jeu).
    const linked = new Set(Object.values(allMeta()).map((x) => x.setupId).filter(Boolean));
    const moods = getMoods().filter((m) => !linked.has(m.id));
    el.innerHTML =
      pageHeader("Setups libres", `Prépare ton PC en un clic pour travailler, te poser ou streamer : tes apps sur le bon écran, ta musique, le reste rangé.${linked.size ? ` Les setups de tes jeux (${linked.size}) sont dans la Bibliothèque.` : ""}`,
        `<button class="btn" id="new">＋ Nouveau setup</button>`) +
      (moods.length
        ? `<div class="su-grid">${moods.map((m) => `<article class="su-card" style="--mood:${m.color}">
            <button class="su-art" data-run="${m.id}" aria-label="Lancer ${esc(m.name)}">
              <span class="su-img" data-art="${m.id}"><span class="su-emoji">${esc(m.icon)}</span></span>
              <span class="su-play">▶</span>
            </button>
            <div class="su-body">
              <div class="su-title"><h3 class="ellipsis">${esc(m.name)}</h3>
                <button class="icon-btn" data-menu="${m.id}" title="Plus d'options" aria-label="Plus d'options pour ${esc(m.name)}">⋯</button></div>
              <div class="su-steps">${m.steps.slice(0, 7).map((st) => `<span title="${esc(stepTitle(st))}">${STEP_INFO[st.kind][0]}</span>`).join("")}${m.steps.length > 7 ? `<span>+${m.steps.length - 7}</span>` : ""}
                <span class="sub">${m.steps.length} étape${m.steps.length > 1 ? "s" : ""}</span></div>
              <div class="su-tags">${m.hotkey ? `<kbd>${esc(prettyKey(m.hotkey))}</kbd>` : ""}${m.onStartup ? `<span class="chip">Au démarrage</span>` : ""}</div>
              <div class="row"><button class="btn small su-launch" data-run="${m.id}">${icon("play", 14)} Lancer</button><button class="btn secondary small" data-edit="${m.id}">Modifier</button></div>
            </div>
          </article>`).join("")}
          <button class="su-card su-new" id="new2"><span>＋</span><b>Nouveau setup</b></button></div>`
        : `<section class="su-empty"><h2>Crée ton premier setup</h2>
            <p class="sub">Un setup lance tout ce dont tu as besoin d'un coup : ton jeu, Discord sur le 2e écran, ta musique à 10 %, et range le reste.</p>
            <div class="su-add"><button class="su-tile" data-start="games"><span>🎮</span><b>À partir d'un jeu</b><small>Tes jeux sont détectés</small></button>
              <button class="su-tile" data-start="recent"><span>🚀</span><b>À partir d'une app</b><small>Tes apps récentes</small></button>
              <button class="su-tile" data-start="blank"><span>✨</span><b>Setup vide</b><small>Je compose moi-même</small></button></div></section>`);
    const create = async () => {
      const { el: body, close } = modal("Nouveau setup", `<div class="su-add">
        <button class="su-tile" data-start="games"><span>🎮</span><b>À partir d'un jeu</b><small>Tes jeux sont détectés</small></button>
        <button class="su-tile" data-start="recent"><span>🚀</span><b>À partir d'une app</b><small>Tes apps récentes</small></button>
        <button class="su-tile" data-start="blank"><span>✨</span><b>Setup vide</b><small>Je compose moi-même</small></button></div>`);
      body.querySelectorAll<HTMLElement>("[data-start]").forEach((b) => (b.onclick = () => (close(), start(b.dataset.start!))));
    };
    const start = async (kind: string) => {
      const m = kind === "blank" ? newMood() : await startFrom(ctx, kind as "games" | "recent");
      if (m) edit(m);
    };
    el.querySelector<HTMLElement>("#new")!.onclick = create;
    el.querySelector<HTMLElement>("#new2")?.addEventListener("click", create);
    el.querySelectorAll<HTMLElement>("[data-start]").forEach((b) => (b.onclick = () => start(b.dataset.start!)));
    el.querySelectorAll<HTMLElement>("[data-run]").forEach((b) => (b.onclick = () => runMood(getMoods().find((m) => m.id === b.dataset.run)!)));
    el.querySelectorAll<HTMLElement>("[data-edit]").forEach((b) => (b.onclick = () => edit(structuredClone(getMoods().find((m) => m.id === b.dataset.edit)!))));
    el.querySelectorAll<HTMLElement>("[data-menu]").forEach((b) => {
      b.onclick = () => {
        const m = getMoods().find((x) => x.id === b.dataset.menu)!;
        const r = b.getBoundingClientRect();
        showMenu(r.left - 160, r.bottom + 4, [
          ["Lancer", () => runMood(m)],
          ["✎ Modifier", () => edit(structuredClone(m))],
          ["Dupliquer", () => {
            const { id: _id, hotkey: _hk, onStartup: _st, lastRun: _lr, ...rest } = structuredClone(m);
            setMoods([...getMoods(), newMood({ ...rest, name: `${m.name} (copie)` })]);
            ctx.toast(`« ${m.name} (copie) » créé`);
            list();
          }],
          ["Raccourci sur le Bureau", () => desktopShortcut(ctx, m)],
          "-",
          ["Supprimer", () => {
            if (!confirm(`Supprimer « ${m.name} » ?`)) return;
            ctx.invoke("hotkey_clear", { action: `mood:${m.id}` }).catch(() => {});
            setMoods(getMoods().filter((x) => x.id !== m.id));
            list();
          }],
        ]);
      };
    });
    // Images des jeux (chargées en arrière-plan).
    for (const m of moods) {
      setupArt(m).then((art) => {
        const box = el.querySelector<HTMLElement>(`[data-art="${m.id}"]`);
        if (!art || !box) return;
        const img = new Image();
        img.alt = "";
        img.src = art.capsule;
        img.onerror = () => img.src !== art.header && (img.src = art.header);
        img.onload = () => (box.innerHTML = "", box.appendChild(img));
      });
    }
  };
  const edit = async (m: Mood) => {
    stopEditor = await editor(el, ctx, m, list);
  };
  list();
  return () => stopEditor?.();
}

const module: EssentialsModule = {
  id: "moods",
  name: "Setups libres",
  description: "Tes setups sans jeu (Travail, Chill…) : tes apps sur les bons écrans, ta musique, le volume, le reste rangé — en un clic ou depuis le Bureau.",
  icon: "🪄",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["jeux"],
  category: "productivité",
  permissions: ["apps.run", "media", "system.optimize", "audio"],
  full,
};

export default module;
