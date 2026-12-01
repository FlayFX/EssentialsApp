import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, fmtBytes, pageHeader } from "../../core/ui";
import { hydrateExeIcons } from "../../shared/exe-icon";
import "./style.css";

interface TopFile { name: string; path: string; bytes: number; days: number }
interface ScanResult {
  id: string; label: string; description: string; group: string; emoji: string; app_icon: string | null;
  exists: boolean; files: number; bytes: number; admin: boolean; opt_in: boolean;
  running: string | null; note: string | null; top: TopFile[];
}
interface CleanResult { id: string; deleted_files: number; freed_bytes: number; skipped: number; note: string | null }
interface Tool { id: string; label: string }

const GROUPS: [string, string][] = [
  ["windows", "Windows"],
  ["browsers", "Navigateurs"],
  ["apps", "Applications et jeux"],
  ["optional", "En option (jamais coché d'office)"],
];

/** Coché par défaut : quelque chose à nettoyer, et pas une catégorie en option. */
const defaultChecked = (r: ScanResult) => r.exists && r.bytes > 0 && !r.opt_in;

const days = (d: number) => (d < 1 ? "aujourd'hui" : d < 2 ? "hier" : d < 60 ? `il y a ${d} j` : `il y a ${Math.round(d / 30)} mois`);

function icon(r: ScanResult, cls = "cl-ico"): string {
  return `<span class="${cls}" ${r.app_icon ? `data-exe-icon="${esc(r.app_icon)}"` : ""}>${esc(r.emoji)}</span>`;
}

/**
 * Nettoie les catégories une par une (pour la barre de progression), celles
 * qui demandent l'autorisation administrateur en dernier et ensemble
 * (une seule demande de Windows).
 */
async function cleanAll(
  ctx: ModuleContext,
  list: ScanResult[],
  onStep: (done: number, total: number, label: string) => void,
): Promise<CleanResult[]> {
  const normal = list.filter((r) => !r.admin);
  const admin = list.filter((r) => r.admin);
  const steps: ScanResult[][] = [...normal.map((r) => [r]), ...(admin.length ? [admin] : [])];
  const out: CleanResult[] = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    onStep(i, steps.length, s.length > 1 ? `${s.map((r) => r.label).join(", ")} (autorisation administrateur)` : s[0].label + (s[0].admin ? " (autorisation administrateur)" : ""));
    try {
      out.push(...(await ctx.invoke<CleanResult[]>("clean_junk", { ids: s.map((r) => r.id) })));
    } catch (e) {
      out.push(...s.map((r) => ({ id: r.id, deleted_files: 0, freed_bytes: 0, skipped: 0, note: String(e) })));
    }
  }
  onStep(steps.length, steps.length, "Terminé");
  return out;
}

// ------------------------------------------------------------------ Vue complète

