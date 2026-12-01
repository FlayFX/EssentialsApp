import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, every, modal, pageHeader } from "../../core/ui";
import "./style.css";

/** Un service suivi. `statuspage` : page d'état officielle au format Statuspage (si elle existe). */
interface Service { id: string; name: string; domain: string; url: string; cat: string; statuspage?: string; statusUrl?: string }
interface Incident { name: string; status: string; impact: string; updated_at: string; url: string; body: string }
interface Status {
  id: string; source: "official" | "probe"; status: "ok" | "degraded" | "down" | "unknown"; description: string;
  ms: number | null; reachable: boolean; http: number | null; incidents: Incident[]; components: string[];
}
interface Point { t: number; ms: number | null; s: Status["status"] }

const SERVICES: Service[] = [
  { id: "discord", name: "Discord", domain: "discord.com", url: "https://discord.com", cat: "Réseaux sociaux", statuspage: "discordstatus.com" },
  { id: "youtube", name: "YouTube", domain: "youtube.com", url: "https://www.youtube.com", cat: "Vidéo & musique" },
  { id: "google", name: "Google", domain: "google.com", url: "https://www.google.com", cat: "Outils" },
  { id: "gmail", name: "Gmail", domain: "mail.google.com", url: "https://mail.google.com", cat: "Outils", statusUrl: "https://www.google.com/appsstatus/dashboard/" },
  { id: "instagram", name: "Instagram", domain: "instagram.com", url: "https://www.instagram.com", cat: "Réseaux sociaux", statusUrl: "https://metastatus.com" },
  { id: "tiktok", name: "TikTok", domain: "tiktok.com", url: "https://www.tiktok.com", cat: "Réseaux sociaux" },
  { id: "whatsapp", name: "WhatsApp", domain: "whatsapp.com", url: "https://web.whatsapp.com", cat: "Réseaux sociaux", statusUrl: "https://metastatus.com" },
  { id: "facebook", name: "Facebook", domain: "facebook.com", url: "https://www.facebook.com", cat: "Réseaux sociaux", statusUrl: "https://metastatus.com" },
  { id: "x", name: "X (Twitter)", domain: "x.com", url: "https://x.com", cat: "Réseaux sociaux" },
  { id: "snapchat", name: "Snapchat", domain: "snapchat.com", url: "https://www.snapchat.com", cat: "Réseaux sociaux" },
  { id: "reddit", name: "Reddit", domain: "reddit.com", url: "https://www.reddit.com", cat: "Réseaux sociaux", statuspage: "www.redditstatus.com" },
  { id: "netflix", name: "Netflix", domain: "netflix.com", url: "https://www.netflix.com", cat: "Vidéo & musique", statusUrl: "https://help.netflix.com/fr/is-netflix-down" },
  { id: "spotify", name: "Spotify", domain: "spotify.com", url: "https://open.spotify.com", cat: "Vidéo & musique" },
  { id: "twitch", name: "Twitch", domain: "twitch.tv", url: "https://www.twitch.tv", cat: "Vidéo & musique" },
  { id: "primevideo", name: "Prime Video", domain: "primevideo.com", url: "https://www.primevideo.com", cat: "Vidéo & musique" },
  { id: "disney", name: "Disney+", domain: "disneyplus.com", url: "https://www.disneyplus.com", cat: "Vidéo & musique" },
  { id: "steam", name: "Steam", domain: "steampowered.com", url: "https://store.steampowered.com", cat: "Jeux" },
  { id: "epic", name: "Epic Games", domain: "epicgames.com", url: "https://store.epicgames.com", cat: "Jeux", statuspage: "status.epicgames.com" },
  { id: "riot", name: "Riot (LoL, Valorant)", domain: "riotgames.com", url: "https://www.riotgames.com", cat: "Jeux", statusUrl: "https://status.riotgames.com" },
  { id: "psn", name: "PlayStation Network", domain: "playstation.com", url: "https://www.playstation.com", cat: "Jeux", statusUrl: "https://status.playstation.com" },
  { id: "xbox", name: "Xbox Live", domain: "xbox.com", url: "https://www.xbox.com", cat: "Jeux", statusUrl: "https://support.xbox.com/fr-FR/xbox-live-status" },
  { id: "roblox", name: "Roblox", domain: "roblox.com", url: "https://www.roblox.com", cat: "Jeux", statuspage: "status.roblox.com" },
  { id: "microsoft365", name: "Microsoft 365 / Outlook", domain: "outlook.com", url: "https://outlook.live.com", cat: "Outils", statusUrl: "https://portal.office.com/servicestatus" },
  { id: "amazon", name: "Amazon", domain: "amazon.fr", url: "https://www.amazon.fr", cat: "Achats" },
  { id: "leboncoin", name: "Leboncoin", domain: "leboncoin.fr", url: "https://www.leboncoin.fr", cat: "Achats" },
  { id: "vinted", name: "Vinted", domain: "vinted.fr", url: "https://www.vinted.fr", cat: "Achats" },
  { id: "chatgpt", name: "ChatGPT", domain: "chatgpt.com", url: "https://chatgpt.com", cat: "IA", statuspage: "status.openai.com" },
  { id: "claude", name: "Claude", domain: "claude.ai", url: "https://claude.ai", cat: "IA", statuspage: "status.claude.com" },
  { id: "github", name: "GitHub", domain: "github.com", url: "https://github.com", cat: "Outils", statuspage: "www.githubstatus.com" },
  { id: "cloudflare", name: "Cloudflare", domain: "cloudflare.com", url: "https://www.cloudflare.com", cat: "Outils", statuspage: "www.cloudflarestatus.com" },
  { id: "zoom", name: "Zoom", domain: "zoom.us", url: "https://zoom.us", cat: "Outils", statuspage: "status.zoom.us" },
  { id: "orange", name: "Orange", domain: "orange.fr", url: "https://www.orange.fr", cat: "Opérateurs" },
  { id: "sfr", name: "SFR", domain: "sfr.fr", url: "https://www.sfr.fr", cat: "Opérateurs" },
  { id: "free", name: "Free", domain: "free.fr", url: "https://www.free.fr", cat: "Opérateurs" },
  { id: "bouygues", name: "Bouygues Telecom", domain: "bouyguestelecom.fr", url: "https://www.bouyguestelecom.fr", cat: "Opérateurs" },
];

