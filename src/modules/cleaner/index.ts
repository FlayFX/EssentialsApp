import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, fmtBytes, pageHeader } from "../../core/ui";

interface ScanResult { id: string; label: string; description: string; path: string; exists: boolean; files: number; bytes: number }
interface CleanResult { id: string; deleted_files: number; freed_bytes: number; skipped: number }
interface Tool { id: string; label: string }

async function clean(ctx: ModuleContext, ids: string[]) {
  const res = await ctx.invoke<CleanResult[]>("clean_junk", { ids });
  const freed = res.reduce((a, r) => a + r.freed_bytes, 0);
  const skipped = res.reduce((a, r) => a + r.skipped, 0);
  ctx.toast(`${fmtBytes(freed)} libérés${skipped ? ` (${skipped} fichiers en cours d'utilisation ignorés)` : ""}`);
}

/** Widget : espace récupérable + bouton nettoyer. */
async function quickWidget(el: HTMLElement, ctx: ModuleContext, detailed: boolean) {
  el.innerHTML = `<div class="loading">Analyse…</div>`;
  const draw = async () => {
    const r = await ctx.invoke<ScanResult[]>("scan_junk");
    const total = r.reduce((a, x) => a + x.bytes, 0);
    el.innerHTML = `<div class="big-number">${fmtBytes(total)}</div><div class="sub">récupérables</div>
      ${detailed ? `<div class="mini-list">${r.filter((x) => x.exists).map((x) => `<div class="row"><span>${esc(x.label)}</span><b>${fmtBytes(x.bytes)}</b></div>`).join("")}</div>` : ""}
      <button class="btn small mt" ${total === 0 ? "disabled" : ""}>Nettoyer</button>`;
    el.querySelector("button")!.addEventListener("click", async (e) => {
      (e.currentTarget as HTMLButtonElement).disabled = true;
      await clean(ctx, r.filter((x) => x.exists).map((x) => x.id));
      draw();
    });
  };
  await draw();
}

const module: EssentialsModule = {
  id: "cleaner",
  name: "Nettoyage & optimisation",
  description: "Supprime les fichiers inutiles et accède aux outils d'optimisation du système.",
  icon: "🧹",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  permissions: ["fs.clean", "system.tools"],
  default: true,

  full: async (el, ctx) => {
    const draw = async () => {
      el.innerHTML =
        pageHeader("Nettoyage & optimisation", "Libère de l'espace et garde ton PC en forme") +
        `<div class="loading">Analyse en cours…</div>`;
      const [results, tools] = await Promise.all([
        ctx.invoke<ScanResult[]>("scan_junk"),
        ctx.invoke<Tool[]>("list_system_tools"),
      ]);
      const total = results.reduce((a, r) => a + r.bytes, 0);
      el.innerHTML =
        pageHeader("Nettoyage & optimisation", "Libère de l'espace et garde ton PC en forme") +
        `<p class="note">Par sécurité, seuls les fichiers non modifiés depuis plus de 24 h sont supprimés.</p>
        <section class="panel">
          <h2>Fichiers inutiles</h2>
          ${results
            .map(
              (r) => `<label class="check-row ${r.exists ? "" : "disabled"}">
                <input type="checkbox" value="${r.id}" ${r.exists && r.bytes > 0 ? "checked" : ""} ${r.exists ? "" : "disabled"} />
                <div class="grow"><strong>${esc(r.label)}</strong><div class="sub">${esc(r.description)}</div></div>
                <div class="size">${r.exists ? `${fmtBytes(r.bytes)}<div class="sub">${r.files} fichiers</div>` : "Introuvable"}</div>
              </label>`,
            )
            .join("")}
          <div class="actions mt">
            <span>Total récupérable : <strong>${fmtBytes(total)}</strong></span>
            <button class="btn secondary" id="rescan">Réanalyser</button>
            <button class="btn" id="clean">Nettoyer</button>
          </div>
        </section>
        <section class="panel">
          <h2>Outils du système</h2>
          <div class="tool-grid">${tools.map((t) => `<button class="tool" data-tool="${t.id}">${esc(t.label)}</button>`).join("")}</div>
        </section>
        <section class="panel soon">
          <h2>Bientôt <span class="badge">En développement</span></h2>
          <ul>
            <li>Pilotes : liste, recherche de mises à jour, sauvegarde</li>
            <li>Programmes lancés au démarrage</li>
            <li>Plans d'alimentation et services inutiles</li>
          </ul>
        </section>`;
      el.querySelector<HTMLElement>("#rescan")!.onclick = draw;
      el.querySelector<HTMLElement>("#clean")!.onclick = async (ev) => {
        const ids = [...el.querySelectorAll<HTMLInputElement>(".check-row input:checked")].map((i) => i.value);
        if (!ids.length) return ctx.toast("Sélectionne au moins une catégorie.", true);
        const btn = ev.currentTarget as HTMLButtonElement;
        btn.disabled = true;
        btn.textContent = "Nettoyage…";
        await clean(ctx, ids);
        draw();
      };
      el.querySelectorAll<HTMLElement>("[data-tool]").forEach((b) => {
        b.onclick = () => ctx.invoke("open_system_tool", { id: b.dataset.tool }).catch((e) => ctx.toast(String(e), true));
      });
    };
    await draw();
  },

  widgets: {
    small: (el, ctx) => quickWidget(el, ctx, false),
    medium: (el, ctx) => quickWidget(el, ctx, true),
  },
};

export default module;
