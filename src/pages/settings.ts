/**
 * Page « Paramètres » : tout ce qui n'est pas de l'apparence.
 * - Nouveautés du code (git pull en un clic, pour l'app lancée depuis le code) ;
 * - mises à jour de l'app installée ;
 * - démarrage avec l'ordinateur ;
 * - raccourcis clavier ;
 * - recherche de fichiers (index) ;
 * - mémoire (veille des pages web) et mode jeu ;
 * - comptes connectés ;
 * - à propos.
 */

import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { APP_SHORTCUTS, GLOBAL_SHORTCUTS, appShortcut, captureCombo, globalDefaults, globalShortcuts, pretty, setAppShortcut, setGlobalShortcut } from "../core/shortcuts";
import { configureGameMode, gameModeState, listenGameMode, onGameMode, type GameModeState } from "../core/gamemode";
import { getSettings, updateSettings } from "../core/settings";
import type { Cleanup } from "../core/types";
import { esc, every, fmtBytes, pageHeader, toast } from "../core/ui";
import { checkForUpdates } from "../shared/updater";

export interface DevStatus { available: boolean; branch: string; head: string; behind: number; changes: string[]; dirty: boolean }
interface DevUpdate { updated: boolean; from: string; to: string; files: string[]; npm: boolean; rebuild: boolean }
interface FinderStatus { indexed: number; building: boolean; scanned: number; built_at: number; took_ms: number }
export interface AppMemory { bytes: number; processes: number; web_views: number; sleeping: number }

/** « 412 Mo » : la mémoire de l'app, arrondie au Mo. */
export const fmtMemory = (b: number) => (b >= 1024 ** 3 ? fmtBytes(b) : `${Math.round(b / 1024 ** 2)} Mo`);
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Réglages de sobriété envoyés au cœur natif (au démarrage et à chaque changement). */
export function pushPerfSettings(): void {
  const s = getSettings();
  invoke("web_sleep_config", { minutes: s.webSleep }).catch(() => {});
  configureGameMode(s.gameMode);
}

const fail = (e: unknown) => toast(String(e), true);

/** Nouveautés du code en attente (point sur le bouton Paramètres). */
let behind = 0;
export const hasDevUpdate = () => behind > 0;
const setBehind = (n: number) => {
  behind = n;
  document.querySelector('[data-route="customize"]')?.classList.toggle("has-update", n > 0);
};

/** Récupère les nouveautés (git pull) et explique ce qui va se passer. */
export async function pullUpdates(onDone?: () => void): Promise<void> {
  toast("Récupération des nouveautés…");
  try {
    const r = await invoke<DevUpdate>("dev_update");
    if (!r.updated) {
      toast("Tu as déjà la dernière version.");
    } else if (r.rebuild) {
      toast(`Nouveautés récupérées (${r.files.length} fichiers)${r.npm ? ", composants installés" : ""}. L'app se recompile et redémarre toute seule (1 à 3 min).`);
    } else {
      toast(`Nouveautés récupérées (${r.files.length} fichiers). Rechargement…`);
      setTimeout(() => location.reload(), 1800);
    }
    setBehind(0);
  } catch (e) {
    fail(e);
  }
  onDone?.();
}

/** Au démarrage puis toutes les 30 min : un point sur « Paramètres » s'il y a des nouveautés. */
export function watchDevUpdates(): void {
  const check = async () => {
    if (!getSettings().devCheck) return;
    const s = await invoke<DevStatus>("dev_status").catch(() => null);
    if (!s?.available) return;
    setBehind(s.behind);
    if (s.behind > 0 && getSettings().devAutoPull && !s.dirty) pullUpdates();
  };
  setTimeout(check, 8000);
  setInterval(check, 30 * 60 * 1000);
}

/** Dernier état connu des nouveautés : affiché tout de suite, rafraîchi ensuite. */
let lastDev: DevStatus | null = null;

/**
 * Réglages « système », affichés dans l'onglet Système de Personnaliser.
 * Les réponses lentes (git, index…) peuvent arriver après qu'on a changé de
 * page : on n'écrit alors plus rien (plus d'erreurs ni de page qui se fige).
 */
