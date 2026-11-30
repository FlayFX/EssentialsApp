import { open } from "@tauri-apps/plugin-dialog";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";
import {
  editProject, fmtDuration, getProjects, onProjectsChanged, type Project, STATUS_LABELS, trackedMs, updateProject,
} from "../../shared/claude";

const pickFolder = async () => {
  const p = await open({ directory: true, title: "Dossier du projet" });
  return typeof p === "string" ? p : null;
};

async function launch(ctx: ModuleContext, p: Project) {
  try {
    if (p.command) await ctx.invoke("project_run", { path: p.path, command: p.command, title: p.name });
    if (p.url) setTimeout(() => ctx.invoke("open_url", { url: p.url }).catch(() => {}), p.command ? 2500 : 0);
    if (!p.command && !p.url) return ctx.toast("Ajoute une commande de lancement ou une adresse au projet.", true);
    updateProject(p.id, { status: p.status === "idee" ? "en-cours" : p.status });
    ctx.toast(`« ${p.name} » lancé`);
  } catch (e) {
    ctx.toast(String(e), true);
  }
}

function card(p: Project, compact: boolean): string {
  return `<article class="proj-card" data-p="${p.id}" style="--proj:${p.color}">
    <div class="proj-top"><span class="proj-dot"></span><strong class="grow ellipsis">${esc(p.name)}</strong>
      <span class="sub">${STATUS_LABELS[p.status]}</span></div>
    ${compact ? "" : `<div class="meter"><div style="width:${p.progress}%;background:var(--proj)"></div></div>
      <div class="sub">${p.progress} % · ${fmtDuration(trackedMs(p))} chronométrées${p.running ? " · ⏱ en cours" : ""}</div>
      <div class="sub ellipsis" title="${esc(p.path)}">📁 ${esc(p.path || "Aucun dossier")}</div>
      <div class="sub" data-git="${p.id}"></div>`}
    <div class="proj-actions">
      <button class="btn small" data-act="run">▶ Lancer</button>
      ${compact ? "" : `<button class="chip" data-act="folder" title="Ouvrir le dossier">📁</button>
      <button class="chip" data-act="code" title="Ouvrir dans VS Code">&lt;/&gt;</button>
      ${p.url ? `<button class="chip" data-act="url" title="${esc(p.url)}">🌐</button>` : ""}
      ${p.github ? `<button class="chip" data-act="github" title="GitHub">GitHub</button>` : ""}
      ${p.claudeLinks.length ? `<button class="chip" data-act="claude" title="${esc(p.claudeLinks[0].label)}">✳️ Claude</button>` : ""}
      <button class="chip" data-act="edit" title="Modifier">✎</button>`}
    </div>
  </article>`;
}

function bind(el: HTMLElement, ctx: ModuleContext) {
  el.querySelectorAll<HTMLElement>(".proj-card").forEach((c) => {
    const p = getProjects().find((x) => x.id === c.dataset.p)!;
    c.querySelectorAll<HTMLElement>("[data-act]").forEach((b) => {
      b.onclick = () => {
        const fail = (e: unknown) => ctx.toast(String(e), true);
        switch (b.dataset.act) {
          case "run": return launch(ctx, p);
          case "folder": return ctx.invoke("launch_path", { path: p.path }).catch(fail);
          case "code": return ctx.invoke("project_open_editor", { path: p.path }).catch(fail);
          case "url": return ctx.invoke("open_url", { url: p.url }).catch(fail);
          case "github": return ctx.invoke("open_url", { url: p.github }).catch(fail);
          case "claude": return ctx.invoke("open_url", { url: p.claudeLinks[0].url }).catch(fail);
          case "edit": return editProject(p, pickFolder);
        }
      };
    });
  });
  // Dernier commit, chargé en arrière-plan.
  el.querySelectorAll<HTMLElement>("[data-git]").forEach(async (g) => {
    const p = getProjects().find((x) => x.id === g.dataset.git);
    if (!p?.path) return;
    const s = await ctx.invoke<{ is_repo: boolean; last_commit: number; total_commits: number }>("project_git_summary", { path: p.path }).catch(() => null);
    if (s?.is_repo && s.last_commit) {
      g.textContent = `🔀 ${s.total_commits} commits · dernier le ${new Date(s.last_commit * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`;
    }
  });
}

const empty = `<div class="empty-widget"><p class="muted">Aucun projet pour l'instant.</p><button class="btn small" data-new>＋ Ajouter un projet</button></div>`;

function live(el: HTMLElement, ctx: ModuleContext, render: () => void) {
  const run = () => {
    render();
    bind(el, ctx);
    el.querySelectorAll<HTMLElement>("[data-new]").forEach((b) => (b.onclick = () => editProject(null, pickFolder)));
  };
  run();
  return onProjectsChanged(run);
}

const sorted = () =>
  getProjects().sort((a, b) => Number(b.status === "en-cours") - Number(a.status === "en-cours") || b.createdAt - a.createdAt);

const module: EssentialsModule = {
  id: "claude-projects",
  name: "Projets Claude",
  description: "Tes apps et projets créés avec Claude : lance-les en un clic, ouvre le dossier, le code ou la conversation.",
  icon: "🚀",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["claude"],
  category: "développement",
  permissions: ["apps.run", "apps.launch", "dev.git"],

  full: (el, ctx) =>
    live(el, ctx, () => {
      const list = sorted();
      el.innerHTML =
        pageHeader("Projets Claude", `${list.length} projet${list.length > 1 ? "s" : ""}`, `<button class="btn" data-new>＋ Nouveau projet</button>`) +
        (list.length ? `<div class="proj-grid">${list.map((p) => card(p, false)).join("")}</div>` : empty);
    }),

  widgets: {
    small: (el, ctx) =>
      live(el, ctx, () => {
        const p = sorted()[0];
        el.innerHTML = p ? card(p, true) : empty;
      }),
    medium: (el, ctx) =>
      live(el, ctx, () => {
        const list = sorted().slice(0, 4);
        el.innerHTML = list.length ? `<div class="proj-list">${list.map((p) => card(p, true)).join("")}</div>` : empty;
      }),
    large: (el, ctx) =>
      live(el, ctx, () => {
        const list = sorted();
        el.innerHTML = list.length ? `<div class="proj-grid">${list.map((p) => card(p, false)).join("")}</div>` : empty;
      }),
  },
};

export default module;
