import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";
import { hydrateExeIcons } from "../../shared/exe-icon";
import "./style.css";

interface StartupItem {
  id: string; name: string; entry: string; publisher: string; command: string; path: string;
  enabled: boolean; impact: "high" | "medium" | "low" | "unknown"; size: number; all_users: boolean;
}
interface PowerPlan { guid: string; name: string; active: boolean }

const IMPACT = {
  high: { label: "Élevé", rank: 0 },
  medium: { label: "Moyen", rank: 1 },
  low: { label: "Faible", rank: 2 },
  unknown: { label: "Inconnu", rank: 3 },
};

/** Plans connus (GUID identiques sur tous les Windows), sinon devinés par le nom. */
function planInfo(p: PowerPlan): { icon: string; text: string } {
  const g = p.guid.toLowerCase();
  if (g.startsWith("e9a42b02") || /ultim/i.test(p.name)) return { icon: "🔥", text: "Puissance maximale, sans aucune économie. Pour les PC fixes." };
  if (g.startsWith("8c5e7fda") || /perf|élev|high/i.test(p.name)) return { icon: "🚀", text: "Le PC reste à fond : idéal pour jouer, consomme plus." };
  if (g.startsWith("a1841308") || /éco|économ|saver/i.test(p.name)) return { icon: "🌿", text: "Consomme moins, le PC est un peu plus lent. Bien sur batterie." };
  if (g.startsWith("381b4222") || /normal|équilibr|balanced/i.test(p.name)) return { icon: "⚖️", text: "Le bon compromis : rapide quand il faut, économe sinon." };
  return { icon: "⚡", text: "Plan personnalisé." };
}

function plansHtml(plans: PowerPlan[], compact = false): string {
  return `<div class="sp-plans ${compact ? "compact" : ""}">${plans
    .map((p) => {
      const i = planInfo(p);
      return `<button class="sp-plan ${p.active ? "active" : ""}" data-guid="${esc(p.guid)}">
        <span class="sp-plan-ico">${i.icon}</span>
        <span class="sp-plan-name">${esc(p.name)}</span>
        ${compact ? "" : `<span class="sp-plan-text">${esc(i.text)}</span>`}
        ${p.active ? `<span class="sp-plan-on">✓ Actif</span>` : ""}
      </button>`;
    })
    .join("")}</div>`;
}

function bindPlans(el: HTMLElement, ctx: ModuleContext, redraw: () => void) {
  el.querySelectorAll<HTMLElement>("[data-guid]").forEach((b) => {
    b.onclick = async () => {
      try {
        await ctx.invoke("power_set", { guid: b.dataset.guid });
        ctx.toast("Plan d'alimentation changé");
        redraw();
      } catch (e) {
        ctx.toast(String(e), true);
      }
    };
  });
}

const sortItems = (items: StartupItem[]) =>
  [...items].sort((a, b) => Number(b.enabled) - Number(a.enabled) || IMPACT[a.impact].rank - IMPACT[b.impact].rank || a.name.localeCompare(b.name));

const iconHtml = (i: StartupItem, cls = "sp-ico") =>
  `<span class="${cls}" ${i.path ? `data-exe-icon="${esc(i.path)}"` : ""}>${esc(i.name.slice(0, 1).toUpperCase())}</span>`;

function itemHtml(i: StartupItem): string {
  return `<div class="sp-item ${i.enabled ? "" : "off"}" data-id="${esc(i.id)}">
    ${iconHtml(i)}
    <div class="grow sp-text">
      <strong>${esc(i.name)}</strong>
      <div class="sub" title="${esc(i.command)}">${esc(i.publisher || "Éditeur inconnu")}${i.all_users ? ` · <span title="Pour tous les utilisateurs : Windows demandera l'autorisation">🛡️ tous les comptes</span>` : ""}</div>
    </div>
    <span class="sp-impact ${i.impact}" title="Estimation de l'effet sur la vitesse de démarrage">${IMPACT[i.impact].label}</span>
    <label class="sp-switch" title="${i.enabled ? "Se lance au démarrage" : "Ne se lance plus au démarrage"}">
      <input type="checkbox" ${i.enabled ? "checked" : ""} aria-label="Lancer ${esc(i.name)} au démarrage" />
      <span></span>
    </label>
  </div>`;
}

