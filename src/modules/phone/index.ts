import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every, fmtBytes, meter, pageHeader } from "../../core/ui";

interface Device {
  id: string; state: string; model: string; battery: number | null; charging: boolean;
  storage_used: number | null; storage_total: number | null;
}
interface Status { adb: boolean; scrcpy: boolean; devices: Device[] }

const STATE_HELP: Record<string, string> = {
  unauthorized: "Accepte la demande « Autoriser le débogage USB » sur le téléphone.",
  offline: "Le téléphone ne répond pas : débranche-le et rebranche-le.",
};

function deviceCard(d: Device, compact: boolean): string {
  if (d.state !== "device") {
    return `<div class="phone-card"><b>${esc(d.id)}</b><p class="sub">${esc(STATE_HELP[d.state] ?? d.state)}</p></div>`;
  }
  const storage = d.storage_total && d.storage_used != null
    ? `<div class="stat-line"><span>Stockage</span><b>${fmtBytes(d.storage_used)} / ${fmtBytes(d.storage_total)}</b></div>${meter((d.storage_used / d.storage_total) * 100)}` : "";
  return `<div class="phone-card">
    <div class="row"><b>📱 ${esc(d.model || d.id)}</b>${d.battery != null ? `<span>${d.charging ? "⚡" : "🔋"} ${d.battery} %</span>` : ""}</div>
    ${compact ? "" : storage}
    <button class="btn small mt" data-mirror="${esc(d.id)}">🖥 Afficher et contrôler l'écran</button>
  </div>`;
}

function setupHtml(s: Status): string {
  return `<section class="panel"><h2>Première connexion</h2>
    <ol class="steps">
      <li>${s.adb ? "✅" : "⬜"} Installe <b>Android Platform Tools</b> (ADB) et <b>scrcpy</b>${s.scrcpy ? " ✅" : ""}.
        Le plus simple sur Windows : <code>winget install Genymobile.scrcpy</code> (installe les deux), puis redémarre EssentialsApp.</li>
      <li>Sur le téléphone : Paramètres → À propos → appuie 7 fois sur « Numéro de build » pour activer les options développeur.</li>
      <li>Options développeur → active <b>Débogage USB</b>, branche le téléphone et accepte l'autorisation.</li>
    </ol>
    <div class="row"><button class="chip" id="scrcpy-link">Page de scrcpy</button><span class="grow"></span></div>
    <p class="sub">Seuls les téléphones Android sont pris en charge : l'iPhone ne permet pas ce type de contrôle.</p></section>`;
}

function bind(el: HTMLElement, ctx: ModuleContext) {
  el.querySelectorAll<HTMLElement>("[data-mirror]").forEach((b) => {
    b.onclick = () => {
      const off = (el.querySelector("#screen-off") as HTMLInputElement | null)?.checked ?? false;
      ctx.invoke("phone_mirror", { id: b.dataset.mirror, turnScreenOff: off }).catch((e) => ctx.toast(String(e), true));
    };
  });
  el.querySelector<HTMLElement>("#scrcpy-link")?.addEventListener("click", () =>
    ctx.invoke("open_url", { url: "https://github.com/Genymobile/scrcpy" }));
}

function full(el: HTMLElement, ctx: ModuleContext) {
  let last = "";
  const draw = async () => {
    const s = await ctx.invoke<Status>("phone_status");
    const key = JSON.stringify(s);
    if (key === last) return;
    last = key;
    el.innerHTML =
      pageHeader("Téléphone", "Ton téléphone Android sur ton PC : écran, contrôle, batterie et stockage",
        `<label class="check"><input type="checkbox" id="screen-off" /> Éteindre l'écran du téléphone pendant le contrôle</label>`) +
      (s.devices.length
        ? `<div class="phone-grid">${s.devices.map((d) => deviceCard(d, false)).join("")}</div>
           <p class="sub mt">Dans la fenêtre du téléphone : clic = toucher, clic droit = retour, glisser un fichier = l'envoyer sur le téléphone.</p>`
        : `<p class="note">${s.adb ? "Aucun téléphone détecté. Branche-le en USB avec le débogage USB activé." : "Les outils ADB et scrcpy ne sont pas encore installés."}</p>`) +
      (!s.adb || !s.scrcpy || !s.devices.length ? setupHtml(s) : "") +
      `<section class="panel"><h2>Sans fil</h2>
        <p class="sub">Android 11 ou plus : Options développeur → Débogage sans fil → associe le téléphone une fois en USB, puis entre son adresse.</p>
        <form class="row" id="wifi"><input class="input grow" name="addr" placeholder="192.168.1.20:5555" /><button class="btn">Connecter</button></form></section>`;
    bind(el, ctx);
    el.querySelector<HTMLFormElement>("#wifi")!.onsubmit = async (e) => {
      e.preventDefault();
      const address = ((e.currentTarget as HTMLFormElement).elements.namedItem("addr") as HTMLInputElement).value.trim();
      try {
        ctx.toast(await ctx.invoke<string>("phone_connect", { address }));
        last = "";
        draw();
      } catch (err) {
        ctx.toast(String(err), true);
      }
    };
  };
  return every(5000, draw);
}

const module: EssentialsModule = {
  id: "phone",
  name: "Téléphone",
  description: "Affiche et contrôle ton téléphone Android depuis le PC (scrcpy), avec batterie et stockage. USB ou Wi-Fi.",
  icon: "📱",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["telephone"],
  category: "appareils",
  permissions: ["devices", "apps.launch"],
  full,
  widgets: {
    small: (el, ctx) =>
      every(10_000, async () => {
        const s = await ctx.invoke<Status>("phone_status");
        const d = s.devices.find((x) => x.state === "device");
        el.innerHTML = d
          ? `<div class="big-number">${d.charging ? "⚡" : "🔋"}${d.battery ?? "?"} %</div><div class="sub ellipsis">${esc(d.model)}</div>`
          : `<p class="muted">Aucun téléphone branché</p>`;
      }),
    medium: (el, ctx) =>
      every(10_000, async () => {
        const s = await ctx.invoke<Status>("phone_status");
        el.innerHTML = s.devices.length ? s.devices.map((d) => deviceCard(d, false)).join("") : `<p class="muted">Aucun téléphone branché</p>`;
        bind(el, ctx);
      }),
  },
};

export default module;
