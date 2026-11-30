import { open } from "@tauri-apps/plugin-dialog";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";

interface Driver { name: string; version: string; date: string; manufacturer: string; class: string }

/** Âge d'un pilote en années (approximatif), pour repérer les plus anciens. */
const age = (d: string) => (d ? (Date.now() - new Date(d).getTime()) / (365.25 * 86400e3) : 0);

async function full(el: HTMLElement, ctx: ModuleContext) {
  el.innerHTML =
    pageHeader(
      "Pilotes",
      "Les pilotes installés sur ton PC, les plus anciens mis en évidence",
      `<button class="btn" id="update">🔄 Chercher des mises à jour</button>
       <button class="btn secondary" id="backup">💾 Sauvegarder les pilotes</button>`,
    ) + `<div class="loading">Lecture des pilotes… (quelques secondes)</div>`;

  el.querySelector<HTMLElement>("#update")!.onclick = () =>
    ctx.invoke("open_windows_settings", { page: "windowsupdate-optionalupdates" }).catch((e) => ctx.toast(String(e), true));
  el.querySelector<HTMLElement>("#backup")!.onclick = async () => {
    const dest = await open({ directory: true, title: "Dossier où sauvegarder les pilotes" });
    if (typeof dest !== "string") return;
    ctx.toast("Accepte la demande d'autorisation de Windows pour lancer la sauvegarde…");
    try {
      await ctx.invoke("drivers_backup", { dest });
      ctx.toast("Pilotes sauvegardés");
    } catch (e) {
      ctx.toast(`Sauvegarde impossible : ${e}`, true);
    }
  };

  let list: Driver[];
  try {
    list = await ctx.invoke<Driver[]>("drivers_list");
  } catch (e) {
    el.querySelector(".loading")!.outerHTML = `<p class="error">${esc(String(e))}</p>`;
    return;
  }
  const old = list.filter((d) => age(d.date) > 4).length;
  const draw = (q: string) => {
    const shown = q ? list.filter((d) => `${d.name} ${d.manufacturer} ${d.class}`.toLowerCase().includes(q)) : list;
    const box = el.querySelector<HTMLElement>("#drivers");
    if (box) {
      box.innerHTML = `<div class="scroll"><table class="table"><thead><tr><th>Périphérique</th><th>Type</th><th>Fabricant</th><th>Version</th><th>Date</th></tr></thead>
        <tbody>${shown.map((d) => `<tr class="${age(d.date) > 4 ? "old" : ""}"><td>${esc(d.name)}</td><td class="sub">${esc(d.class)}</td>
          <td class="sub">${esc(d.manufacturer)}</td><td>${esc(d.version)}</td><td>${esc(d.date)}</td></tr>`).join("")}</tbody></table></div>`;
    }
  };
  el.querySelector(".loading")!.outerHTML = `
    <p class="note">${list.length} pilotes installés${old ? ` · <b>${old}</b> datent de plus de 4 ans (surlignés) : regarde dans Windows Update ou sur le site du fabricant.` : "."}
    Windows Update propose les mises à jour de pilotes dans « Mises à jour facultatives ».</p>
    <input class="input search-wide" id="q" placeholder="Rechercher un périphérique, un fabricant…" />
    <div id="drivers" class="mt"></div>`;
  el.querySelector<HTMLInputElement>("#q")!.oninput = (e) => draw((e.target as HTMLInputElement).value.toLowerCase());
  draw("");
}

const module: EssentialsModule = {
  id: "drivers",
  name: "Pilotes",
  description: "Liste des pilotes installés, repérage des plus anciens, mises à jour via Windows Update et sauvegarde complète.",
  icon: "🧩",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  platforms: ["windows"],
  permissions: ["system.optimize"],
  full,
};

export default module;
