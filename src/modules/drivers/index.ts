import { open } from "@tauri-apps/plugin-dialog";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, fmtBytes, modal, pageHeader } from "../../core/ui";
import "./style.css";

interface Driver {
  name: string; version: string; date: string; manufacturer: string; provider: string;
  class: string; device_id: string; error_code: number;
}
interface DriverUpdate { id: string; title: string; model: string; manufacturer: string; class: string; date: string; size: number }
interface InstallResult { installed: number; failed: number; reboot: boolean }

type Status = "ok" | "old" | "problem" | "off" | "update" | "windows";

/** Catégories affichées, dans l'ordre. Les classes Windows non listées vont dans « Autres ». */
const CATEGORIES: { id: string; label: string; icon: string; classes: string[] }[] = [
  { id: "gpu", label: "Carte graphique", icon: "🎮", classes: ["display"] },
  { id: "sound", label: "Son", icon: "🔊", classes: ["media"] },
  { id: "net", label: "Réseau et Wi-Fi", icon: "📶", classes: ["net"] },
  { id: "bt", label: "Bluetooth", icon: "🔷", classes: ["bluetooth"] },
  { id: "chipset", label: "Chipset et carte mère", icon: "🧩", classes: ["system", "processor", "firmware"] },
  { id: "usb", label: "USB", icon: "🔌", classes: ["usb", "usbdevice"] },
  { id: "storage", label: "Stockage", icon: "💽", classes: ["hdc", "scsiadapter", "diskdrive", "cdrom"] },
  { id: "input", label: "Clavier, souris et manettes", icon: "🖱️", classes: ["keyboard", "mouse", "hidclass", "xnacomposite"] },
  { id: "camera", label: "Caméras", icon: "📷", classes: ["camera", "image"] },
  { id: "print", label: "Imprimantes", icon: "🖨️", classes: ["printer"] },
  { id: "monitor", label: "Écrans", icon: "🖥️", classes: ["monitor"] },
  { id: "other", label: "Autres périphériques", icon: "📦", classes: [] },
];
/** Entrées techniques sans intérêt pour l'utilisateur (sauf si elles sont en erreur). */
const HIDDEN = ["softwaredevice", "volume", "volumesnapshot", "legacydriver", "computer", "softwarecomponent", "audioendpoint", "printqueue", "swd"];

const ERRORS: Record<number, string> = {
  1: "Mal configuré", 3: "Pilote endommagé", 10: "Ne démarre pas", 12: "Conflit de ressources", 14: "Redémarre le PC",
  18: "À réinstaller", 19: "Configuration abîmée", 21: "En cours de retrait", 24: "Absent ou mal installé",
  28: "Pilote manquant", 31: "Ne fonctionne pas", 32: "Service désactivé", 37: "Le pilote a échoué", 39: "Pilote endommagé ou manquant",
  43: "Arrêté par Windows (problème signalé)", 48: "Pilote bloqué (incompatible)", 52: "Signature du pilote refusée",
};

const years = (d: string) => (d ? (Date.now() - new Date(d).getTime()) / (365.25 * 86400e3) : 0);
const fmtDate = (d: string) => (d ? new Date(d).toLocaleDateString("fr-FR", { year: "numeric", month: "short", day: "numeric" }) : "—");
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function categoryOf(d: Driver) {
  const c = d.class.toLowerCase();
  return CATEGORIES.find((x) => x.classes.includes(c)) ?? CATEGORIES[CATEGORIES.length - 1];
}

function vendorOf(d: Driver): "nvidia" | "amd" | "intel" | null {
  const s = `${d.name} ${d.manufacturer}`.toLowerCase();
  if (s.includes("nvidia")) return "nvidia";
  if (s.includes("amd") || s.includes("radeon") || s.includes("advanced micro")) return "amd";
  if (s.includes("intel")) return "intel";
  return null;
}

const VENDORS = {
  nvidia: { name: "NVIDIA", tool: "NVIDIA App", text: "Pilotes Game Ready et réglages des jeux." },
  amd: { name: "AMD", tool: "AMD Software: Adrenalin", text: "Pilotes Radeon et réglages des jeux." },
  intel: { name: "Intel", tool: "Intel Driver & Support Assistant", text: "Détecte et installe les pilotes Intel." },
};

