import type { EssentialsModule } from "../../core/types";
import { pageHeader } from "../../core/ui";
import { addForm, bindTasks, getTasks, onTasksChanged, taskList, today } from "../../shared/tasks";

/** Rend `draw` réactif aux changements de tâches et renvoie le nettoyage. */
function live(el: HTMLElement, draw: () => void) {
  const run = () => {
    draw();
    bindTasks(el);
  };
  run();
  return onTasksChanged(run);
}

const byDate = (a: { date?: string }, b: { date?: string }) => (a.date ?? "z").localeCompare(b.date ?? "z");

const module: EssentialsModule = {
  id: "tasks",
  name: "Tâches",
  description: "Une to-do list simple, avec dates et rappels de retard.",
  icon: "✅",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["organisation"],
  category: "productivité",
  default: true,

  full: (el) =>
    live(el, () => {
      const t = getTasks();
      const open = t.filter((x) => !x.done);
      el.innerHTML =
        pageHeader("Tâches", `${open.length} à faire`) +
        `<section class="panel">${addForm()}</section>
        <div class="planner">
          <section class="panel"><h2>Aujourd'hui et en retard</h2>${taskList(open.filter((x) => x.date && x.date <= today()).sort(byDate), true)}</section>
          <section class="panel"><h2>À venir</h2>${taskList(open.filter((x) => x.date && x.date > today()).sort(byDate), true)}</section>
          <section class="panel"><h2>Sans date</h2>${taskList(open.filter((x) => !x.date), false)}</section>
          <section class="panel"><h2>Terminées</h2>${taskList(t.filter((x) => x.done).slice(-20), true)}</section>
        </div>`;
    }),

  widgets: {
    small: (el) =>
      live(el, () => {
        const n = getTasks().filter((t) => !t.done && (!t.date || t.date <= today())).length;
        el.innerHTML = `<div class="big-number">${n}</div><div class="sub">tâche${n > 1 ? "s" : ""} à faire</div>`;
      }),
    medium: (el) =>
      live(el, () => {
        const list = getTasks().filter((t) => !t.done && (!t.date || t.date <= today()));
        el.innerHTML = taskList(list, true) + addForm(today());
      }),
    large: (el) =>
      live(el, () => {
        const list = getTasks().filter((t) => !t.done).sort(byDate);
        el.innerHTML = taskList(list.slice(0, 15), true) + addForm();
      }),
  },
};

export default module;
