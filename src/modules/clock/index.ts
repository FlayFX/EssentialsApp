import type { EssentialsModule } from "../../core/types";
import { every } from "../../core/ui";

const time = () => new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const date = () =>
  new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

function clockView(el: HTMLElement, withSeconds: boolean) {
  el.innerHTML = `<div class="clock"><div class="clock-time"></div><div class="clock-date"></div></div>`;
  const t = el.querySelector(".clock-time")!;
  const d = el.querySelector(".clock-date")!;
  return every(1000, () => {
    t.textContent = withSeconds ? new Date().toLocaleTimeString("fr-FR") : time();
    d.textContent = date();
  });
}

const module: EssentialsModule = {
  id: "clock",
  name: "Horloge",
  description: "L'heure et la date, en grand sur ton accueil.",
  icon: "🕒",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["organisation"],
  category: "productivité",
  default: true,
  full: (el) => {
    el.innerHTML = `<div class="clock-page"></div>`;
    return clockView(el.querySelector(".clock-page")!, true);
  },
  widgets: {
    small: (el) => clockView(el, false),
    medium: (el) => clockView(el, true),
  },
};

export default module;