function statusOf(d: Driver, updates: DriverUpdate[]): { s: Status; label: string; why: string } {
  if (d.error_code === 22) return { s: "off", label: "Désactivé", why: "Ce périphérique est désactivé dans Windows." };
  if (d.error_code && d.error_code !== 45) {
    return { s: "problem", label: "Problème", why: `${ERRORS[d.error_code] ?? "Erreur"} (code ${d.error_code})` };
  }
  const n = norm(d.name);
  if (n && updates.some((u) => norm(u.model) === n || (u.model && norm(u.title).includes(n)))) {
    return { s: "update", label: "Mise à jour dispo", why: "Windows Update propose une version plus récente." };
  }
  if (/microsoft/i.test(d.provider)) return { s: "windows", label: "Pilote Windows", why: "Pilote fourni et mis à jour par Windows." };
  if (years(d.date) > 2) return { s: "old", label: "Ancien", why: `Pilote de plus de 2 ans (${fmtDate(d.date)}).` };
  return { s: "ok", label: "À jour", why: "Pilote récent." };
}

/** Petite fenêtre de confirmation (Oui / Annuler). */
function confirmBox(title: string, html: string, ok: string): Promise<boolean> {
  return new Promise((resolve) => {
    const m = modal(title, `${html}<div class="dr-modal-actions"><button class="btn secondary" data-no>Annuler</button><button class="btn" data-yes>${esc(ok)}</button></div>`);
    let done = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      m.close();
      resolve(v);
    };
    m.el.querySelector<HTMLElement>("[data-yes]")!.onclick = () => finish(true);
    m.el.querySelector<HTMLElement>("[data-no]")!.onclick = () => finish(false);
    // Fermeture par la croix ou le fond : la fenêtre disparaît du document.
    const obs = new MutationObserver(() => {
      if (!m.el.isConnected) {
        obs.disconnect();
        finish(false);
      }
    });
    obs.observe(document.body, { childList: true });
  });
}

