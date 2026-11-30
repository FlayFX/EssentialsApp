import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

// ---------- Utilitaires ----------

const $page = () => document.getElementById("page")!;

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

function fmtBytes(n: number): string {
  const units = ["o", "Ko", "Mo", "Go", "To"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function fmtUptime(s: number): string {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d} j ${h} h` : `${h} h ${m} min`;
}

function toast(msg: string, error = false) {
  const el = document.createElement("div");
  el.className = `toast${error ? " error" : ""}`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function header(title: string, subtitle: string): string {
  return `<header class="page-header"><h1>${title}</h1><p>${subtitle}</p></header>`;
}

// ---------- Tableau de bord ----------

interface DiskInfo { name: string; mount: string; total: number; available: number }
interface SystemInfo {
  os: string; os_version: string; host: string; cpu: string; cores: number;
  cpu_usage: number; mem_total: number; mem_used: number; uptime: number; disks: DiskInfo[];
}

function meter(pct: number): string {
  const level = pct > 90 ? "high" : pct > 70 ? "mid" : "";
  return `<div class="meter ${level}"><div style="width:${pct.toFixed(0)}%"></div></div>`;
}

async function renderDashboard() {
  $page().innerHTML = header("Tableau de bord", "Vue d'ensemble de ton ordinateur") +
    `<div class="loading">Analyse du système…</div>`;
  try {
    const s = await invoke<SystemInfo>("system_info");
    const memPct = (s.mem_used / s.mem_total) * 100;
    const disks = s.disks
      .filter((d) => d.total > 0)
      .map((d) => {
        const used = d.total - d.available;
        const pct = (used / d.total) * 100;
        return `<div class="disk">
          <div class="row"><strong>${esc(d.mount)}</strong><span>${fmtBytes(d.available)} libres sur ${fmtBytes(d.total)}</span></div>
          ${meter(pct)}
        </div>`;
      })
      .join("");
    $page().innerHTML = header("Tableau de bord", "Vue d'ensemble de ton ordinateur") + `
      <div class="grid">
        <div class="card"><div class="label">Système</div><div class="value">${esc(s.os)} ${esc(s.os_version)}</div><div class="sub">${esc(s.host)}</div></div>
        <div class="card"><div class="label">Processeur</div><div class="value">${s.cpu_usage.toFixed(0)} %</div>${meter(s.cpu_usage)}<div class="sub">${esc(s.cpu)} · ${s.cores} cœurs</div></div>
        <div class="card"><div class="label">Mémoire</div><div class="value">${memPct.toFixed(0)} %</div>${meter(memPct)}<div class="sub">${fmtBytes(s.mem_used)} / ${fmtBytes(s.mem_total)}</div></div>
        <div class="card"><div class="label">Allumé depuis</div><div class="value">${fmtUptime(s.uptime)}</div></div>
      </div>
      <section class="panel"><h2>Disques</h2>${disks || "<p class='muted'>Aucun disque détecté.</p>"}</section>
      <button class="btn" id="refresh">Actualiser</button>`;
    document.getElementById("refresh")!.onclick = renderDashboard;
  } catch (e) {
    $page().innerHTML += `<p class="error">Erreur : ${esc(String(e))}</p>`;
  }
}

// ---------- Nettoyage ----------

interface ScanResult { id: string; label: string; description: string; path: string; exists: boolean; files: number; bytes: number }
interface CleanResult { id: string; deleted_files: number; freed_bytes: number; skipped: number }

async function renderCleaner() {
  const intro = header("Nettoyage", "Libère de l'espace en supprimant les fichiers inutiles") +
    `<p class="note">Par sécurité, seuls les fichiers non modifiés depuis plus de 24 h sont supprimés.</p>`;
  $page().innerHTML = intro + `<div class="loading">Analyse en cours…</div>`;
  const results = await invoke<ScanResult[]>("scan_junk");
  const total = results.reduce((a, r) => a + r.bytes, 0);
  $page().innerHTML = intro + `
    <section class="panel">
      ${results.map((r) => `
        <label class="check-row ${r.exists ? "" : "disabled"}">
          <input type="checkbox" value="${r.id}" ${r.exists && r.bytes > 0 ? "checked" : ""} ${r.exists ? "" : "disabled"} />
          <div class="grow"><strong>${esc(r.label)}</strong><div class="sub">${esc(r.description)}</div></div>
          <div class="size">${r.exists ? `${fmtBytes(r.bytes)}<div class="sub">${r.files} fichiers</div>` : "Introuvable"}</div>
        </label>`).join("")}
    </section>
    <div class="actions">
      <span>Total récupérable : <strong>${fmtBytes(total)}</strong></span>
      <button class="btn secondary" id="rescan">Réanalyser</button>
      <button class="btn" id="clean">Nettoyer</button>
    </div>`;
  document.getElementById("rescan")!.onclick = renderCleaner;
  document.getElementById("clean")!.onclick = async (ev) => {
    const ids = [...document.querySelectorAll<HTMLInputElement>(".check-row input:checked")].map((i) => i.value);
    if (ids.length === 0) return toast("Sélectionne au moins une catégorie.", true);
    const btn = ev.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = "Nettoyage…";
    const res = await invoke<CleanResult[]>("clean_junk", { ids });
    const freed = res.reduce((a, r) => a + r.freed_bytes, 0);
    const skipped = res.reduce((a, r) => a + r.skipped, 0);
    toast(`${fmtBytes(freed)} libérés${skipped ? ` (${skipped} fichiers en cours d'utilisation ignorés)` : ""}`);
    renderCleaner();
  };
}

// ---------- Lanceur ----------

interface LauncherItem { name: string; path: string }
const LAUNCHER_KEY = "launcher.items";

function loadLauncher(): LauncherItem[] {
  try { return JSON.parse(localStorage.getItem(LAUNCHER_KEY) ?? "[]"); } catch { return []; }
}
function saveLauncher(items: LauncherItem[]) {
  localStorage.setItem(LAUNCHER_KEY, JSON.stringify(items));
}

function renderLauncher() {
  const items = loadLauncher();
  $page().innerHTML = header("Lanceur", "Tes applications, jeux et dossiers favoris en un clic") + `
    <div class="tiles">
      ${items.map((it, i) => `
        <div class="tile" data-i="${i}">
          <div class="tile-icon">${esc(it.name.charAt(0).toUpperCase())}</div>
          <div class="tile-name">${esc(it.name)}</div>
          <button class="tile-remove" data-remove="${i}" title="Retirer">×</button>
        </div>`).join("")}
      <button class="tile add" id="add-app"><div class="tile-icon">+</div><div class="tile-name">Ajouter</div></button>
    </div>`;

  document.querySelectorAll<HTMLElement>(".tile[data-i]").forEach((el) => {
    el.onclick = async () => {
      const it = items[Number(el.dataset.i)];
      try { await invoke("launch_path", { path: it.path }); } catch (e) { toast(String(e), true); }
    };
  });
  document.querySelectorAll<HTMLElement>("[data-remove]").forEach((el) => {
    el.onclick = (ev) => {
      ev.stopPropagation();
      items.splice(Number(el.dataset.remove), 1);
      saveLauncher(items);
      renderLauncher();
    };
  });
  document.getElementById("add-app")!.onclick = async () => {
    const path = await open({ multiple: false, directory: false, title: "Choisir une application ou un fichier" });
    if (typeof path !== "string") return;
    const file = path.split(/[\\/]/).pop() ?? path;
    const name = file.replace(/\.(exe|lnk|app|appimage|desktop|url)$/i, "");
    items.push({ name, path });
    saveLauncher(items);
    renderLauncher();
  };
}

// ---------- Utilitaires ----------

async function renderTools() {
  const tools = await invoke<{ id: string; label: string }[]>("list_system_tools");
  $page().innerHTML = header("Utilitaires", "Accès rapide aux outils du système") + `
    <div class="tool-grid">
      ${tools.map((t) => `<button class="tool" data-tool="${t.id}">${esc(t.label)}</button>`).join("")}
    </div>`;
  document.querySelectorAll<HTMLElement>("[data-tool]").forEach((el) => {
    el.onclick = async () => {
      try { await invoke("open_system_tool", { id: el.dataset.tool }); } catch (e) { toast(String(e), true); }
    };
  });
}

// ---------- Pages à venir ----------

function comingSoon(title: string, subtitle: string, features: string[]) {
  return () => {
    $page().innerHTML = header(title, subtitle) + `
      <section class="panel soon">
        <span class="badge">Bientôt</span>
        <ul>${features.map((f) => `<li>${f}</li>`).join("")}</ul>
      </section>`;
  };
}

// ---------- Navigation ----------

const PAGES: { id: string; label: string; icon: string; render: () => void }[] = [
  { id: "dashboard", label: "Tableau de bord", icon: "◎", render: renderDashboard },
  { id: "cleaner", label: "Nettoyage", icon: "✦", render: renderCleaner },
  { id: "drivers", label: "Pilotes", icon: "⚙", render: comingSoon("Pilotes", "Garde tes pilotes à jour", [
    "Liste des pilotes installés et de leur version",
    "Recherche des mises à jour via Windows Update",
    "Sauvegarde et restauration des pilotes",
  ]) },
  { id: "optimize", label: "Optimisation", icon: "⚡", render: comingSoon("Optimisation", "Rends ton PC plus rapide", [
    "Gestion des programmes au démarrage",
    "Plans d'alimentation (performances / économie)",
    "Désactivation des services et de la télémétrie inutiles",
  ]) },
  { id: "launcher", label: "Lanceur", icon: "▶", render: renderLauncher },
  { id: "tools", label: "Utilitaires", icon: "☰", render: renderTools },
];

function navigate(id: string) {
  const page = PAGES.find((p) => p.id === id) ?? PAGES[0];
  document.querySelectorAll("#nav button").forEach((b) =>
    b.classList.toggle("active", (b as HTMLElement).dataset.page === page.id),
  );
  page.render();
}

window.addEventListener("DOMContentLoaded", () => {
  const nav = document.getElementById("nav")!;
  nav.innerHTML = PAGES.map((p) =>
    `<button data-page="${p.id}"><span class="icon">${p.icon}</span>${p.label}</button>`).join("");
  nav.querySelectorAll<HTMLElement>("button").forEach((b) => (b.onclick = () => navigate(b.dataset.page!)));
  navigate("dashboard");
});
