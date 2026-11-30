/** Données partagées par les modules de l'app « Projets Claude ». */

import { load, save } from "../core/storage";
import { esc, modal } from "../core/ui";

export type ProjectStatus = "idee" | "en-cours" | "pause" | "termine";

export interface Link { label: string; url: string }

export interface Project {
  id: string;
  name: string;
  /** Dossier du projet sur le PC. */
  path: string;
  /** Commande de lancement (ex : « npm run dev », « python main.py », un .exe…). */
  command: string;
  /** Adresse à ouvrir après le lancement ou version en ligne (facultatif). */
  url?: string;
  /** Liens vers les conversations / projets claude.ai. */
  claudeLinks: Link[];
  github?: string;
  status: ProjectStatus;
  /** Avancement 0-100, réglé à la main. */
  progress: number;
  /** Résumé de l'avancée, écrit librement. */
  notes: string;
  /** Sessions chronométrées [début, fin] en ms. */
  time: [number, number][];
  /** Chrono en cours (ms) ou null. */
  running: number | null;
  color: string;
  createdAt: number;
}

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  idee: "💡 Idée",
  "en-cours": "🚧 En cours",
  pause: "⏸ En pause",
  termine: "✅ Terminé",
};

const COLORS = ["#4f8cff", "#8b5cf6", "#ec4899", "#f59e0b", "#10b981", "#06b6d4", "#ef4444"];
const KEY = "data.claude.projects";

export const getProjects = () => load<Project[]>(KEY, []);
export function setProjects(p: Project[]) {
  save(KEY, p);
  window.dispatchEvent(new Event("projects-changed"));
}
export const updateProject = (id: string, patch: Partial<Project>) =>
  setProjects(getProjects().map((p) => (p.id === id ? { ...p, ...patch } : p)));

export function onProjectsChanged(fn: () => void): () => void {
  window.addEventListener("projects-changed", fn);
  return () => window.removeEventListener("projects-changed", fn);
}

/** Temps chronométré total (ms), chrono en cours compris. */
export function trackedMs(p: Project): number {
  const done = p.time.reduce((a, [s, e]) => a + (e - s), 0);
  return done + (p.running ? Date.now() - p.running : 0);
}

export function fmtDuration(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${String(m % 60).padStart(2, "0")}`;
}

export function toggleTimer(p: Project) {
  if (p.running) updateProject(p.id, { running: null, time: [...p.time, [p.running, Date.now()]] });
  else updateProject(p.id, { running: Date.now() });
}

/** Projet sélectionné dans les modules Suivi / Conversations (partagé). */
export const selectedProject = () => load<string | null>("data.claude.selected", null);
export const selectProject = (id: string) => save("data.claude.selected", id);

export function projectPicker(current: string | null): string {
  const list = getProjects();
  if (!list.length) return "";
  return `<select class="input" id="project-pick">${list
    .map((p) => `<option value="${p.id}" ${p.id === current ? "selected" : ""}>${esc(p.name)}</option>`)
    .join("")}</select>`;
}

// ---------- Formulaire de création / modification ----------

export function editProject(existing: Project | null, pickFolder: () => Promise<string | null>) {
  const p: Project = existing ?? {
    id: Math.random().toString(36).slice(2, 10),
    name: "",
    path: "",
    command: "",
    claudeLinks: [],
    status: "en-cours",
    progress: 0,
    notes: "",
    time: [],
    running: null,
    color: COLORS[getProjects().length % COLORS.length],
    createdAt: Date.now(),
  };
  const { el, close } = modal(
    existing ? `Modifier « ${p.name} »` : "Nouveau projet",
    `<form id="pf">
      <label class="field"><span>Nom</span><input class="input" name="name" value="${esc(p.name)}" required maxlength="60" /></label>
      <label class="field"><span>Dossier du projet</span>
        <div class="row"><input class="input grow" name="path" value="${esc(p.path)}" placeholder="C:\\Users\\moi\\projets\\mon-app" />
        <button type="button" class="btn secondary" id="pick">Parcourir</button></div></label>
      <label class="field"><span>Commande de lancement (exécutée dans le dossier)</span>
        <input class="input" name="command" value="${esc(p.command)}" placeholder="npm run dev   ·   python main.py   ·   start mon-app.exe" /></label>
      <label class="field"><span>Adresse à ouvrir (facultatif)</span>
        <input class="input" name="url" value="${esc(p.url ?? "")}" placeholder="http://localhost:5173" /></label>
      <label class="field"><span>Dépôt GitHub (facultatif)</span>
        <input class="input" name="github" value="${esc(p.github ?? "")}" placeholder="https://github.com/moi/mon-app" /></label>
      <label class="field"><span>Liens claude.ai (un par ligne : nom | adresse)</span>
        <textarea class="input" name="links" rows="3" placeholder="Conversation principale | https://claude.ai/chat/...">${esc(
          p.claudeLinks.map((l) => `${l.label} | ${l.url}`).join("\n"),
        )}</textarea></label>
      <div class="row"><span class="grow"></span>
        ${existing ? `<button type="button" class="btn danger" id="del">Supprimer</button>` : ""}
        <button class="btn">${existing ? "Enregistrer" : "Créer le projet"}</button></div>
    </form>`,
  );
  const form = el.querySelector<HTMLFormElement>("#pf")!;
  const field = (n: string) => form.elements.namedItem(n) as HTMLInputElement;
  el.querySelector<HTMLElement>("#pick")!.onclick = async () => {
    const dir = await pickFolder();
    if (dir) {
      field("path").value = dir;
      if (!field("name").value) field("name").value = dir.split(/[\\/]/).filter(Boolean).pop() ?? "";
    }
  };
  el.querySelector<HTMLElement>("#del")?.addEventListener("click", () => {
    setProjects(getProjects().filter((x) => x.id !== p.id));
    close();
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    const okUrl = (u: string) => /^https?:\/\//.test(u);
    const updated: Project = {
      ...p,
      name: field("name").value.trim(),
      path: field("path").value.trim(),
      command: field("command").value.trim(),
      url: field("url").value.trim() || undefined,
      github: field("github").value.trim() || undefined,
      claudeLinks: (form.elements.namedItem("links") as HTMLTextAreaElement).value
        .split("\n")
        .map((l) => l.split("|").map((x) => x.trim()))
        .map(([a, b]) => (b ? { label: a, url: b } : { label: "Conversation", url: a }))
        .filter((l) => l.url && okUrl(l.url)),
    };
    const list = getProjects();
    setProjects(existing ? list.map((x) => (x.id === p.id ? updated : x)) : [...list, updated]);
    close();
  };
}