async function full(el: HTMLElement, ctx: ModuleContext) {
  let items: StartupItem[] | string = [];
  let plans: PowerPlan[] | string = [];

  const drawSummary = () => {
    const box = el.querySelector<HTMLElement>("#sp-summary");
    if (!box || typeof items === "string") return;
    const on = items.filter((i) => i.enabled);
    const heavy = on.filter((i) => i.impact === "high").length;
    box.innerHTML = `<div class="sp-count"><b>${on.length}</b></div>
      <div class="grow"><h2>${on.length} programme${on.length > 1 ? "s" : ""} se lance${on.length > 1 ? "nt" : ""} au démarrage</h2>
        <p class="sub">${heavy ? `Dont <b>${heavy}</b> à impact élevé. ` : ""}${items.length - on.length ? `${items.length - on.length} désactivé${items.length - on.length > 1 ? "s" : ""}. ` : ""}
        Moins de programmes = un PC qui s'allume plus vite. Désactiver ne désinstalle rien : le programme ne se lance juste plus tout seul.</p></div>`;
  };

  const drawItems = () => {
    const box = el.querySelector<HTMLElement>("#sp-items");
    if (!box) return;
    if (typeof items === "string") {
      box.innerHTML = `<p class="error">${esc(items)}</p>`;
      return;
    }
    box.innerHTML = items.length ? sortItems(items).map(itemHtml).join("") : `<p class="muted">Aucun programme au démarrage. 🎉</p>`;
    hydrateExeIcons(box, ctx);
    box.querySelectorAll<HTMLElement>(".sp-item").forEach((row) => {
      const input = row.querySelector<HTMLInputElement>("input")!;
      input.onchange = async () => {
        if (typeof items === "string") return;
        const it = items.find((x) => x.id === row.dataset.id);
        if (!it) return;
        const want = input.checked;
        input.disabled = true;
        row.classList.toggle("off", !want);
        if (it.all_users) ctx.toast("Accepte la demande d'autorisation de Windows…");
        try {
          await ctx.invoke("startup_set", { id: it.id, enabled: want });
          it.enabled = want;
          ctx.toast(want ? `${it.name} se lancera au démarrage` : `${it.name} ne se lancera plus au démarrage`);
        } catch (e) {
          input.checked = !want;
          row.classList.toggle("off", want);
          ctx.toast(String(e), true);
        }
        input.disabled = false;
        drawSummary();
      };
    });
  };

  const drawPlans = () => {
    const box = el.querySelector<HTMLElement>("#sp-plans");
    if (!box) return;
    box.innerHTML = typeof plans === "string" ? `<p class="error">${esc(plans)}</p>` : plansHtml(plans);
    if (typeof plans !== "string") bindPlans(box, ctx, loadPlans);
  };
  const loadPlans = async () => {
    plans = await ctx.invoke<PowerPlan[]>("power_plans").catch((e) => String(e));
    drawPlans();
  };

  el.innerHTML =
    pageHeader("Démarrage & énergie", "Ce qui se lance avec Windows, et le mode de performance du PC") +
    `<section class="panel">
       <div class="sp-summary" id="sp-summary"><div class="loading">Lecture des programmes au démarrage…</div></div>
       <div id="sp-items"></div>
       <div class="sp-foot"><span class="sub">Impact : estimation d'après la taille et le type du programme.</span>
         <button class="chip" data-settings="startupapps">Ouvrir dans les Paramètres Windows</button></div>
     </section>
     <section class="panel"><h2>⚡ Plan d'alimentation</h2>
       <div id="sp-plans"><div class="loading">…</div></div>
       <button class="chip mt" data-settings="powersleep">Plus de réglages d'alimentation</button></section>`;
  el.querySelectorAll<HTMLElement>("[data-settings]").forEach((b) => {
    b.onclick = () => ctx.invoke("open_windows_settings", { page: b.dataset.settings }).catch((e) => ctx.toast(String(e), true));
  });
  loadPlans();
  items = await ctx.invoke<StartupItem[]>("startup_list").catch((e) => String(e));
  if (typeof items === "string") el.querySelector("#sp-summary")!.innerHTML = "";
  drawSummary();
  drawItems();
}

// ------------------------------------------------------------------ Widgets

async function widget(el: HTMLElement, ctx: ModuleContext, detailed: boolean) {
  const draw = async () => {
    const [items, plans] = await Promise.all([
      ctx.invoke<StartupItem[]>("startup_list").catch(() => null),
      detailed ? ctx.invoke<PowerPlan[]>("power_plans").catch(() => []) : Promise.resolve([] as PowerPlan[]),
    ]);
    if (!items) {
      el.innerHTML = `<p class="muted">Indisponible</p>`;
      return;
    }
    const on = sortItems(items.filter((i) => i.enabled));
    const top = on.filter((i) => i.impact === "high" || i.impact === "medium").slice(0, detailed ? 3 : 1);
    el.innerHTML = `<div class="sp-widget">
      <div class="sp-whead"><div class="big-number">${on.length}</div><button class="chip" id="more">Gérer</button></div>
      <div class="sub">programme${on.length > 1 ? "s" : ""} au démarrage</div>
      ${top.length ? `<div class="sp-wlist">${top
        .map((i) => `<div class="sp-wrow">${detailed ? "" : `<span class="sub">Le plus lourd :</span>`}${iconHtml(i, "sp-ico sm")}<span class="grow sp-wname">${esc(i.name)}</span><span class="sp-impact ${i.impact}">${IMPACT[i.impact].label}</span></div>`)
        .join("")}</div>` : ""}
      ${detailed && plans.length ? plansHtml(plans, true) : ""}
    </div>`;
    hydrateExeIcons(el, ctx);
    bindPlans(el, ctx, draw);
    el.querySelector<HTMLElement>("#more")!.onclick = () => ctx.openModule("startup-power");
  };
  await draw();
}

const module: EssentialsModule = {
  id: "startup-power",
  name: "Démarrage & énergie",
  description: "Active ou désactive les programmes lancés avec Windows (icône, éditeur, impact) et change le plan d'alimentation en un clic.",
  icon: "⚡",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  platforms: ["windows"],
  permissions: ["system.optimize", "system.info"],
  full,
  widgets: {
    small: (el, ctx) => widget(el, ctx, false),
    medium: (el, ctx) => widget(el, ctx, true),
  },
};

export default module;
