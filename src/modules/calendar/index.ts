import type { EssentialsModule, ModuleContext } from "../../core/types";
import { pageHeader } from "../../core/ui";
import { addForm, bindTasks, calendar, getTasks, onTasksChanged, taskList, today } from "../../shared/tasks";

function view(el: HTMLElement, ctx: ModuleContext, full: boolean) {
  let month = new Date();
  let selected = today();
  const draw = () => {
    const tasks = getTasks();
    const label = month.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
    const dayLabel = new Date(selected + "T00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    const nav = `<div class="row cal-nav"><button class="chip" data-m="-1">‹</button><h2>${label}</h2><button class="chip" data-m="1">›</button></div>`;
    const day = `<h2>${dayLabel}</h2>${taskList(tasks.filter((t) => t.date === selected), false)}${addForm(selected)}`;
    el.innerHTML = full
      ? pageHeader("Calendrier", "Clique sur un jour pour voir et ajouter ses tâches") +
        `<div class="planner"><section class="panel">${nav}${calendar(month, tasks, selected)}</section><section class="panel">${day}</section></div>`
      : ctx.view === "large"
        ? `<div class="planner-widget"><div>${nav}${calendar(month, tasks, selected)}</div><div>${day}</div></div>`
        : `${nav}${calendar(month, tasks, selected)}`;
    el.querySelectorAll<HTMLElement>("[data-m]").forEach((b) => {
      b.onclick = () => {
        month = new Date(month.getFullYear(), month.getMonth() + Number(b.dataset.m), 1);
        draw();
      };
    });
    el.querySelectorAll<HTMLElement>("[data-day]").forEach((b) => {
      b.onclick = () => {
        selected = b.dataset.day!;
        if (!full && ctx.view !== "large") ctx.openModule("calendar");
        else draw();
      };
    });
    bindTasks(el);
  };
  draw();
  return onTasksChanged(draw);
}

const module: EssentialsModule = {
  id: "calendar",
  name: "Calendrier",
  description: "Vue du mois avec tes tâches datées.",
  icon: "🗓️",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["organisation"],
  category: "productivité",
  full: (el, ctx) => view(el, ctx, true),
  widgets: {
    medium: (el, ctx) => view(el, ctx, false),
    large: (el, ctx) => view(el, ctx, false),
  },
};

export default module;
