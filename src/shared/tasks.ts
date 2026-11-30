/** Données et rendus partagés par les modules « Tâches » et « Calendrier ». */

import { load, save } from "../core/storage";
import { esc } from "../core/ui";

export interface Task { id: string; text: string; done: boolean; date?: string /* AAAA-MM-JJ */ }

const KEY = "data.tasks";

export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today = () => iso(new Date());
const uid = () => Math.random().toString(36).slice(2, 10);

export const getTasks = () => load<Task[]>(KEY, load<Task[]>("module.planner.tasks", []));
export const setTasks = (t: Task[]) => {
  save(KEY, t);
  window.dispatchEvent(new Event("tasks-changed"));
};
export const addTask = (text: string, date?: string) =>
  setTasks([...getTasks(), { id: uid(), text, done: false, date }]);

/** Appelle `fn` à chaque modification des tâches (depuis n'importe quel module). */
export function onTasksChanged(fn: () => void): () => void {
  window.addEventListener("tasks-changed", fn);
  return () => window.removeEventListener("tasks-changed", fn);
}

export const fmtDay = (d: string) =>
  new Date(d + "T00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

export function taskList(tasks: Task[], showDate: boolean): string {
  if (!tasks.length) return `<p class="muted">Rien de prévu.</p>`;
  return `<ul class="tasks">${tasks
    .map(
      (t) => `<li class="${t.done ? "done" : ""} ${t.date && t.date < today() && !t.done ? "late" : ""}">
        <input type="checkbox" data-toggle="${t.id}" ${t.done ? "checked" : ""} />
        <span class="grow">${esc(t.text)}</span>
        ${showDate && t.date ? `<span class="sub">${fmtDay(t.date)}</span>` : ""}
        <button class="icon-btn" data-del="${t.id}" title="Supprimer">×</button>
      </li>`,
    )
    .join("")}</ul>`;
}

export function addForm(date?: string): string {
  return `<form class="add-task"><input class="input" name="text" placeholder="Nouvelle tâche…" maxlength="200" />
    <input class="input" type="date" name="date" value="${date ?? ""}" /><button class="btn small">Ajouter</button></form>`;
}

/** Branche cases à cocher, suppression et formulaire d'ajout. */
export function bindTasks(el: HTMLElement) {
  el.querySelectorAll<HTMLInputElement>("[data-toggle]").forEach((c) => {
    c.onchange = () => setTasks(getTasks().map((t) => (t.id === c.dataset.toggle ? { ...t, done: c.checked } : t)));
  });
  el.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => {
    b.onclick = () => setTasks(getTasks().filter((t) => t.id !== b.dataset.del));
  });
  el.querySelector<HTMLFormElement>(".add-task")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.currentTarget as HTMLFormElement;
    const text = (f.elements.namedItem("text") as HTMLInputElement).value.trim();
    const date = (f.elements.namedItem("date") as HTMLInputElement).value || undefined;
    if (text) addTask(text, date);
  });
}

export function calendar(month: Date, tasks: Task[], selected: string): string {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // lundi = 0
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: string[] = ["L", "M", "M", "J", "V", "S", "D"].map((d) => `<div class="cal-h">${d}</div>`);
  for (let i = 0; i < offset; i++) cells.push(`<div></div>`);
  for (let d = 1; d <= days; d++) {
    const key = iso(new Date(month.getFullYear(), month.getMonth(), d));
    const n = tasks.filter((t) => t.date === key && !t.done).length;
    cells.push(`<button class="cal-d ${key === today() ? "today" : ""} ${key === selected ? "sel" : ""}" data-day="${key}">
      ${d}${n ? `<i>${n}</i>` : ""}</button>`);
  }
  return `<div class="cal-grid">${cells.join("")}</div>`;
}
