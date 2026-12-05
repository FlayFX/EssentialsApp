/**
 * Accès à l'API Web Spotify (connexion OAuth PKCE, sans secret).
 * Le contrôle de la lecture nécessite un compte Spotify Premium.
 */

import { load, save } from "../core/storage";
import type { ModuleContext } from "../core/types";
import { esc } from "../core/ui";

/** Client ID de l'app EssentialsApp sur developer.spotify.com (à renseigner par les mainteneurs). */
const DEFAULT_CLIENT_ID = "";
const PORT = 43821;
export const REDIRECT_URI = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = [
  "user-read-playback-state", "user-modify-playback-state", "user-read-currently-playing",
  "playlist-read-private", "playlist-read-collaborative", "user-library-read", "user-read-recently-played",
  "user-library-modify", "user-top-read", "user-follow-read",
].join(" ");

interface Tokens { access: string; refresh: string; expires: number }

const clientId = () => load<string>("data.spotify.clientId", DEFAULT_CLIENT_ID);
const tokens = () => load<Tokens | null>("data.spotify.tokens", null);
export const isConnected = () => !!tokens();
export function disconnect() {
  save("data.spotify.tokens", null);
  window.dispatchEvent(new Event("spotify-changed"));
}

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error_description ?? j.error ?? `Erreur ${res.status}`);
  const t: Tokens = {
    access: j.access_token,
    refresh: j.refresh_token ?? tokens()?.refresh ?? "",
    expires: Date.now() + (j.expires_in - 60) * 1000,
  };
  save("data.spotify.tokens", t);
  return t;
}

export async function connect(ctx: ModuleContext): Promise<void> {
  const id = clientId();
  if (!id) throw new Error("Renseigne d'abord le Client ID Spotify.");
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  const url = `https://accounts.spotify.com/authorize?${new URLSearchParams({
    response_type: "code", client_id: id, scope: SCOPES, redirect_uri: REDIRECT_URI,
    code_challenge_method: "S256", code_challenge: challenge, state,
  })}`;
  const wait = ctx.invoke<{ code?: string; state?: string; error?: string }>("oauth_listen", { port: PORT });
  await ctx.invoke("open_url", { url });
  const r = await wait;
  if (r.error || !r.code) throw new Error(r.error === "access_denied" ? "Connexion refusée." : r.error ?? "Aucun code reçu.");
  if (r.state !== state) throw new Error("Réponse de connexion invalide.");
  await tokenRequest({ grant_type: "authorization_code", code: r.code, redirect_uri: REDIRECT_URI, client_id: id, code_verifier: verifier });
  window.dispatchEvent(new Event("spotify-changed"));
}

async function accessToken(): Promise<string> {
  const t = tokens();
  if (!t) throw new Error("Spotify n'est pas connecté.");
  if (Date.now() < t.expires) return t.access;
  return (await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: clientId() })).access;
}

/** Appel à l'API Spotify ; renvoie null pour les réponses vides (204). */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T | null> {
  const call = async () =>
    fetch(`https://api.spotify.com/v1${path}`, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  let res = await call();
  if (res.status === 401) {
    const t = tokens();
    if (t) save("data.spotify.tokens", { ...t, expires: 0 });
    res = await call();
  }
  if (res.status === 204 || res.status === 202) return null;
  const text = await res.text();
  const j = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = j?.error?.message ?? `Erreur ${res.status}`;
    if (res.status === 403) throw new Error("Spotify refuse : le contrôle de la lecture demande un compte Premium.");
    if (res.status === 404 && /device/i.test(msg)) throw new Error("Aucun appareil actif : lance Spotify sur ton PC ou ton téléphone.");
    throw new Error(msg);
  }
  return j as T;
}

/** Lance l'app Spotify du PC. */
export const launchSpotify = (ctx: ModuleContext) => ctx.invoke("spotify_launch").catch((e) => ctx.toast(String(e), true));