export function renderSettings(page: HTMLElement, withHeader = true): Cleanup {
  const s = getSettings();
  let alive = true;
  page.innerHTML =
    (withHeader ? pageHeader("Paramètres", "Mises à jour, démarrage, raccourcis et comptes") : "") +
    `<div class="settings">
      <section class="panel settings-wide" id="dev" hidden>
        <div class="dev-head"><div><h2>Nouveautés du code</h2>
          <p class="sub">Ton app tourne depuis le code source : récupère les dernières modifications sans ouvrir PowerShell.</p></div>
          <div class="row"><button class="btn secondary" id="shortcut">Raccourci sur le Bureau</button><button class="btn" id="pull">⟳ Récupérer les nouveautés</button></div></div>
        <div id="dev-info" class="sub">Vérification…</div>
        <ul id="dev-changes" class="dev-changes"></ul>
        <label class="check"><input type="checkbox" id="dev-check" ${s.devCheck ? "checked" : ""} /> Vérifier toutes les 30 minutes (un point apparaît sur Personnaliser)</label>
        <label class="check"><input type="checkbox" id="dev-auto" ${s.devAutoPull ? "checked" : ""} /> Récupérer les nouveautés automatiquement</label>
      </section>

      <section class="panel"><h2>Mises à jour</h2>
        <label class="check"><input type="checkbox" id="auto-update" ${s.autoUpdate ? "checked" : ""} /> Installer les nouvelles versions automatiquement</label>
        <p class="sub">Pour l'app installée : vérification au démarrage puis toutes les 6 heures. Version : <b id="app-version">…</b></p>
        <button class="btn secondary small" id="check-update">Vérifier maintenant</button>
      </section>

      <section class="panel"><h2>Démarrage</h2>
        <label class="check"><input type="checkbox" id="autostart" /> Lancer EssentialsApp au démarrage de l'ordinateur</label>
        <p class="sub">La page ouverte au lancement se choisit dans l'onglet « Accueil et Bureaux ».</p>
      </section>

      <section class="panel perf-panel"><h2>Mémoire</h2>
        <p class="perf-mem" id="mem-line" aria-live="polite">Mesure…</p>
        <label class="field"><span>Mettre en veille les pages web inactives après</span>
          <select class="input" id="web-sleep">${[[5, "5 min"], [10, "10 min"], [30, "30 min"], [0, "Jamais"]]
            .map(([v, l]) => `<option value="${v}" ${s.webSleep === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <p class="sub">Une page web cachée (WhatsApp, Claude, Netflix…) est fermée pour libérer la mémoire, puis rouverte à la même adresse quand tu y reviens. Pendant sa veille, sa pastille de messages non lus dans Social ne bouge plus.</p>
        <button class="btn secondary small" id="free-mem">Libérer la mémoire</button>
      </section>

      <section class="panel perf-panel"><h2>Mode jeu</h2>
        <label class="check"><input type="checkbox" id="game-mode" ${s.gameMode ? "checked" : ""} /> Mode jeu automatique</label>
        <p class="sub">Pendant un jeu ou une vidéo en plein écran, l'app se met en pause : pages web et Bureau cachés, plus aucun rafraîchissement, index des fichiers reporté. Tout revient après.</p>
        <p class="perf-status" id="game-status" aria-live="polite"></p>
      </section>

      <section class="panel"><h2>Recherche de fichiers</h2>
        <p class="sub" id="index-info">…</p>
        <button class="btn secondary small" id="reindex">Réindexer maintenant</button>
      </section>



      <section class="panel settings-wide shortcuts-panel"><h2>Raccourcis clavier</h2>
        <p class="sub">Dans l'app : quand EssentialsApp est au premier plan.</p>
        <div id="keys-app"></div>
        <p class="sub mt">Partout dans Windows (même en jeu).</p>
        <div id="keys-global"></div>
        <p class="sub">Chaque setup peut aussi avoir son raccourci, dans l'app Setups.</p>
      </section>

      <section class="panel"><h2>À propos</h2>
        <p>EssentialsApp, open source sous licence MIT.</p>
        <div class="row"><button class="chip" id="gh">Code sur GitHub</button><button class="chip" id="issue">Signaler un problème</button></div>
      </section>
    </div>`;
  const root = page.querySelector<HTMLElement>(".settings")!;
  const $ = <T extends HTMLElement = HTMLElement>(id: string): T =>
    (alive && root.isConnected ? root.querySelector<T>(`#${id}`) : null) ?? (document.createElement("div") as unknown as T);

  // --- Nouveautés du code
  const showDev = (st: DevStatus) => {
    $("dev").hidden = false;
    devMode();
    $("dev-info").innerHTML = st.behind
      ? `<b>${st.behind} nouveauté${st.behind > 1 ? "s" : ""} disponible${st.behind > 1 ? "s" : ""}</b> · ta version : ${esc(st.head)}`
      : `Tu as la dernière version · ${esc(st.head)}`;
    $("dev-changes").innerHTML = st.changes.map((c) => `<li>${esc(c)}</li>`).join("");
    if (st.dirty) $("dev-info").innerHTML += `<br><span class="error">Des fichiers du projet ont été modifiés à la main : la mise à jour pourrait être refusée.</span>`;
    setBehind(st.behind);
  };
  const drawDev = async () => {
    if (lastDev?.available) showDev(lastDev);
    const st = await invoke<DevStatus>("dev_status").catch(() => null);
    if (!st?.available || !alive) return;
    lastDev = st;
    showDev(st);
  };
  // Mode code source : le lancement au démarrage passe par le même lanceur
  // que le raccourci du Bureau (l'app seule ne marche pas sans « tauri dev »).
  let devReady = false;
  const devMode = () => {
    if (devReady) return;
    devReady = true;
    const auto = $<HTMLInputElement>("autostart");
    auto.disabled = false;
    invoke<boolean>("dev_launcher_status").then((on) => (auto.checked = on)).catch(() => {});
    auto.onchange = () =>
      invoke("dev_launcher", { place: "startup", enable: auto.checked })
        .then(() => toast(auto.checked ? "EssentialsApp se lancera au démarrage" : "Lancement au démarrage désactivé"))
        .catch((e) => ((auto.checked = !auto.checked), fail(e)));
  };
  $("shortcut").onclick = () =>
    invoke("dev_launcher", { place: "desktop", enable: true })
      .then(() => toast("Raccourci « EssentialsApp » créé sur le Bureau : double-clic pour lancer l'app."))
      .catch(fail);
  $("pull").onclick = async () => {
    const b = $<HTMLButtonElement>("pull");
    b.disabled = true;
    b.textContent = "Récupération…";
    await pullUpdates(drawDev);
    b.disabled = false;
    b.textContent = "⟳ Récupérer les nouveautés";
  };
  $<HTMLInputElement>("dev-check").onchange = (e) => updateSettings((x) => (x.devCheck = (e.target as HTMLInputElement).checked));
  $<HTMLInputElement>("dev-auto").onchange = (e) => updateSettings((x) => (x.devAutoPull = (e.target as HTMLInputElement).checked));
  drawDev();

  // --- Mises à jour de l'app installée
  $<HTMLInputElement>("auto-update").onchange = (e) => updateSettings((x) => (x.autoUpdate = (e.target as HTMLInputElement).checked));
  $("check-update").onclick = () => checkForUpdates(true);
  getVersion().then((v) => ($("app-version").textContent = v)).catch(() => ($("app-version").textContent = "démo"));

  // --- Démarrage
  const auto = $<HTMLInputElement>("autostart");
  isEnabled().then((on) => (auto.checked = on)).catch(() => (auto.disabled = true));
  auto.onchange = () =>
    (auto.checked ? enable() : disable())
      .then(() => toast(auto.checked ? "EssentialsApp se lancera au démarrage" : "Lancement au démarrage désactivé"))
      .catch((e) => ((auto.checked = !auto.checked), fail(e)));

  // --- Index des fichiers
  const drawIndex = async () => {
    const st = await invoke<FinderStatus>("finder_status").catch(() => null);
    $("index-info").textContent = !st
      ? "Index indisponible."
      : st.building && !st.indexed
        ? `Indexation en cours… ${st.scanned.toLocaleString("fr-FR")} éléments vus.`
        : `${st.indexed.toLocaleString("fr-FR")} fichiers et dossiers indexés${st.took_ms ? ` en ${Math.round(st.took_ms / 1000)} s` : ""}. Mise à jour toutes les 20 min.`;
  };
  $("reindex").onclick = () => invoke("finder_reindex").then(() => (toast("Indexation relancée"), setTimeout(drawIndex, 1500))).catch(fail);
  drawIndex();



  // --- Mémoire : mesure toutes les 5 s tant que la page est affichée.
  const drawMemory = async () => {
    const m = await invoke<AppMemory>("app_memory").catch(() => null);
    if (!alive) return;
    const line = $("mem-line");
    if (!m) {
      line.textContent = "Mesure indisponible.";
      return;
    }
    const asleep = m.sleeping ? ` · ${plural(m.sleeping, "en veille", "en veille")}` : "";
    line.innerHTML = `EssentialsApp utilise <b>${fmtMemory(m.bytes)}</b> · ${plural(m.web_views, "page web ouverte", "pages web ouvertes")}${asleep}`;
  };
  const stopMemory = every(5000, () => (document.visibilityState === "visible" ? drawMemory() : undefined));
  $<HTMLSelectElement>("web-sleep").onchange = (e) => {
    const minutes = Number((e.target as HTMLSelectElement).value) || 0;
    updateSettings((x) => (x.webSleep = minutes));
    pushPerfSettings();
  };
  $("free-mem").onclick = async () => {
    const b = $<HTMLButtonElement>("free-mem");
    b.disabled = true;
    try {
      const n = await invoke<number>("web_sleep_now");
      toast(n ? `${plural(n, "page web mise", "pages web mises")} en veille.` : "Aucune page web cachée à mettre en veille.");
      // La mémoire rendue par les processus WebView2 met une seconde à se voir.
      setTimeout(drawMemory, 1200);
    } catch (e) {
      fail(e);
    }
    b.disabled = false;
  };

  // --- Mode jeu
  listenGameMode();
  const drawGame = (g: GameModeState) => {
    const el = $("game-status");
    el.classList.toggle("on", g.enabled && g.active);
    el.textContent = !g.enabled ? "Désactivé." : g.active ? "En pause : un jeu est en plein écran." : "Prêt : aucun jeu en plein écran.";
  };
  drawGame({ ...gameModeState(), enabled: s.gameMode });
  const offGame = onGameMode(drawGame);
  $<HTMLInputElement>("game-mode").onchange = (e) => {
    const on = (e.target as HTMLInputElement).checked;
    updateSettings((x) => (x.gameMode = on));
    pushPerfSettings();
    drawGame({ active: on && gameModeState().active, enabled: on });
  };

  // --- Raccourcis
  const drawShortcuts = async () => {
    const keyRow = (label: string, accel: string, attrs: string) => `<div class="key-row">
        <span class="grow">${esc(label)}</span><kbd>${esc(pretty(accel))}</kbd>
        <button class="chip" data-change ${attrs}>Changer</button><button class="chip" data-reset ${attrs}>Par défaut</button></div>`;
    $("keys-app").innerHTML = APP_SHORTCUTS.map((k) => keyRow(k.label, appShortcut(k.id), `data-app="${k.id}"`)).join("");
    const [current, defaults] = await Promise.all([globalShortcuts(), globalDefaults()]);
    $("keys-global").innerHTML = GLOBAL_SHORTCUTS.map((k) => keyRow(k.label, current[k.id] ?? "", `data-global="${k.id}"`)).join("");
    if (!alive) return;
    root.querySelectorAll<HTMLElement>(".key-row [data-change]").forEach((b) => {
      b.onclick = async () => {
        const combo = await captureCombo(b.closest(".key-row")!.querySelector("span")!.textContent!);
        if (!combo) return;
        if (b.dataset.app) {
          const clash = APP_SHORTCUTS.find((k) => k.id !== b.dataset.app && appShortcut(k.id) === combo);
          if (clash) return toast(`Déjà utilisé par « ${clash.label} ».`, true);
          setAppShortcut(b.dataset.app, combo);
        } else if (!(await setGlobalShortcut(b.dataset.global!, combo))) return;
        toast("Raccourci enregistré");
        drawShortcuts();
      };
    });
    root.querySelectorAll<HTMLElement>(".key-row [data-reset]").forEach((b) => {
      b.onclick = async () => {
        if (b.dataset.app) setAppShortcut(b.dataset.app, null);
        else if (defaults[b.dataset.global!]) await setGlobalShortcut(b.dataset.global!, defaults[b.dataset.global!]);
        drawShortcuts();
      };
    });
  };
  drawShortcuts();

  // --- À propos
  $("gh").onclick = () => invoke("open_url", { url: "https://github.com/FlayFX/EssentialsApp" }).catch(fail);
  $("issue").onclick = () => invoke("open_url", { url: "https://github.com/FlayFX/EssentialsApp/issues/new/choose" }).catch(fail);
  return () => {
    alive = false;
    stopMemory();
    offGame();
  };
}