async function full(el: HTMLElement, ctx: ModuleContext) {
  let results: ScanResult[] = [];
  const unchecked = new Set(ctx.storage.get<string[]>("unchecked", []));
  const checked = new Set<string>(); // catégories en option cochées (jamais mémorisé)
  const open = new Set<string>();
  let alive = true;

  el.innerHTML =
    pageHeader("Nettoyeur", "Fais de la place sur ton PC, sans risque pour tes fichiers") +
    `<section class="panel cl-hero" id="cl-hero"></section>
     <div id="cl-results"></div>
     <section class="panel"><h2>Outils du système</h2><div class="tool-grid" id="cl-tools"><span class="muted">…</span></div></section>`;
  const hero = el.querySelector<HTMLElement>("#cl-hero")!;
  const box = el.querySelector<HTMLElement>("#cl-results")!;

  ctx.invoke<Tool[]>("list_system_tools").then((tools) => {
    const t = el.querySelector<HTMLElement>("#cl-tools");
    if (!t) return;
    t.innerHTML = tools.map((x) => `<button class="tool" data-tool="${esc(x.id)}">${esc(x.label)}</button>`).join("");
    t.querySelectorAll<HTMLElement>("[data-tool]").forEach((b) => {
      b.onclick = () => ctx.invoke("open_system_tool", { id: b.dataset.tool }).catch((e) => ctx.toast(String(e), true));
    });
  }).catch(() => el.querySelector("#cl-tools")?.closest("section")?.remove());

  const isChecked = (r: ScanResult) => (r.opt_in ? checked.has(r.id) : defaultChecked(r) && !unchecked.has(r.id));
  const selection = () => results.filter((r) => r.exists && r.bytes > 0 && isChecked(r));

  // ---- Accueil : gros bouton Analyser
  const idle = () => {
    box.innerHTML = "";
    hero.className = "panel cl-hero";
    hero.innerHTML = `
      <button class="cl-big" id="cl-scan" aria-label="Analyser"><span class="cl-big-ico">🧹</span><b>Analyser</b></button>
      <div class="cl-hero-text">
        <h2>Prêt à faire le ménage ?</h2>
        <p class="muted">On cherche les fichiers inutiles : temporaires, caches des navigateurs et des apps, corbeille…
          Rien n'est supprimé sans ton accord, et tes documents ne sont jamais touchés.</p>
      </div>`;
    hero.querySelector<HTMLElement>("#cl-scan")!.onclick = scan;
  };

  // ---- Analyse
  const scan = async () => {
    hero.className = "panel cl-hero busy";
    hero.innerHTML = `
      <div class="cl-ring"><span>🔍</span></div>
      <div class="cl-hero-text"><h2>Analyse en cours…</h2><p class="muted" id="cl-step">Fichiers temporaires</p></div>`;
    box.innerHTML = "";
    const labels = ["Fichiers temporaires", "Caches des navigateurs", "Miniatures", "Corbeille", "Caches des jeux", "Rapports de plantage"];
    let i = 0;
    const tick = setInterval(() => {
      const s = hero.querySelector("#cl-step");
      if (s) s.textContent = labels[++i % labels.length];
    }, 700);
    try {
      results = await ctx.invoke<ScanResult[]>("scan_junk");
    } catch (e) {
      clearInterval(tick);
      hero.innerHTML = `<p class="error">${esc(String(e))}</p>`;
      return;
    }
    clearInterval(tick);
    if (alive) showResults();
  };

  // ---- Résultats
  const drawHero = () => {
    const total = results.filter((r) => !r.opt_in).reduce((a, r) => a + r.bytes, 0);
    const sel = selection();
    const selBytes = sel.reduce((a, r) => a + r.bytes, 0);
    const needAdmin = sel.some((r) => r.admin);
    hero.className = "panel cl-hero done";
    hero.innerHTML = `
      <div class="cl-total"><div class="cl-total-num">${fmtBytes(total)}</div><div class="muted">récupérables</div></div>
      <div class="cl-hero-text">
        <p>Sélection : <b>${fmtBytes(selBytes)}</b> dans ${sel.length} catégorie${sel.length > 1 ? "s" : ""}.</p>
        ${needAdmin ? `<p class="muted small">🛡️ Windows te demandera l'autorisation pour certaines catégories.</p>` : ""}
        <p class="muted small">Les fichiers en cours d'utilisation sont laissés en place.</p>
      </div>
      <div class="cl-hero-actions">
        <button class="btn cl-go" id="cl-clean" ${sel.length ? "" : "disabled"}>🧹 Nettoyer ${selBytes ? fmtBytes(selBytes) : ""}</button>
        <button class="btn secondary small" id="cl-rescan">Réanalyser</button>
      </div>`;
    hero.querySelector<HTMLElement>("#cl-rescan")!.onclick = scan;
    hero.querySelector<HTMLElement>("#cl-clean")!.onclick = clean;
  };

  const rowHtml = (r: ScanResult) => {
    const empty = !r.bytes;
    const badges = [
      r.admin ? `<span class="cl-badge admin" title="Windows te demandera l'autorisation">🛡️ Autorisation admin</span>` : "",
      r.running ? `<span class="cl-badge warn">Ferme ${esc(r.running)} pour tout nettoyer</span>` : "",
      r.opt_in ? `<span class="cl-badge">Option</span>` : "",
    ].join("");
    return `<div class="cl-row ${empty ? "empty" : ""} ${open.has(r.id) ? "open" : ""}" data-id="${esc(r.id)}">
      <label class="cl-main">
        <input type="checkbox" ${isChecked(r) && !empty ? "checked" : ""} ${empty ? "disabled" : ""} />
        ${icon(r)}
        <div class="grow">
          <div class="cl-title"><strong>${esc(r.label)}</strong>${badges}</div>
          <div class="sub">${esc(r.description)}${r.note ? ` · ${esc(r.note)}` : ""}</div>
        </div>
        <div class="cl-size">${empty ? `<span class="cl-clean-ok">✓ Propre</span>` : `<b>${fmtBytes(r.bytes)}</b><div class="sub">${r.files.toLocaleString("fr-FR")} fichier${r.files > 1 ? "s" : ""}</div>`}</div>
      </label>
      ${r.top.length ? `<button class="icon-btn cl-more" title="Voir les plus gros fichiers" aria-expanded="${open.has(r.id)}">▸</button>` : `<span class="cl-more-pad"></span>`}
      ${open.has(r.id) ? `<div class="cl-detail">
        <div class="sub">Les plus gros fichiers :</div>
        ${r.top.map((f) => `<div class="cl-file" title="${esc(f.path)}"><span class="grow cl-fname">${esc(f.name)}<span class="sub"> ${esc(f.path)}</span></span><span class="sub">${days(f.days)}</span><b>${fmtBytes(f.bytes)}</b></div>`).join("")}
        ${r.files > r.top.length ? `<div class="sub">… et ${(r.files - r.top.length).toLocaleString("fr-FR")} autres fichiers</div>` : ""}
      </div>` : ""}
    </div>`;
  };

  const showResults = () => {
    drawHero();
    const shown = results.filter((r) => r.exists);
    box.innerHTML = GROUPS.map(([g, title]) => {
      const rows = shown.filter((r) => r.group === g).sort((a, b) => Number(!a.bytes) - Number(!b.bytes) || b.bytes - a.bytes);
      if (!rows.length) return "";
      const sum = rows.reduce((a, r) => a + r.bytes, 0);
      return `<section class="panel cl-group"><div class="row"><h2>${title}</h2><span>${fmtBytes(sum)}</span></div>${rows.map(rowHtml).join("")}</section>`;
    }).join("");
    hydrateExeIcons(box, ctx);
    box.querySelectorAll<HTMLElement>(".cl-row").forEach((row) => {
      const id = row.dataset.id!;
      const r = results.find((x) => x.id === id)!;
      row.querySelector<HTMLInputElement>("input")!.onchange = (e) => {
        const on = (e.target as HTMLInputElement).checked;
        if (r.opt_in) {
          if (on) checked.add(id); else checked.delete(id);
        } else {
          if (on) unchecked.delete(id); else unchecked.add(id);
          ctx.storage.set("unchecked", [...unchecked]);
        }
        drawHero();
      };
      row.querySelector<HTMLElement>(".cl-more")?.addEventListener("click", () => {
        if (open.has(id)) open.delete(id); else open.add(id);
        showResults();
      });
    });
  };

  // ---- Nettoyage
  const clean = async () => {
    const sel = selection();
    if (!sel.length) return;
    box.querySelectorAll<HTMLInputElement>("input").forEach((i) => (i.disabled = true));
    hero.className = "panel cl-hero busy";
    hero.innerHTML = `
      <div class="cl-ring cleaning"><span>🧹</span></div>
      <div class="cl-hero-text grow">
        <h2>Nettoyage en cours…</h2>
        <p class="muted" id="cl-step"></p>
        <div class="cl-progress"><div id="cl-bar"></div></div>
      </div>`;
    const res = await cleanAll(ctx, sel, (done, total, label) => {
      const s = hero.querySelector("#cl-step");
      const b = hero.querySelector<HTMLElement>("#cl-bar");
      if (s) s.textContent = done < total ? `${label}… (${done + 1}/${total})` : label;
      if (b) b.style.width = `${Math.max(4, (done / total) * 100)}%`;
    });
    if (alive) report(res);
  };

  // ---- Rapport
  const report = (res: CleanResult[]) => {
    const freed = res.reduce((a, r) => a + r.freed_bytes, 0);
    const files = res.reduce((a, r) => a + r.deleted_files, 0);
    const skipped = res.reduce((a, r) => a + r.skipped, 0);
    const label = (id: string) => results.find((r) => r.id === id);
    hero.className = "panel cl-hero done";
    hero.innerHTML = `
      <div class="cl-ring ok"><span>✓</span></div>
      <div class="cl-hero-text grow">
        <h2>${fmtBytes(freed)} libérés</h2>
        <p class="muted">${files.toLocaleString("fr-FR")} fichiers supprimés${skipped ? ` · ${skipped.toLocaleString("fr-FR")} en cours d'utilisation laissés en place (c'est normal)` : ""}.</p>
      </div>
      <div class="cl-hero-actions"><button class="btn" id="cl-done">Terminé</button></div>`;
    box.innerHTML = `<section class="panel"><h2>Rapport</h2>${res
      .map((r) => {
        const t = label(r.id);
        return `<div class="cl-report">
          ${t ? icon(t) : ""}
          <div class="grow"><strong>${esc(t?.label ?? r.id)}</strong>
            ${r.note ? `<div class="sub error">${esc(r.note)}</div>` : r.skipped ? `<div class="sub">${r.skipped} fichier${r.skipped > 1 ? "s" : ""} laissé${r.skipped > 1 ? "s" : ""} (utilisé${r.skipped > 1 ? "s" : ""} ou protégé${r.skipped > 1 ? "s" : ""})</div>` : ""}
          </div>
          <b>${r.freed_bytes ? fmtBytes(r.freed_bytes) : "—"}</b>
        </div>`;
      })
      .join("")}</section>`;
    hydrateExeIcons(box, ctx);
    hero.querySelector<HTMLElement>("#cl-done")!.onclick = scan;
  };

  idle();
  return () => {
    alive = false;
  };
}

// ------------------------------------------------------------------ Widgets

async function quickWidget(el: HTMLElement, ctx: ModuleContext, detailed: boolean) {
  el.innerHTML = `<div class="loading">Analyse…</div>`;
  const unchecked = new Set(ctx.storage.get<string[]>("unchecked", []));
  const draw = async () => {
    const r = await ctx.invoke<ScanResult[]>("scan_junk");
    // Nettoyage rapide : sans les catégories en option ni celles qui demandent l'autorisation admin.
    const quick = r.filter((x) => defaultChecked(x) && !x.admin && !unchecked.has(x.id));
    const total = r.filter((x) => !x.opt_in).reduce((a, x) => a + x.bytes, 0);
    const quickBytes = quick.reduce((a, x) => a + x.bytes, 0);
    const top = r.filter((x) => x.bytes > 0 && !x.opt_in).sort((a, b) => b.bytes - a.bytes).slice(0, 4);
    el.innerHTML = `<div class="cl-widget">
      <div class="big-number">${fmtBytes(total)}</div><div class="sub">récupérables</div>
      ${detailed ? `<div class="cl-wlist">${top.map((x) => `<div class="cl-wrow">${icon(x, "cl-ico sm")}<span class="grow">${esc(x.label)}</span><b>${fmtBytes(x.bytes)}</b></div>`).join("")}</div>` : ""}
      <div class="cl-wactions">
        <button class="btn small" id="go" ${quickBytes === 0 ? "disabled" : ""}>🧹 Nettoyer ${quickBytes ? fmtBytes(quickBytes) : ""}</button>
        ${detailed ? `<button class="chip" id="more">Détails</button>` : ""}
      </div></div>`;
    hydrateExeIcons(el, ctx);
    el.querySelector<HTMLElement>("#more")?.addEventListener("click", () => ctx.openModule("cleaner"));
    el.querySelector<HTMLButtonElement>("#go")!.addEventListener("click", async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      btn.disabled = true;
      btn.innerHTML = `<span class="cl-spin"></span> Nettoyage…`;
      const res = await cleanAll(ctx, quick, () => {});
      const freed = res.reduce((a, x) => a + x.freed_bytes, 0);
      ctx.toast(`${fmtBytes(freed)} libérés`);
      draw();
    });
  };
  await draw();
}

const module: EssentialsModule = {
  id: "cleaner",
  name: "Nettoyeur",
  description: "Analyse et supprime les fichiers inutiles : temporaires, caches des navigateurs et des apps, corbeille, anciens téléchargements (option).",
  icon: "🧹",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  permissions: ["fs.clean", "system.tools", "system.info"],
  default: true,
  full,
  widgets: {
    small: (el, ctx) => quickWidget(el, ctx, false),
    medium: (el, ctx) => quickWidget(el, ctx, true),
  },
};

export default module;
