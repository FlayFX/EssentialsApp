import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";

interface Task { id: string; text: string; done: boolean; date?: string /* AAAA-MM-JJ */ }

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = () => iso(new Date());
const uid = () => Math.random().toString(36).slice(2, 10);

const getTasks = (ctx: ModuleContext) => ctx.storage.get<Task[]>("tasks", []);
const setTasks = (ctx: ModuleContext, t: Task[]) => ctx.storage.set("tasks", t);

function taskList(tasks: Task[], showDate: boolean): string {
  if (!tasks.length) return `<p class="muted">Rien de prévu.</p>`;
  return `<ul class="tasks">${tasks
    .map(
      (t) => `<li class="${t.done ? "done" : ""}">
        <input type="checkbox" data-toggle="${t.id}" ${t.done ? "checked" : ""} />
        <span class="grow">${esc(t.text)}</span>
        ${showDate && t.date ? `<span class="sub">${new Date(t.date + "T00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</span>` : ""}
        <button class="icon-btn" data-del="${t.id}" title="Supprimer">×</button>
      </li>`,
    )
    .join("")}</ul>`;
}

function bindTasks(el: HTMLElement, ctx: ModuleContext, redraw: () => void) {
  el.querySelectorAll<HTMLInputElement>("[data-toggle]").forEach((c) => {
    c.onchange = () => {
      setTasks(ctx, getTasks(ctx).map((t) => (t.id === c.dataset.toggle ? { ...t, done: c.checked } : t)));
      redraw();
    };
  });
  el.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => {
    b.onclick = () => {
      setTasks(ctx, getTasks(ctx).filter((t) => t.id !== b.dataset.del));
      redraw();
    };
  });
}

function addForm(date?: string): string {
  return `<form class="add-task"><input class="input" name="text" placeholder="Nouvelle tâche…" maxlength="200" />
    <input class="input" type="date" name="date" value="${date ?? ""}" /><button class="btn small">Ajouter</button></form>`;
}

function bindForm(el: HTMLElement, ctx: ModuleContext, redraw: () => void) {
  el.querySelector<HTMLFormElement>(".add-task")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.currentTarget as HTMLFormElement;
    const text = (f.elements.namedItem("text") as HTMLInputElement).value.trim();
    const date = (f.elements.namedItem("date") as HTMLInputElement).value || undefined;
    if (!text) return;
    setTasks(ctx, [...getTasks(ctx), { id: uid(), text, done: false, date }]);
    redraw();
  });
}

function calendar(month: Date, tasks: Task[], selected: string): string {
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

const module: EssentialsModule = {
  id: "planner",
  name: "Tâches & calendrier",
  description: "Une to-do list simple et un calendrier pour organiser tes journées.",
  icon: "✅",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "productivité",
  default: true,

  page: (el, ctx) => {
    let month = new Date();
    let selected = today();
    const draw = () => {
      const tasks = getTasks(ctx);
      const label = month.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
      const dayLabel = new Date(selected + "T00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
      el.innerHTML =
        pageHeader("Tâches & calendrier", "Organise tes journées") +
        `<div class="planner">
          <section class="panel">
            <div class="row cal-nav"><button class="chip" id="prev">‹</button><h2>${label}</h2><button class="chip" id="next">›</button></div>
            ${calendar(month, tasks, selected)}
          </section>
          <section class="panel">
            <h2>${dayLabel}</h2>
            ${taskList(tasks.filter((t) => t.date === selected), false)}
            <h2 class="mt">Sans date</h2>
            ${taskList(tasks.filter((t) => !t.date), false)}
            <div class="mt">${addForm(selected)}</div>
          </section>
        </div>`;
      el.querySelector<HTMLElement>("#prev")!.onclick = () => ((month = new Date(month.getFullYear(), month.getMonth() - 1, 1)), draw());
      el.querySelector<HTMLElement>("#next")!.onclick = () => ((month = new Date(month.getFullYear(), month.getMonth() + 1, 1)), draw());
      el.querySelectorAll<HTMLElement>("[data-day]").forEach((b) => (b.onclick = () => ((selected = b.dataset.day!), draw())));
      bindTasks(el, ctx, draw);
      bindForm(el, ctx, draw);
    };
    draw();
  },

  widgets: {
    small: (el, ctx) => {
      const n = getTasks(ctx).filter((t) => !t.done && (t.date === today() || !t.date)).length;
      el.innerHTML = `<div class="big-number">${n}</div><div class="sub">tâche${n > 1 ? "s" : ""} à faire aujourd'hui</div>`;
    },
    medium: (el, ctx) => {
      const draw = () => {
        const tasks = getTasks(ctx).filter((t) => t.date === today() || (!t.date && !t.done));
        el.innerHTML = taskList(tasks, false) + addForm(today());
        bindTasks(el, ctx, draw);
        bindForm(el, ctx, draw);
      };
      draw();
    },
    large: (el, ctx) => {
      const draw = () => {
        const tasks = getTasks(ctx);
        const upcoming = tasks.filter((t) => !t.done && (!t.date || t.date >= today())).sort((a, b) => (a.date ?? "z").localeCompare(b.date ?? "z"));
        el.innerHTML = `<div class="planner-widget">${calendar(new Date(), tasks, "")}<div>${taskList(upcoming.slice(0, 8), true)}${addForm()}</div></div>`;
        bindTasks(el, ctx, draw);
        bindForm(el, ctx, draw);
        el.querySelectorAll<HTMLElement>("[data-day]").forEach((b) => (b.onclick = () => ctx.navigate("planner")));
      };
      draw();
    },
  },
};

export default module;
