/**
 * Comptes : tous les services utilisés par l'app, et si tu y es connecté.
 *
 * La plupart s'utilisent directement dans l'app (pages web intégrées) : on se
 * connecte une fois, la connexion est gardée. Pour savoir si c'est le cas, une
 * page invisible ouvre une adresse réservée aux membres et regarde si elle
 * est renvoyée vers la page de connexion.
 */

import { invoke } from "@tauri-apps/api/core";
import { load, save } from "../core/storage";
import type { Cleanup } from "../core/types";
import { esc, toast } from "../core/ui";
import { claudeKey, connectClaude } from "../shared/claude-ai";
import { isConnected as spotifyApi } from "../shared/spotify";
import { askOnClaudeAi } from "../modules/claude-web";

interface Service {
  id: string;
  name: string;
  domain: string;
  /** À quoi sert le compte dans l'app. */
  use: string;
  /** Adresse réservée aux membres (renvoie vers la connexion sinon). */
  probe?: string;
  /** Page de l'app où se connecter. */
  route: string;
  group: "Essentiels" | "Réseaux sociaux" | "Films et séries";
}

const SERVICES: Service[] = [
  { id: "claude", name: "Claude", domain: "claude.ai", use: "Conversations et historique, questions depuis la recherche", probe: "https://claude.ai/new", route: "app:claude:claude-web", group: "Essentiels" },
  { id: "spotify", name: "Spotify", domain: "spotify.com", use: "Lecteur de l'Accueil (fonctionne même sans connexion), lecteur web", probe: "https://accounts.spotify.com/fr/status", route: "app:spotify", group: "Essentiels" },
  { id: "google", name: "Google / YouTube", domain: "youtube.com", use: "Tes recommandations YouTube dans Visionnage", probe: "https://myaccount.google.com/", route: "app:visionnage", group: "Essentiels" },
  { id: "discord", name: "Discord", domain: "discord.com", use: "Tes serveurs et messages", probe: "https://discord.com/channels/@me", route: "app:social", group: "Réseaux sociaux" },
  { id: "whatsapp", name: "WhatsApp", domain: "whatsapp.com", use: "Tes conversations (scanne le QR code avec ton téléphone)", route: "app:social", group: "Réseaux sociaux" },
  { id: "instagram", name: "Instagram", domain: "instagram.com", use: "Fil, stories et messages", probe: "https://www.instagram.com/accounts/edit/", route: "app:social", group: "Réseaux sociaux" },
  { id: "tiktok", name: "TikTok", domain: "tiktok.com", use: "Ton fil Pour toi", probe: "https://www.tiktok.com/setting", route: "app:social", group: "Réseaux sociaux" },
  { id: "facebook", name: "Facebook / Messenger", domain: "facebook.com", use: "Fil et Messenger", probe: "https://www.facebook.com/settings", route: "app:social", group: "Réseaux sociaux" },
  { id: "x", name: "X", domain: "x.com", use: "Ton fil", probe: "https://x.com/settings/account", route: "app:social", group: "Réseaux sociaux" },
  { id: "snapchat", name: "Snapchat", domain: "snapchat.com", use: "Tes messages", probe: "https://web.snapchat.com/", route: "app:social", group: "Réseaux sociaux" },
  { id: "netflix", name: "Netflix", domain: "netflix.com", use: "Regarder dans l'app", probe: "https://www.netflix.com/browse", route: "app:visionnage", group: "Films et séries" },
  { id: "disney", name: "Disney+", domain: "disneyplus.com", use: "Regarder dans l'app", probe: "https://www.disneyplus.com/home", route: "app:visionnage", group: "Films et séries" },
  { id: "prime", name: "Prime Video", domain: "primevideo.com", use: "Regarder dans l'app", probe: "https://www.primevideo.com/settings", route: "app:visionnage", group: "Films et séries" },
];

type Status = { ok: boolean | null; at: number };
const KEY = "accounts.status";
const statuses = () => load<Record<string, Status>>(KEY, {});
const setStatus = (id: string, st: Status) => save(KEY, { ...statuses(), [id]: st });

/** Page de connexion = pas connecté. */
const isLoginUrl = (u: string) => !u || /log[-_]?in|sign[-_]?in|signup|\/flow\/|accounts\.google\.com|identity|\/auth\b|welcome/i.test(u);

async function probe(s: Service): Promise<boolean | null> {
  if (!s.probe) return null;
  const final = await invoke<string>("web_probe", { id: s.id, url: s.probe }).catch(() => "");
  if (!final) return null;
  return !isLoginUrl(final);
}