const LABEL: Record<Status["status"], string> = { ok: "Opérationnel", degraded: "Perturbé", down: "En panne", unknown: "Inconnu" };
const REFRESH = 2 * 60_000;
const KEEP = 30;

// ---------- État partagé entre la page et les widgets ----------
const state = { results: new Map<string, Status>(), at: 0, loading: false };
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function hist(ctx: ModuleContext): Record<string, Point[]> {
  return ctx.storage.get<Record<string, Point[]>>("history", {});
}

async function refresh(ctx: ModuleContext) {
  if (state.loading) return;
  state.loading = true;
  subs.forEach((f) => f());
  try {
    const res = await ctx.invoke<Status[]>("services_status", {
      checks: SERVICES.map((s) => ({ id: s.id, statuspage: s.statuspage ?? null, url: s.url })),
    });
    const h = hist(ctx);
    const t = Date.now();
    for (const r of res) {
      state.results.set(r.id, r);
      h[r.id] = [...(h[r.id] ?? []), { t, ms: r.ms, s: r.status }].slice(-KEEP);
    }
    ctx.storage.set("history", h);
    state.at = t;
  } catch (e) {
    ctx.toast(String(e), true);
  }
  state.loading = false;
  subs.forEach((f) => f());
}

/** Abonne une vue ; la vérification tourne tant qu'au moins une vue est affichée. */
function subscribe(ctx: ModuleContext, fn: () => void): () => void {
  subs.add(fn);
  if (!timer) timer = setInterval(() => refresh(ctx), REFRESH);
  if (Date.now() - state.at > REFRESH) refresh(ctx);
  return () => {
    subs.delete(fn);
    if (!subs.size && timer) (clearInterval(timer), (timer = null));
  };
}

/** Toute la connexion semble coupée (aucun site ne répond) : pas la faute des services. */
const offline = () => state.results.size > 5 && [...state.results.values()].every((r) => !r.reachable);

function effective(r: Status | undefined): Status["status"] {
  if (!r) return "unknown";
  if (offline() && r.source === "probe") return "unknown";
  return r.status;
}

// ---------- Mise en forme ----------
function logo(s: Service, size = 32): string {
  return `<span class="ss-logo" style="width:${size}px;height:${size}px"><img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(s.domain)}&sz=64" alt="" loading="lazy"
    onerror="this.remove()"><b>${esc(s.name[0])}</b></span>`;
}

