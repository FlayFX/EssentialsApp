import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, pageHeader } from "../../core/ui";

interface StartupItem { name: string; command: string; location: string }
interface PowerPlan { guid: string; name: string; active: boolean }

function plansHtml(plans: PowerPlan[]): string {
  return `<div class="power-plans">${plans
    .map((p) => `<button class="power-plan ${p.active ? "active" : ""}" data-guid="${esc(p.guid)}">
      <span>${/perf|élev|high|ultim/i.test(p.name) ? "🚀" : /éco|économ|saver|power saver/i.test(p.name) ? "🌿" : "⚖️"}</span>
      <b>${esc(p.name)}</b>${p.active ? `<span class="sub">Actif</span>` : ""}</button>`)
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

async function full(el: HTMLElement, ctx: ModuleContext) {
  const draw = async () => {
    const [items, plans] = await Promise.all([
      ctx.invoke<StartupItem[]>("startup_list").catch((e) => String(e)),
      ctx.invoke<PowerPlan[]>("power_plans").catch((e) => String(e)),
    ]);
    el.innerHTML =
      pageHeader("Démarrage & alimentation", "Ce qui se lance avec Windows, et le mode de performance du PC") +
      `<section class="panel"><h2>⚡ Plan d'alimentation</h2>
        ${typeof plans === "string" ? `<p class="error">${esc(plans)}</p>` : plansHtml(plans)}
        <button class="chip mt" data-settings="powersleep">Plus de réglages d'alimentation</button></section>
      <section class="panel"><div class="row"><h2>🔁 Programmes au démarrage</h2>
        <button class="btn small" data-settings="startupapps">Activer / désactiver…</button></div>
        <p class="sub">Moins de programmes au démarrage = un PC qui s'allume plus vite. Pour en désactiver un, utilise le bouton ci-dessus (Paramètres Windows).</p>
        ${typeof items === "string" ? `<p class="error">${esc(items)}</p>` : items.length
          ? `<div class="scroll"><table class="table"><thead><tr><th>Programme</th><th>Emplacement</th><th>Commande</th></tr></thead><tbody>
              ${items.map((i) => `<tr><td><b>${esc(i.name)}</b></td><td class="sub">${esc(i.location)}</td><td class="sub mono">${esc(i.command)}</td></tr>`).join("")}
            </tbody></table></div>`
          : `<p class="muted">Aucun programme au démarrage.</p>`}
      </section>`;
    if (typeof plans !== "string") bindPlans(el, ctx, draw);
    el.querySelectorAll<HTMLElement>("[data-settings]").forEach((b) => {
      b.onclick = () => ctx.invoke("open_windows_settings", { page: b.dataset.settings }).catch((e) => ctx.toast(String(e), true));
    });
  };
  await draw();
}

const module: EssentialsModule = {
  id: "startup-power",
  name: "Démarrage & alimentation",
  description: "Programmes lancés avec Windows et changement du plan d'alimentation (performances, équilibré, économie) en un clic.",
  icon: "⚡",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  platforms: ["windows"],
  permissions: ["system.optimize"],
  full,
  widgets: {
    small: async (el, ctx) => {
      const draw = async () => {
        const plans = await ctx.invoke<PowerPlan[]>("power_plans").catch(() => []);
        el.innerHTML = plans.length ? plansHtml(plans) : `<p class="muted">Indisponible</p>`;
        bindPlans(el, ctx, draw);
      };
      await draw();
    },
  },
};

export default module;
