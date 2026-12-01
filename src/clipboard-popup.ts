/** Petite fenêtre ouverte par Ctrl+Maj+V : choisir un élément le recopie et ferme la fenêtre. */

import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "./bento.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { applyTheme, currentTheme } from "./core/themes";
import { type ClipEntry, clipList } from "./shared/clipboard";

applyTheme(currentTheme());

const list = document.getElementById("list")!;
const q = document.getElementById("q") as HTMLInputElement;
let all: ClipEntry[] = [];
let selected = 0;

const close = () => invoke("clipboard_popup_hide");

function shown(): ClipEntry[] {
  const s = q.value.toLowerCase();
  const f = s ? all.filter((e) => e.text.toLowerCase().includes(s)) : all;
  return [...f.filter((e) => e.pinned), ...f.filter((e) => !e.pinned)];
}

async function pick(id: number) {
  await invoke("clipboard_copy", { id });
  close();
}

function render() {
  const items = shown();
  selected = Math.min(selected, Math.max(0, items.length - 1));
  list.innerHTML = clipList(items, { actions: false, lines: 3 });
  list.querySelectorAll<HTMLElement>("[data-copy]").forEach((c, i) => {
    c.classList.toggle("selected", i === selected);
    c.onclick = () => pick(Number(c.dataset.copy));
  });
  list.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
}

async function refresh() {
  all = await invoke<ClipEntry[]>("clipboard_history");
  render();
}

q.oninput = () => ((selected = 0), render());
document.addEventListener("keydown", (e) => {
  const items = shown();
  if (e.key === "Escape") close();
  else if (e.key === "ArrowDown") ((selected = Math.min(selected + 1, items.length - 1)), render(), e.preventDefault());
  else if (e.key === "ArrowUp") ((selected = Math.max(selected - 1, 0)), render(), e.preventDefault());
  else if (e.key === "Enter" && items[selected]) pick(items[selected].id);
});
// Se ferme quand on clique ailleurs, comme Windows + V.
getCurrentWindow().onFocusChanged(({ payload: focused }) => {
  if (!focused) close();
});

listen("clipboard-changed", refresh);
refresh();