function sparkline(points: Point[]): string {
  if (!points.length) return `<svg class="ss-spark" viewBox="0 0 120 28"></svg>`;
  const W = 120, H = 28;
  const ms = points.map((p) => p.ms ?? 0);
  const max = Math.max(300, ...ms);
  const step = W / (KEEP - 1);
  const off = (KEEP - points.length) * step;
  const line = points.map((p, i) => `${i ? "L" : "M"}${(off + i * step).toFixed(1)},${(H - 3 - ((p.ms ?? max) / max) * (H - 8)).toFixed(1)}`).join("");
  const bars = points
    .map((p, i) => (p.s === "ok" ? "" : `<rect x="${(off + i * step - step / 2).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="${H}" class="ss-bad ${p.s}"/>`))
    .join("");
  return `<svg class="ss-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${bars}<path d="${line}"/></svg>`;
}

const fmtAgo = (t: number) => {
  if (!t) return "jamais";
  const s = Math.round((Date.now() - t) / 1000);
  return s < 60 ? "à l'instant" : s < 3600 ? `il y a ${Math.round(s / 60)} min` : `il y a ${Math.round(s / 3600)} h`;
};
const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const INCIDENT_STATUS: Record<string, string> = { investigating: "Analyse en cours", identified: "Cause trouvée", monitoring: "Sous surveillance", resolved: "Résolu", scheduled: "Prévu", in_progress: "En cours" };

