import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every, pageHeader } from "../../core/ui";
import {
  fmtDuration, getProjects, onProjectsChanged, type Project, type ProjectStatus, projectPicker, selectedProject,
  selectProject, STATUS_LABELS, toggleTimer, trackedMs, updateProject,
} from "../../shared/claude";

interface Commit { hash: string; message: string; author: string; date: number }
interface GitSummary {
  is_repo: boolean; branch: string; total_commits: number; first_commit: number; last_commit: number;
  estimated_minutes: number; sessions: number; commits_7d: number; uncommitted_files: number; recent: Commit[];
}

const day = (s: number) => new Date(s * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

function current(): Project | undefined {
  const list = getProjects();
  return list.find((p) => p.id === selectedProject()) ?? list[0];
}

async function full(el: HTMLElement, ctx: ModuleContext) {
  let gitCache: { path: string; data: GitSummary } | null = null;

  const draw = async () => {
    const p = current();
    if (!p) {
      el.innerHTML = pageHeader("Temps & avancement", "Temps passé et avancée de tes projets") +
        `<p class="muted">Crée d'abord un projet dans le module « Projets ».</p>`;
      return;
    }
    el.innerHTML =
      pageHeader("Temps & avancement", "Temps passé et avancée de tes projets", projectPicker(p.id)) +
      `<div class="grid">
        <div class="card"><div class="label">Temps chronométré</div><div class="value" id="tracked">${fmtDuration(trackedMs(p))}</div>
          <button class="btn small ${p.running ? "danger" : ""}" id="timer">${p.running ? "⏹ Arrêter le chrono" : "⏱ Démarrer le chrono"}</button></div>
        <div class="card"><div class="label">Temps estimé (Git)</div><div class="value" id="g-time">–</div><div class="sub" id="g-sessions"></div></div>
        <div class="card"><div class="label">Commits</div><div class="value" id="g-commits">–</div><div class="sub" id="g-7d"></div></div>
        <div class="card"><div class="label">Dernière activité</div><div class="value small-value" id="g-last">–</div><div class="sub" id="g-dirty"></div></div>
      </div>
      <div class="planner">
        <section class="panel">
          <h2>Avancée</h2>
          <label class="field"><span>Statut</span><select class="input" id="status">${(Object.keys(STATUS_LABELS) as ProjectStatus[])
            .map((s) => `<option value="${s}" ${s === p.status ? "selected" : ""}>${STATUS_LABELS[s]}</option>`).join("")}</select></label>
          <label class="field"><span>Progression : <b id="pv">${p.progress}</b> %</span>
            <input type="range" id="progress" min="0" max="100" step="5" value="${p.progress}" /></label>
          <label class="field"><span>Résumé de l'avancée (ce qui est fait, ce qui reste, prochaines étapes)</span>
            <textarea class="input" id="notes" rows="9" placeholder="- Fait : …&#10;- En cours : …&#10;- À faire : …">${esc(p.notes)}</textarea></label>
          <p class="sub">Enregistré automatiquement.</p>
        </section>
        <section class="panel"><h2>Derniers commits</h2><div id="commits"><div class="loading">Lecture de l'historique Git…</div></div></section>
      </div>`;

    el.querySelector<HTMLSelectElement>("#project-pick")!.onchange = (e) => {
      selectProject((e.target as HTMLSelectElement).value);
      draw();
    };
    el.querySelector<HTMLElement>("#timer")!.onclick = () => toggleTimer(p);
    el.querySelector<HTMLSelectElement>("#status")!.onchange = (e) =>
      updateProject(p.id, { status: (e.target as HTMLSelectElement).value as ProjectStatus });
    const range = el.querySelector<HTMLInputElement>("#progress")!;
    range.oninput = () => (el.querySelector("#pv")!.textContent = range.value);
    range.onchange = () => updateProject(p.id, { progress: Number(range.value) });
    let t: ReturnType<typeof setTimeout>;
    el.querySelector<HTMLTextAreaElement>("#notes")!.oninput = (e) => {
      clearTimeout(t);
      const v = (e.target as HTMLTextAreaElement).value;
      t = setTimeout(() => updateProject(p.id, { notes: v }), 600);
    };

    // Historique Git
    const box = el.querySelector<HTMLElement>("#commits")!;
    if (!p.path) {
      box.innerHTML = `<p class="muted">Ajoute le dossier du projet pour voir son historique.</p>`;
      return;
    }
    const g = gitCache?.path === p.path ? gitCache.data : await ctx.invoke<GitSummary>("project_git_summary", { path: p.path });
    gitCache = { path: p.path, data: g };
    if (!el.isConnected || current()?.id !== p.id) return;
    if (!g.is_repo) {
      box.innerHTML = `<p class="muted">Ce dossier n'est pas un dépôt Git (ou Git n'est pas installé). Le temps estimé et les commits ne sont pas disponibles.</p>`;
      return;
    }
    const set = (id: string, v: string) => (el.querySelector(`#${id}`)!.textContent = v);
    set("g-time", fmtDuration(g.estimated_minutes * 60000));
    set("g-sessions", `${g.sessions} sessions de travail`);
    set("g-commits", String(g.total_commits));
    set("g-7d", `${g.commits_7d} ces 7 derniers jours · branche ${g.branch || "?"}`);
    set("g-last", g.last_commit ? day(g.last_commit) : "–");
    set("g-dirty", g.uncommitted_files ? `${g.uncommitted_files} fichiers modifiés non commités` : `Commencé le ${day(g.first_commit)}`);
    box.innerHTML = `<ul class="commits">${g.recent
      .map((c) => `<li><code>${esc(c.hash)}</code><span class="grow">${esc(c.message)}</span><span class="sub">${day(c.date)}</span></li>`)
      .join("")}</ul>`;
  };

  await draw();
  const stopTick = every(30_000, () => {
    const p = current();
    const tr = el.querySelector("#tracked");
    if (p && tr) tr.textContent = fmtDuration(trackedMs(p));
  });
  // Seul un changement de chrono / statut redessine tout (pas la frappe des notes).
  let last = JSON.stringify(current()?.running) + current()?.status;
  const stop = onProjectsChanged(() => {
    const now = JSON.stringify(current()?.running) + current()?.status;
    if (now !== last) {
      last = now;
      draw();
    }
  });
  return () => {
    stopTick();
    stop();
  };
}

function summaryRows(list: Project[]): string {
  if (!list.length) return `<p class="muted">Aucun projet.</p>`;
  return `<div class="mini-list">${list
    .map((p) => `<div class="track-row" style="--proj:${p.color}">
      <span class="grow ellipsis">${p.running ? "⏱ " : ""}${esc(p.name)}</span><span class="sub">${fmtDuration(trackedMs(p))}</span>
      <div class="meter"><div style="width:${p.progress}%;background:var(--proj)"></div></div></div>`)
    .join("")}</div>`;
}

const module: EssentialsModule = {
  id: "claude-tracking",
  name: "Temps & avancement",
  description: "Temps passé (chrono + estimation depuis Git), progression, statut et résumé de l'avancée de chaque projet.",
  icon: "📈",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["claude"],
  category: "développement",
  permissions: ["dev.git"],
  full,
  widgets: {
    small: (el) => {
      const draw = () => {
        const p = getProjects().find((x) => x.running) ?? current();
        el.innerHTML = p
          ? `<div class="sub">${p.running ? "⏱ En cours" : "Dernier projet"}</div><div class="big-number">${fmtDuration(trackedMs(p))}</div>
             <div class="row"><span class="ellipsis">${esc(p.name)}</span><button class="btn small ${p.running ? "danger" : ""}" id="t">${p.running ? "⏹" : "▶"}</button></div>`
          : `<p class="muted">Aucun projet.</p>`;
        el.querySelector<HTMLElement>("#t")?.addEventListener("click", () => toggleTimer(p!));
      };
      draw();
      const a = onProjectsChanged(draw);
      const b = every(30_000, draw);
      return () => (a(), b());
    },
    medium: (el) => {
      const draw = () => (el.innerHTML = summaryRows(getProjects().slice(0, 6)));
      draw();
      return onProjectsChanged(draw);
    },
  },
};

export default module;