export function renderAccounts(el: HTMLElement, navigate: (r: string) => void): Cleanup {
  let alive = true;
  const checking = new Set<string>();

  const badge = (s: Service) => {
    if (checking.has(s.id)) return `<span class="acc-badge wait">Vérification…</span>`;
    const st = statuses()[s.id];
    if (!s.probe) return `<span class="acc-badge unknown" title="Ce site ne permet pas de vérifier">À vérifier dans l'app</span>`;
    if (!st || st.ok === null) return `<span class="acc-badge unknown">Pas encore vérifié</span>`;
    return st.ok ? `<span class="acc-badge ok">Connecté</span>` : `<span class="acc-badge off">Non connecté</span>`;
  };

  const draw = () => {
    if (!alive || !el.isConnected) return;
    const st = statuses();
    const known = SERVICES.filter((s) => st[s.id]?.ok != null);
    const on = known.filter((s) => st[s.id]?.ok).length;
    const groups = [...new Set(SERVICES.map((s) => s.group))];
    el.innerHTML = `<div class="acc">
      <section class="panel acc-head">
        <div><h2>Tes comptes</h2>
          <p class="sub">Tout se fait dans l'app : clique sur « Se connecter », connecte-toi comme d'habitude, c'est gardé. Aucun mot de passe n'est vu ni enregistré par EssentialsApp.</p></div>
        <div class="acc-sum"><b>${on}</b><span>connecté${on > 1 ? "s" : ""} sur ${known.length || SERVICES.length}</span>
          <button class="btn" id="check-all">Tout vérifier</button></div>
      </section>
      ${groups.map((g) => `<h3 class="acc-group">${g}</h3><div class="acc-grid">${SERVICES.filter((s) => s.group === g).map((s) => `
        <article class="acc-card">
          <img class="acc-logo" src="https://www.google.com/s2/favicons?domain=${s.domain}&sz=64" alt="" onerror="this.style.visibility='hidden'" />
          <div class="acc-main"><b>${esc(s.name)}</b><span class="sub">${esc(s.use)}</span></div>
          <div class="acc-side">${badge(s)}
            <div class="row"><button class="chip" data-open="${s.id}">${statuses()[s.id]?.ok ? "Ouvrir" : "Se connecter"}</button>
            ${s.probe ? `<button class="icon-btn" data-check="${s.id}" title="Vérifier" aria-label="Vérifier ${esc(s.name)}">⟳</button>` : ""}</div></div>
        </article>`).join("")}</div>`).join("")}
      <h3 class="acc-group">Options avancées</h3>
      <div class="acc-grid">
        <article class="acc-card"><span class="acc-logo emoji">⚡</span>
          <div class="acc-main"><b>Réponses rapides de Claude</b><span class="sub">Réponse courte directement sous la barre de recherche. Demande une clé API (payante à l'usage) — sans elle, la recherche ouvre Claude avec ton compte.</span></div>
          <div class="acc-side">${claudeKey() ? `<span class="acc-badge ok">Activé</span>` : `<span class="acc-badge unknown">Désactivé</span>`}
            <button class="chip" id="claude-key">${claudeKey() ? "Gérer" : "Ajouter une clé"}</button></div></article>
        <article class="acc-card"><span class="acc-logo emoji">🎵</span>
          <div class="acc-main"><b>Playlists Spotify sur l'Accueil</b><span class="sub">Tes playlists récentes et épinglées. Le lecteur, lui, marche sans rien connecter.</span></div>
          <div class="acc-side">${spotifyApi() ? `<span class="acc-badge ok">Connecté</span>` : `<span class="acc-badge unknown">Non connecté</span>`}
            <button class="chip" id="sp-api">${spotifyApi() ? "Gérer" : "Connecter"}</button></div></article>
      </div>
    </div>`;
    el.querySelectorAll<HTMLElement>("[data-open]").forEach((b) => {
      b.onclick = () => {
        const s = SERVICES.find((x) => x.id === b.dataset.open)!;
        if (s.id === "claude") askOnClaudeAi("");
        navigate(s.route);
      };
    });
    el.querySelectorAll<HTMLElement>("[data-check]").forEach((b) => (b.onclick = () => check([SERVICES.find((x) => x.id === b.dataset.check)!])));
    el.querySelector<HTMLElement>("#check-all")!.onclick = () => check(SERVICES.filter((s) => s.probe));
    el.querySelector<HTMLElement>("#claude-key")!.onclick = () => connectClaude(draw);
    el.querySelector<HTMLElement>("#sp-api")!.onclick = () => navigate("app:spotify");
  };

  /** Vérifie plusieurs services, trois à la fois. */
  async function check(list: Service[]) {
    const queue = [...list];
    list.forEach((s) => checking.add(s.id));
    draw();
    const worker = async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        const ok = await probe(s);
        setStatus(s.id, { ok, at: Date.now() });
        checking.delete(s.id);
        draw();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (alive) toast("Vérification des comptes terminée");
  }

  draw();
  return () => void (alive = false);
}