function detail(ctx: ModuleContext, s: Service) {
  const r = state.results.get(s.id);
  const st = effective(r);
  const points = hist(ctx)[s.id] ?? [];
  const official = s.statuspage ? `https://${s.statuspage}` : s.statusUrl;
  const valid = points.filter((p) => p.ms != null).map((p) => p.ms!);
  const avg = valid.length ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : null;
  modal(
    s.name,
    `<div class="ss-detail">
      <div class="ss-detail-top">${logo(s, 44)}<div class="grow"><div class="ss-pill ${st}">${LABEL[st]}</div>
        <p class="sub">${r ? esc(r.description) : "Pas encore vérifié."}</p></div></div>
      <div class="ss-source ${r?.source ?? "probe"}">${
        r?.source === "official"
          ? `✅ État lu sur la <b>page officielle</b> de ${esc(s.name)} (${esc(s.statuspage ?? "")}).`
          : `📡 ${esc(s.name)} n'a pas de page d'état lisible : on teste son site <b>depuis ton PC</b>. Si ça bloque ici mais pas ailleurs, le souci vient peut-être de ta connexion.`
      }</div>
      ${r?.source === "official" && !r.reachable && !offline() ? `<p class="ss-warn">⚠️ Le service se dit opérationnel, mais son site ne répond pas depuis ton PC.</p>` : ""}
      <div class="ss-facts">
        <div><span class="sub">Temps de réponse</span><b>${r?.ms != null ? `${r.ms} ms` : "–"}</b></div>
        <div><span class="sub">Moyenne récente</span><b>${avg != null ? `${avg} ms` : "–"}</b></div>
        <div><span class="sub">Vérifié</span><b>${fmtAgo(state.at)}</b></div>
      </div>
      <div class="ss-detail-spark">${sparkline(points)}<span class="sub">${points.length > 1 ? `Temps de réponse sur les ${points.length} derniers relevés (zones colorées : problème)` : "L'historique se remplit à chaque vérification (toutes les 2 min)."}</span></div>
      ${r?.components.length ? `<h3>Parties touchées</h3><div class="chips">${r.components.map((c) => `<span class="mini-chip">${esc(c)}</span>`).join("")}</div>` : ""}
      ${
        r?.source === "official"
          ? `<h3>Incidents en cours</h3>${
              r.incidents.length
                ? r.incidents
                    .map((i) => `<div class="ss-incident ${esc(i.impact)}"><div class="row"><b>${esc(i.name)}</b><span class="sub">${esc(INCIDENT_STATUS[i.status] ?? i.status)}</span></div>
                      ${i.body ? `<p>${esc(i.body)}</p>` : ""}<span class="sub">Mis à jour ${esc(fmtDate(i.updated_at))}</span></div>`)
                    .join("")
                : `<p class="sub">Aucun incident signalé.</p>`
            }`
          : ""
      }
      <div class="actions mt">
        ${official ? `<button class="btn small" data-open="${esc(official)}">Page d'état officielle</button>` : ""}
        <button class="btn small secondary" data-open="https://downdetector.fr/rechercher/?q=${encodeURIComponent(s.name.split(" (")[0])}">Voir sur Downdetector</button>
      </div>
    </div>`,
  ).el.querySelectorAll<HTMLElement>("[data-open]").forEach((b) => (b.onclick = () => ctx.invoke("open_url", { url: b.dataset.open }).catch((e) => ctx.toast(String(e), true))));
}

// ---------- Vue complète ----------
function full(el: HTMLElement, ctx: ModuleContext) {
  let filter = "";
  let favs = new Set(ctx.storage.get<string[]>("favorites", ["discord", "youtube", "google"]));
  el.innerHTML =
    pageHeader("État des services", "Discord, YouTube, jeux, opérateurs… Vois d'un coup d'œil si un service est en panne, ou si c'est ton PC.",
      `<button class="btn" data-refresh>Vérifier maintenant</button>`) +
    `<div class="ss">
      <div class="ss-summary" data-summary></div>
      <div class="ss-toolbar"><div class="ss-search"><span>🔍</span><input class="input" placeholder="Chercher un service…" data-q></div>
        <div class="ss-legend"><span><i class="ok"></i>Opérationnel</span><span><i class="degraded"></i>Perturbé</span><span><i class="down"></i>En panne</span></div></div>
      <div data-grid></div>
      <p class="sub">✅ <b>Officiel</b> : état publié par le service lui-même. 📡 <b>Test</b> : on vérifie que le site répond depuis ton PC (sans page officielle lisible).
        Mise à jour automatique toutes les 2 minutes.</p>
    </div>`;
  const q = <T extends HTMLElement = HTMLElement>(s: string) => el.querySelector<T>(s)!;

  const card = (s: Service, points: Point[]) => {
    const r = state.results.get(s.id);
    const st = effective(r);
    return `<div class="ss-card ${st}" data-id="${s.id}" tabindex="0">
      <div class="ss-card-top">${logo(s)}<div class="grow"><b class="ellipsis">${esc(s.name)}</b><span class="sub">${esc(s.cat)}</span></div>
        <button class="ss-fav ${favs.has(s.id) ? "on" : ""}" data-fav="${s.id}" title="${favs.has(s.id) ? "Retirer des favoris" : "Épingler en haut"}">★</button></div>
      <div class="ss-card-mid"><span class="ss-pill ${st}">${r || !state.loading ? LABEL[st] : "Vérification…"}</span>
        <span class="ss-ms">${r?.ms != null ? `${r.ms} ms` : ""}</span></div>
      ${sparkline(points)}
      <div class="ss-card-foot"><span class="ss-src" title="${r?.source === "official" ? "État publié par le service" : "Test fait depuis ton PC"}">${r ? (r.source === "official" ? "✅ Officiel" : "📡 Test depuis ton PC") : ""}</span>
        ${r?.incidents.length ? `<span class="ss-inc">${r.incidents.length} incident${r.incidents.length > 1 ? "s" : ""}</span>` : ""}</div>
    </div>`;
  };

  const draw = () => {
    const h = hist(ctx);
    const f = filter.trim().toLowerCase();
    const list = SERVICES.filter((s) => !f || s.name.toLowerCase().includes(f) || s.cat.toLowerCase().includes(f) || s.domain.includes(f));
    const rank = { down: 0, degraded: 1, unknown: 3, ok: 2 } as const;
    const sorted = (arr: Service[]) => [...arr].sort((a, b) => rank[effective(state.results.get(a.id))] - rank[effective(state.results.get(b.id))]);
    const pinned = sorted(list.filter((s) => favs.has(s.id)));
    const rest = sorted(list.filter((s) => !favs.has(s.id)));
    const grid = (arr: Service[]) => `<div class="ss-grid">${arr.map((s) => card(s, h[s.id] ?? [])).join("")}</div>`;
    q("[data-grid]").innerHTML =
      (pinned.length ? `<h3 class="ss-h">★ Favoris</h3>${grid(pinned)}` : "") +
      (rest.length ? `${pinned.length ? `<h3 class="ss-h">Tous les services</h3>` : ""}${grid(rest)}` : "") +
      (!list.length ? `<p class="sub">Aucun service ne correspond à « ${esc(filter)} ».</p>` : "");

    const all = SERVICES.map((s) => effective(state.results.get(s.id)));
    const down = all.filter((x) => x === "down").length;
    const deg = all.filter((x) => x === "degraded").length;
    const kind = offline() ? "offline" : down ? "down" : deg ? "degraded" : state.results.size ? "ok" : "unknown";
    const title =
      kind === "offline" ? "Ta connexion internet semble coupée" :
      kind === "down" ? `${down} service${down > 1 ? "s" : ""} en panne${deg ? `, ${deg} perturbé${deg > 1 ? "s" : ""}` : ""}` :
      kind === "degraded" ? `${deg} service${deg > 1 ? "s" : ""} perturbé${deg > 1 ? "s" : ""}` :
      kind === "ok" ? "Tout fonctionne normalement" : "Vérification en cours…";
    const sub = kind === "offline" ? "Aucun site ne répond depuis ton PC : vérifie ton Wi-Fi ou ta box." : `${SERVICES.length} services suivis · vérifié ${fmtAgo(state.at)}`;
    q("[data-summary]").className = `ss-summary ${kind}`;
    q("[data-summary]").innerHTML = `<span class="ss-sum-dot"></span><div><b>${title}</b><span class="sub">${sub}</span></div>${state.loading ? `<span class="ss-spin"></span>` : ""}`;
    q<HTMLButtonElement>("[data-refresh]").disabled = state.loading;
  };

  q("[data-refresh]").onclick = () => refresh(ctx);
  q<HTMLInputElement>("[data-q]").oninput = (e) => ((filter = (e.target as HTMLInputElement).value), draw());
  q("[data-grid]").addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const fav = t.closest<HTMLElement>("[data-fav]");
    if (fav) {
      const id = fav.dataset.fav!;
      favs.has(id) ? favs.delete(id) : favs.add(id);
      favs = new Set(favs);
      ctx.storage.set("favorites", [...favs]);
      draw();
      return;
    }
    const c = t.closest<HTMLElement>("[data-id]");
    const s = c && SERVICES.find((x) => x.id === c.dataset.id);
    if (s) detail(ctx, s);
  });
  q("[data-grid]").addEventListener("keydown", (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>("[data-id]");
    const s = c && SERVICES.find((x) => x.id === c.dataset.id);
    if (s && (e.key === "Enter" || e.key === " ")) (e.preventDefault(), detail(ctx, s));
  });
  draw();
  const unsub = subscribe(ctx, draw);
  const tick = every(30_000, draw); // « vérifié il y a … »
  return () => (unsub(), tick());
}

// ---------- Widgets ----------
function widget(el: HTMLElement, ctx: ModuleContext, medium: boolean) {
  const draw = () => {
    const favs = new Set(ctx.storage.get<string[]>("favorites", ["discord", "youtube", "google"]));
    const bad = SERVICES.filter((s) => ["down", "degraded"].includes(effective(state.results.get(s.id))));
    const known = state.results.size > 0;
    let html: string;
    if (offline()) html = `<div class="ss-w-hero down"><span>📵</span><div><b>Connexion coupée ?</b><span class="sub">Aucun site ne répond</span></div></div>`;
    else if (!known) html = `<div class="ss-w-hero"><span class="ss-spin"></span><div><b>Vérification…</b></div></div>`;
    else if (!bad.length) html = `<div class="ss-w-hero ok"><span>✓</span><div><b>Tout fonctionne</b><span class="sub">${SERVICES.length} services vérifiés</span></div></div>`;
    else
      html = `<div class="ss-w-title">${bad.length} service${bad.length > 1 ? "s" : ""} avec un souci</div>` +
        bad.slice(0, medium ? 6 : 3).map((s) => {
          const st = effective(state.results.get(s.id));
          return `<div class="ss-w-row">${logo(s, 20)}<span class="ellipsis grow">${esc(s.name)}</span><span class="ss-pill ${st}">${LABEL[st]}</span></div>`;
        }).join("");
    if (medium && known && !offline()) {
      const okFavs = SERVICES.filter((s) => favs.has(s.id) && !bad.includes(s)).slice(0, 6);
      if (okFavs.length) html += `<div class="ss-w-favs">${okFavs.map((s) => `<span title="${esc(s.name)} : ${LABEL[effective(state.results.get(s.id))]}">${logo(s, 22)}<i class="${effective(state.results.get(s.id))}"></i></span>`).join("")}</div>`;
    }
    el.innerHTML = `<div class="ss-w">${html}</div>`;
  };
  draw();
  return subscribe(ctx, draw);
}

const module: EssentialsModule = {
  id: "status",
  name: "État des services",
  description: "Discord, YouTube, Steam, ton opérateur… Vérifie si un service en ligne est en panne (pages officielles + test depuis ton PC).",
  icon: "🟢",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["systeme"],
  category: "système",
  permissions: ["network", "apps.launch"],
  default: true,
  full,
  widgets: {
    small: (el, ctx) => widget(el, ctx, false),
    medium: (el, ctx) => widget(el, ctx, true),
  },
};

export default module;
