import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";
import { getProjects, onProjectsChanged, type Project, projectPicker, selectedProject, selectProject } from "../../shared/claude";

interface Session { id: string; file: string; title: string; messages: number; updated: number }
interface Message { role: "user" | "assistant"; text: string; timestamp: string }
interface Status { claude_code_found: boolean; projects: number }

const when = (s: number) =>
  new Date(s * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Mise en forme très simple : blocs de code ``` et retours à la ligne. */
function format(text: string): string {
  return esc(text)
    .replace(/```(\w*)\n([\s\S]*?)```/g, (_m, _l, code) => `<pre><code>${code}</code></pre>`)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\n/g, "<br>");
}

const current = (): Project | undefined => {
  const list = getProjects();
  return list.find((p) => p.id === selectedProject()) ?? list[0];
};

async function full(el: HTMLElement, ctx: ModuleContext) {
  const status = await ctx.invoke<Status>("claude_status");

  const draw = async () => {
    const p = current();
    el.innerHTML =
      pageHeader("Conversations", "Tes échanges avec Claude pour ce projet", projectPicker(p?.id ?? null)) +
      `<div class="link-status ${status.claude_code_found ? "ok" : ""}">
        ${status.claude_code_found
          ? `✅ <b>Claude Code est lié</b> : ${status.projects} projets trouvés sur ce PC. Les conversations sont lues localement, rien n'est envoyé.`
          : `⚪ Claude Code n'a pas été trouvé sur ce PC. Ses conversations apparaîtront ici dès qu'il sera installé et utilisé.`}
      </div>
      ${!p ? `<p class="muted">Crée d'abord un projet dans le module « Projets ».</p>` : `
      <div class="conv-layout">
        <section class="panel conv-side">
          <h2>Liens claude.ai</h2>
          ${p.claudeLinks.length
            ? p.claudeLinks.map((l, i) => `<button class="folder" data-link="${i}">✳️ ${esc(l.label)}</button>`).join("")
            : `<p class="sub">Ajoute les liens de tes conversations claude.ai dans la fiche du projet (module Projets → ✎).</p>`}
          <button class="chip mt" id="claude-ai">Ouvrir claude.ai</button>
          <h2 class="mt">Sessions Claude Code</h2>
          <div id="sessions"><div class="loading">Recherche…</div></div>
        </section>
        <section class="panel conv-main" id="conv"><p class="muted">Choisis une session pour lire la conversation.</p></section>
      </div>`}`;

    el.querySelector<HTMLSelectElement>("#project-pick")?.addEventListener("change", (e) => {
      selectProject((e.target as HTMLSelectElement).value);
      draw();
    });
    el.querySelector<HTMLElement>("#claude-ai")?.addEventListener("click", () => ctx.invoke("open_url", { url: "https://claude.ai" }));
    if (!p) return;
    el.querySelectorAll<HTMLElement>("[data-link]").forEach((b) => {
      b.onclick = () => ctx.invoke("open_url", { url: p.claudeLinks[Number(b.dataset.link)].url }).catch((e) => ctx.toast(String(e), true));
    });

    const box = el.querySelector<HTMLElement>("#sessions")!;
    if (!p.path) {
      box.innerHTML = `<p class="sub">Ajoute le dossier du projet pour retrouver ses sessions.</p>`;
      return;
    }
    const sessions = await ctx.invoke<Session[]>("claude_sessions", { path: p.path });
    box.innerHTML = sessions.length
      ? sessions.map((s) => `<button class="session" data-file="${esc(s.file)}">
          <span class="ellipsis">${esc(s.title || "Session sans titre")}</span>
          <span class="sub">${when(s.updated)} · ${s.messages} messages</span></button>`).join("")
      : `<p class="sub">Aucune session Claude Code pour ce dossier.</p>`;
    box.querySelectorAll<HTMLElement>("[data-file]").forEach((b) => {
      b.onclick = async () => {
        box.querySelectorAll(".session").forEach((x) => x.classList.toggle("active", x === b));
        const conv = el.querySelector<HTMLElement>("#conv")!;
        conv.innerHTML = `<div class="loading">Chargement…</div>`;
        try {
          const msgs = await ctx.invoke<Message[]>("claude_session_messages", { file: b.dataset.file });
          conv.innerHTML = `<div class="chat-log">${msgs
            .map((m) => `<div class="bubble ${m.role}">${format(m.text)}</div>`)
            .join("")}</div>`;
        } catch (e) {
          conv.innerHTML = `<p class="error">${esc(String(e))}</p>`;
        }
      };
    });
  };

  await draw();
  return onProjectsChanged(draw);
}

const module: EssentialsModule = {
  id: "claude-conversations",
  name: "Conversations",
  description: "Retrouve et relis les conversations Claude Code de chaque projet, et ouvre tes conversations claude.ai.",
  icon: "💬",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["claude"],
  category: "développement",
  permissions: ["claude.local", "apps.launch"],
  full,
  widgets: {
    medium: async (el, ctx) => {
      const projects = getProjects().filter((p) => p.path);
      const all = (await Promise.all(projects.map(async (p) =>
        (await ctx.invoke<Session[]>("claude_sessions", { path: p.path })).map((s) => ({ ...s, project: p }))))).flat()
        .sort((a, b) => b.updated - a.updated)
        .slice(0, 6);
      el.innerHTML = all.length
        ? all.map((s) => `<button class="session" data-p="${s.project.id}"><span class="ellipsis">${esc(s.title || "Session")}</span>
            <span class="sub">${esc(s.project.name)} · ${when(s.updated)}</span></button>`).join("")
        : `<p class="muted">Aucune conversation Claude Code trouvée pour tes projets.</p>`;
      el.querySelectorAll<HTMLElement>("[data-p]").forEach((b) => {
        b.onclick = () => {
          selectProject(b.dataset.p!);
          ctx.openModule("claude-conversations");
        };
      });
    },
  },
};

export default module;