interface Device { id: string; is_active: boolean; name: string }

/**
 * Lance une lecture (playlist, album, titres). S'il n'y a aucun appareil
 * actif, on prend le premier disponible ; s'il n'y en a aucun, on ouvre
 * l'app Spotify du PC et on garde la lecture en attente jusqu'à ce qu'elle
 * apparaisse (30 s max).
 */
export async function playOn(ctx: ModuleContext, body: unknown): Promise<void> {
  const play = (device?: string) => api(`/me/player/play${device ? `?device_id=${encodeURIComponent(device)}` : ""}`, { method: "PUT", body });
  const devices = async () => (await api<{ devices: Device[] }>("/me/player/devices").catch(() => null))?.devices ?? [];
  try {
    let list = await devices();
    if (!list.length) {
      ctx.toast("Spotify démarre : la lecture se lancera dès qu'il est prêt.");
      await ctx.invoke("spotify_launch");
      // Spotify met parfois 20 s à s'annoncer : on garde la demande en attente.
      for (let i = 0; i < 30 && !list.length; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        list = await devices();
      }
      if (!list.length) throw new Error("Spotify ne répond pas : ouvre-le puis réessaie.");
    }
    const active = list.find((d) => d.is_active);
    await play(active ? undefined : list[0].id);
    window.dispatchEvent(new Event("spotify-played"));
  } catch (e) {
    ctx.toast(e instanceof Error ? e.message : String(e), true);
  }
}

export function onSpotifyChanged(fn: () => void): () => void {
  window.addEventListener("spotify-changed", fn);
  return () => window.removeEventListener("spotify-changed", fn);
}

/** Écran de connexion (Client ID + bouton). */
export function renderConnect(el: HTMLElement, ctx: ModuleContext, compact: boolean) {
  if (compact) {
    el.innerHTML = `<div class="empty-widget"><p class="muted">Spotify n'est pas connecté.</p><button class="btn small">Se connecter</button></div>`;
    el.querySelector("button")!.onclick = () => ctx.openModule("spotify-player");
    return;
  }
  el.innerHTML = `<section class="panel spotify-connect">
    <h2>🎧 Connecter Spotify</h2>
    <p>Le lecteur pilote ton app Spotify (PC, téléphone, enceinte…) : titre en cours, lecture, volume, playlists.</p>
    ${clientId() ? "" : `<ol class="sub">
      <li>Va sur <b>developer.spotify.com/dashboard</b> → <b>Create app</b>.</li>
      <li>Dans « Redirect URIs », ajoute exactement : <code>${esc(REDIRECT_URI)}</code></li>
      <li>Coche « Web API », enregistre, puis copie le <b>Client ID</b> ci-dessous.</li>
    </ol>`}
    <label class="field"><span>Client ID</span><input class="input" id="cid" value="${esc(clientId())}" placeholder="ex : 1a2b3c…" /></label>
    <div class="row"><button class="chip" id="dash">Ouvrir le tableau de bord Spotify</button><span class="grow"></span>
      <button class="btn" id="go">Se connecter avec Spotify</button></div>
    <p class="sub">Le contrôle de la lecture demande un compte Spotify Premium (limite imposée par Spotify).</p>
  </section>`;
  el.querySelector<HTMLElement>("#dash")!.onclick = () => ctx.invoke("open_url", { url: "https://developer.spotify.com/dashboard" });
  el.querySelector<HTMLElement>("#go")!.onclick = async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    save("data.spotify.clientId", (el.querySelector("#cid") as HTMLInputElement).value.trim());
    btn.disabled = true;
    btn.textContent = "Termine la connexion dans ton navigateur…";
    try {
      await connect(ctx);
      ctx.toast("Spotify connecté");
    } catch (err) {
      ctx.toast(String(err instanceof Error ? err.message : err), true);
      btn.disabled = false;
      btn.textContent = "Se connecter avec Spotify";
    }
  };
}