async function full(el: HTMLElement, ctx: ModuleContext) {
  let list: Driver[] = [];
  let updates: DriverUpdate[] = [];
  let searched = false;
  let busy = false;
  const openCats = new Set<string>(ctx.storage.get<string[]>("open", ["gpu", "sound", "net", "bt"]));

  el.innerHTML =
    pageHeader(
      "Pilotes",
      "Les pilotes font le lien entre Windows et ton matériel. Ici tu vois leur état et tu les mets à jour.",
      `<button class="btn secondary small" id="dr-restore">🛟 Créer un point de restauration</button>
       <button class="btn secondary small" id="dr-backup">💾 Sauvegarder les pilotes</button>`,
    ) +
    `<section class="panel dr-hero" id="dr-hero"></section>
     <div id="dr-gpu"></div>
     <div id="dr-updates"></div>
     <div id="dr-list"><div class="loading">Lecture des pilotes… (quelques secondes)</div></div>`;
  const hero = el.querySelector<HTMLElement>("#dr-hero")!;
  const gpuBox = el.querySelector<HTMLElement>("#dr-gpu")!;
  const updBox = el.querySelector<HTMLElement>("#dr-updates")!;
  const listBox = el.querySelector<HTMLElement>("#dr-list")!;

  const restorePoint = async (): Promise<boolean> => {
    ctx.toast("Accepte la demande d'autorisation de Windows…");
    try {
      const r = await ctx.invoke<string>("drivers_restore_point");
      ctx.toast(
        r === "limit" ? "Windows a déjà créé un point de restauration aujourd'hui : il sert aussi de sécurité."
          : r === "enabled" ? "Protection du système activée et point de restauration créé"
          : "Point de restauration créé",
      );
      return true;
    } catch (e) {
      ctx.toast(String(e), true);
      return false;
    }
  };

  el.querySelector<HTMLElement>("#dr-restore")!.onclick = async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    b.disabled = true;
    await restorePoint();
    b.disabled = false;
  };
  el.querySelector<HTMLElement>("#dr-backup")!.onclick = async () => {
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

  // ---- En-tête : résumé + gros bouton
  const visible = () => list.filter((d) => !HIDDEN.includes(d.class.toLowerCase()) || (d.error_code && d.error_code !== 45));
  const drawHero = () => {
    const v = visible();
    const st = v.map((d) => statusOf(d, updates).s);
    const count = (s: Status) => st.filter((x) => x === s).length;
    hero.innerHTML = `
      <button class="dr-big ${busy ? "busy" : ""}" id="dr-search" ${busy ? "disabled" : ""}>
        <span class="dr-big-ico">${busy ? `<span class="dr-spin"></span>` : "🔄"}</span>
        <b>${busy ? "Recherche…" : "Rechercher les mises à jour"}</b>
      </button>
      <div class="grow">
        ${list.length ? `<div class="dr-stats">
          <div><b>${v.length}</b><span>périphériques</span></div>
          <div class="ok"><b>${count("ok") + count("windows")}</b><span>à jour</span></div>
          <div class="upd"><b>${searched ? count("update") : "?"}</b><span>mises à jour</span></div>
          <div class="old"><b>${count("old")}</b><span>anciens (> 2 ans)</span></div>
          <div class="bad"><b>${count("problem")}</b><span>problèmes</span></div>
        </div>` : ""}
        <p class="muted dr-hint">${busy ? "On interroge Windows Update. Ça peut prendre une ou deux minutes…"
          : searched ? "Recherche faite sur Windows Update, la source la plus sûre pour les pilotes."
          : "La recherche passe par Windows Update : uniquement des pilotes officiels et signés."}</p>
      </div>`;
    hero.querySelector<HTMLElement>("#dr-search")!.onclick = search;
  };

  // ---- Carte graphique : outils officiels
  const drawGpu = () => {
    const vendors = [...new Set(list.filter((d) => d.class.toLowerCase() === "display").map(vendorOf).filter((v): v is "nvidia" | "amd" | "intel" => !!v))];
    if (!vendors.length) {
      gpuBox.innerHTML = "";
      return;
    }
    gpuBox.innerHTML = `<section class="panel"><h2>🎮 Carte graphique : le plus récent vient du fabricant</h2>
      <p class="sub">Windows Update propose des pilotes stables mais parfois en retard. Pour les jeux, l'outil officiel donne la dernière version.</p>
      <div class="dr-vendors">${vendors.map((v) => `<div class="dr-vendor ${v}">
        <div class="dr-vlogo">${VENDORS[v].name}</div>
        <div class="grow"><strong>${esc(VENDORS[v].tool)}</strong><div class="sub">${esc(VENDORS[v].text)}</div></div>
        <button class="btn small" data-vendor="${v}">Ouvrir la page officielle</button></div>`).join("")}</div></section>`;
    gpuBox.querySelectorAll<HTMLElement>("[data-vendor]").forEach((b) => {
      b.onclick = () => ctx.invoke("drivers_open_vendor", { vendor: b.dataset.vendor }).catch((e) => ctx.toast(String(e), true));
    });
  };

  // ---- Mises à jour trouvées
  const install = async (ids: string[], btn: HTMLButtonElement) => {
    const withRestore = el.querySelector<HTMLInputElement>("#dr-rp")?.checked ?? true;
    ctx.storage.set("restore", withRestore);
    const ok = await confirmBox(
      "Installer les pilotes",
      `<p>${ids.length > 1 ? `${ids.length} pilotes vont être téléchargés et installés` : "Le pilote va être téléchargé et installé"} par Windows Update.</p>
       <p class="sub">Windows va te demander l'autorisation (administrateur)${withRestore ? ", d'abord pour le point de restauration, puis pour l'installation" : ""}.
       L'écran peut clignoter quelques secondes. Ne débranche pas le PC.</p>`,
      "Installer",
    );
    if (!ok) return;
    const label = btn.textContent;
    el.querySelectorAll<HTMLButtonElement>("[data-install], #dr-all").forEach((b) => (b.disabled = true));
    try {
      if (withRestore) {
        btn.textContent = "Point de restauration…";
        if (!(await restorePoint())) {
          const go = await confirmBox("Continuer ?", `<p>Le point de restauration n'a pas pu être créé. Installer quand même ?</p>`, "Installer quand même");
          if (!go) return;
        }
      }
      btn.innerHTML = `<span class="dr-spin"></span> Installation…`;
      const r = await ctx.invoke<InstallResult>("drivers_install_updates", { ids });
      ctx.toast(
        `${r.installed} pilote${r.installed > 1 ? "s" : ""} installé${r.installed > 1 ? "s" : ""}` +
          (r.failed ? `, ${r.failed} en échec` : "") + (r.reboot ? ". Redémarre le PC pour terminer." : ""),
        r.installed === 0 && r.failed > 0,
      );
      if (r.installed) {
        updates = updates.filter((u) => !ids.includes(u.id));
        list = await ctx.invoke<Driver[]>("drivers_list").catch(() => list);
      }
    } catch (e) {
      ctx.toast(String(e), true);
    } finally {
      btn.textContent = label;
      drawAll();
    }
  };

  const drawUpdates = () => {
    if (!searched) {
      updBox.innerHTML = "";
      return;
    }
    if (!updates.length) {
      updBox.innerHTML = `<section class="panel dr-none"><span class="dr-check">✓</span><div><strong>Aucune mise à jour de pilote sur Windows Update.</strong>
        <div class="sub">Tes pilotes sont à jour d'après Windows. Pour la carte graphique, regarde aussi l'outil du fabricant ci-dessus.</div></div></section>`;
      return;
    }
    const rp = ctx.storage.get("restore", true);
    updBox.innerHTML = `<section class="panel dr-upd">
      <div class="row"><h2>⬆️ ${updates.length} mise${updates.length > 1 ? "s" : ""} à jour disponible${updates.length > 1 ? "s" : ""}</h2>
        <button class="btn" id="dr-all">Tout mettre à jour</button></div>
      <label class="check"><input type="checkbox" id="dr-rp" ${rp ? "checked" : ""}/> Créer d'abord un point de restauration (conseillé : permet de revenir en arrière)</label>
      ${updates.map((u) => `<div class="dr-urow">
        <span class="dr-uico">${categoryOf({ class: u.class } as Driver).icon}</span>
        <div class="grow"><strong>${esc(u.model || u.title)}</strong>
          <div class="sub">${esc(u.manufacturer)}${u.date ? ` · version du ${fmtDate(u.date)}` : ""}${u.size ? ` · ${fmtBytes(u.size)}` : ""}</div></div>
        <button class="btn small secondary" data-install="${esc(u.id)}">Installer</button></div>`).join("")}
    </section>`;
    updBox.querySelector<HTMLButtonElement>("#dr-all")!.onclick = (e) => install(updates.map((u) => u.id), e.currentTarget as HTMLButtonElement);
    updBox.querySelectorAll<HTMLButtonElement>("[data-install]").forEach((b) => {
      b.onclick = () => install([b.dataset.install!], b);
    });
  };

  // ---- Liste par catégorie
  const drawList = () => {
    const v = visible();
    const rank: Record<Status, number> = { problem: 0, update: 1, old: 2, off: 3, ok: 4, windows: 5 };
    listBox.innerHTML = CATEGORIES.map((c) => {
      const items = v.filter((d) => categoryOf(d) === c).map((d) => ({ d, st: statusOf(d, updates) }))
        .sort((a, b) => rank[a.st.s] - rank[b.st.s] || a.d.name.localeCompare(b.d.name));
      if (!items.length) return "";
      const worst = items[0].st;
      const isOpen = openCats.has(c.id) || worst.s === "problem";
      return `<section class="panel dr-cat ${isOpen ? "open" : ""}" data-cat="${c.id}">
        <button class="dr-cat-head">
          <span class="dr-cat-ico">${c.icon}</span><h2>${c.label}</h2><span class="sub">${items.length}</span>
          <span class="grow"></span>
          ${worst.s === "problem" || worst.s === "update" || worst.s === "old" ? `<span class="dr-badge ${worst.s}">${worst.label}</span>` : `<span class="dr-badge ok">Tout va bien</span>`}
          <span class="dr-chev">▸</span>
        </button>
        ${isOpen ? `<div class="dr-items">${items.map(({ d, st }) => `<div class="dr-item" title="${esc(st.why)}">
          <div class="grow"><strong>${esc(d.name)}</strong>
            <div class="sub">${esc(d.manufacturer || d.provider || "Fabricant inconnu")}${d.version ? ` · version ${esc(d.version)}` : ""} · ${fmtDate(d.date)}</div>
            ${st.s === "problem" ? `<div class="sub dr-why">${esc(st.why)}</div>` : ""}</div>
          <span class="dr-badge ${st.s}">${st.label}</span></div>`).join("")}</div>` : ""}
      </section>`;
    }).join("");
    listBox.querySelectorAll<HTMLElement>(".dr-cat").forEach((sec) => {
      sec.querySelector<HTMLElement>(".dr-cat-head")!.onclick = () => {
        const id = sec.dataset.cat!;
        if (sec.classList.contains("open")) openCats.delete(id); else openCats.add(id);
        ctx.storage.set("open", [...openCats]);
        if (sec.classList.contains("open")) {
          // Une catégorie en erreur reste ouverte d'office : on la ferme quand même à la demande.
          sec.classList.remove("open");
          sec.querySelector(".dr-items")?.remove();
        } else drawList();
      };
    });
  };

  const drawAll = () => {
    drawHero();
    drawGpu();
    drawUpdates();
    drawList();
  };

  const search = async () => {
    if (busy) return;
    busy = true;
    drawHero();
    try {
      updates = await ctx.invoke<DriverUpdate[]>("drivers_check_updates");
      searched = true;
    } catch (e) {
      ctx.toast(String(e), true);
    }
    busy = false;
    drawAll();
  };

  drawHero();
  try {
    list = await ctx.invoke<Driver[]>("drivers_list");
  } catch (e) {
    listBox.innerHTML = `<p class="error">${esc(String(e))}</p>`;
    return;
  }
  drawAll();
}

const module: EssentialsModule = {
  id: "drivers",
  name: "Pilotes",
  description: "État des pilotes par catégorie, mises à jour via Windows Update, point de restauration et outils officiels NVIDIA / AMD / Intel.",
  icon: "🧩",
  version: "2.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  platforms: ["windows"],
  permissions: ["system.optimize"],
  full,
};

export default module;
