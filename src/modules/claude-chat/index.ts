/**
 * Chat avec Claude via l'API Anthropic (SDK officiel), avec la clé API de
 * l'utilisateur. Les conversations restent sur le PC ; les messages ne sont
 * envoyés qu'à l'API Anthropic.
 */

import Anthropic from "@anthropic-ai/sdk";
import type { EssentialsModule, ModuleContext } from "../../core/types";
import { esc, modal, pageHeader } from "../../core/ui";
import { getProjects } from "../../shared/claude";

const MODEL = "claude-opus-5-5";

interface Chat {
  id: string;
  title: string;
  projectId?: string;
  messages: Anthropic.Beta.BetaMessageParam[];
  updatedAt: number;
}

const uid = () => Math.random().toString(36).slice(2, 10);

function format(text: string): string {
  return esc(text)
    .replace(/```(\w*)\n([\s\S]*?)```/g, (_m, _l, code) => `<pre><code>${code}</code></pre>`)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/\n/g, "<br>");
}

/** Texte affichable d'un message (on ignore les blocs de réflexion). */
function textOf(m: Anthropic.Beta.BetaMessageParam): string {
  if (typeof m.content === "string") return m.content;
  if (!m.content) return "";
  return m.content
    .map((b) => (b.type === "text" ? b.text : ""))
    .filter(Boolean)
    .join("\n");
}

function errorMessage(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "Clé API refusée. Vérifie-la dans « Connexion ».";
  if (e instanceof Anthropic.PermissionDeniedError) return "Cette clé n'a pas accès à ce modèle.";
  if (e instanceof Anthropic.RateLimitError) return "Trop de demandes pour le moment, réessaie dans un instant.";
  if (e instanceof Anthropic.APIConnectionError) return "Impossible de joindre l'API Anthropic (connexion Internet ?).";
  if (e instanceof Anthropic.APIError) return `Erreur de l'API (${e.status ?? "?"}) : ${e.message}`;
  return String(e);
}

function connectDialog(ctx: ModuleContext, onDone: () => void) {
  const { el, close } = modal(
    "Connexion à Claude",
    `<p>Le chat utilise l'<b>API Anthropic</b> avec ta propre clé. Crée-la sur <b>console.anthropic.com</b> → API Keys.
      L'utilisation de l'API est facturée à part de l'abonnement claude.ai.</p>
    <label class="field"><span>Clé API</span><input class="input" type="password" id="key" placeholder="sk-ant-…" value="${esc(ctx.storage.get("apiKey", ""))}" /></label>
    <p class="sub">La clé est enregistrée uniquement sur ce PC et n'est envoyée qu'à api.anthropic.com.</p>
    <div class="row"><button class="chip" id="console">Ouvrir console.anthropic.com</button><span class="grow"></span>
      <button class="btn secondary" id="forget">Oublier la clé</button><button class="btn" id="save">Enregistrer</button></div>`,
  );
  el.querySelector<HTMLElement>("#console")!.onclick = () =>
    import("@tauri-apps/api/core").then(({ invoke }) => invoke("open_url", { url: "https://console.anthropic.com/settings/keys" }));
  el.querySelector<HTMLElement>("#forget")!.onclick = () => {
    ctx.storage.set("apiKey", "");
    close();
    onDone();
  };
  el.querySelector<HTMLElement>("#save")!.onclick = () => {
    ctx.storage.set("apiKey", (el.querySelector("#key") as HTMLInputElement).value.trim());
    close();
    onDone();
  };
}

function full(el: HTMLElement, ctx: ModuleContext) {
  let chats = ctx.storage.get<Chat[]>("chats", []);
  let activeId: string | null = chats[0]?.id ?? null;
  let busy = false;
  let abort: AbortController | null = null;

  const save = () => ctx.storage.set("chats", chats.slice(0, 50));
  const active = () => chats.find((c) => c.id === activeId) ?? null;

  function draw() {
    const key = ctx.storage.get("apiKey", "");
    const chat = active();
    const projects = getProjects();
    el.innerHTML =
      pageHeader("Chat Claude", `Discute avec Claude (${MODEL})`, `<button class="btn secondary" id="connect">${key ? "✅ Connecté" : "🔑 Connexion"}</button>
        <button class="btn" id="new">＋ Nouvelle conversation</button>`) +
      `<div class="chat-layout">
        <aside class="panel chat-list">${chats.length
          ? chats.map((c) => `<button class="session ${c.id === activeId ? "active" : ""}" data-chat="${c.id}">
              <span class="ellipsis">${esc(c.title)}</span><span class="sub">${new Date(c.updatedAt).toLocaleDateString("fr-FR")}</span></button>`).join("")
          : `<p class="sub">Aucune conversation.</p>`}</aside>
        <section class="panel chat-main">
          <div class="row chat-ctx"><span class="sub">Contexte du projet :</span>
            <select class="input small" id="proj"><option value="">Aucun</option>${projects
              .map((p) => `<option value="${p.id}" ${chat?.projectId === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
            ${chat ? `<span class="grow"></span><button class="chip danger" id="del">Supprimer</button>` : ""}</div>
          <div class="chat-log" id="log">${chat?.messages.length
            ? chat.messages.map((m) => `<div class="bubble ${m.role}">${format(textOf(m))}</div>`).join("")
            : `<div class="chat-empty">${key ? "Pose ta question ci-dessous." : "Connecte d'abord ta clé API Anthropic avec le bouton « Connexion »."}</div>`}</div>
          <form class="chat-input" id="form">
            <textarea class="input" name="q" rows="2" placeholder="Écris ton message… (Entrée pour envoyer, Maj+Entrée pour aller à la ligne)" ${key ? "" : "disabled"}></textarea>
            <button class="btn" id="send" ${key ? "" : "disabled"}>${busy ? "■ Stop" : "Envoyer"}</button>
          </form>
        </section>
      </div>`;

    const log = el.querySelector<HTMLElement>("#log")!;
    log.scrollTop = log.scrollHeight;
    el.querySelector<HTMLElement>("#connect")!.onclick = () => connectDialog(ctx, draw);
    el.querySelector<HTMLElement>("#new")!.onclick = () => ((activeId = null), draw());
    el.querySelectorAll<HTMLElement>("[data-chat]").forEach((b) => (b.onclick = () => ((activeId = b.dataset.chat!), draw())));
    el.querySelector<HTMLElement>("#del")?.addEventListener("click", () => {
      chats = chats.filter((c) => c.id !== activeId);
      activeId = chats[0]?.id ?? null;
      save();
      draw();
    });
    el.querySelector<HTMLSelectElement>("#proj")!.onchange = (e) => {
      const c = active();
      if (c) {
        c.projectId = (e.target as HTMLSelectElement).value || undefined;
        save();
      }
    };
    const form = el.querySelector<HTMLFormElement>("#form")!;
    const ta = form.querySelector("textarea")!;
    ta.onkeydown = (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        form.requestSubmit();
      }
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      if (busy) return abort?.abort();
      const q = ta.value.trim();
      if (q) send(q, (el.querySelector("#proj") as HTMLSelectElement).value || undefined);
    };
    const pending = ctx.storage.get<string>("pending", "");
    if (pending && key && !busy) {
      ctx.storage.set("pending", "");
      send(pending);
    }
  }

  async function send(q: string, projectId?: string) {
    let chat = active();
    if (!chat) {
      chat = { id: uid(), title: q.slice(0, 60), projectId, messages: [], updatedAt: Date.now() };
      chats.unshift(chat);
      activeId = chat.id;
    }
    chat.messages.push({ role: "user", content: q });
    chat.updatedAt = Date.now();
    save();
    busy = true;
    draw();

    const log = el.querySelector<HTMLElement>("#log")!;
    const bubble = document.createElement("div");
    bubble.className = "bubble assistant streaming";
    bubble.textContent = "…";
    log.appendChild(bubble);
    log.scrollTop = log.scrollHeight;

    const project = getProjects().find((p) => p.id === chat!.projectId);
    const system =
      "Tu es l'assistant intégré à EssentialsApp, une app de bureau. Réponds en français, de façon claire et concise." +
      (project
        ? `\n\nL'utilisateur travaille sur le projet « ${project.name} » (dossier : ${project.path || "inconnu"}, progression : ${project.progress} %).\nRésumé de l'avancée écrit par l'utilisateur :\n${project.notes || "(vide)"}`
        : "");

    abort = new AbortController();
    try {
      const client = new Anthropic({ apiKey: ctx.storage.get("apiKey", ""), dangerouslyAllowBrowser: true });
      const stream = client.beta.messages.stream(
        {
          model: MODEL,
          max_tokens: 64000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system,
          messages: chat.messages,
        },
        { signal: abort.signal },
      );
      let text = "";
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          text += event.delta.text;
          bubble.innerHTML = format(text);
          log.scrollTop = log.scrollHeight;
        }
      }
      const final = await stream.finalMessage();
      // On garde tout le contenu (blocs de réflexion compris) pour la suite de la conversation.
      chat.messages.push({ role: "assistant", content: final.content as Anthropic.Beta.BetaContentBlockParam[] });
      if (final.stop_reason === "refusal") {
        ctx.toast("Claude a refusé de répondre à cette demande.", true);
      }
    } catch (e) {
      if (abort.signal.aborted) {
        chat.messages.pop(); // la question sans réponse est retirée
      } else {
        chat.messages.pop();
        ctx.toast(errorMessage(e), true);
      }
    } finally {
      busy = false;
      abort = null;
      chat.updatedAt = Date.now();
      save();
      if (el.isConnected) draw();
    }
  }

  draw();
  return () => abort?.abort();
}

const module: EssentialsModule = {
  id: "claude-chat",
  name: "Chat Claude",
  description: "Discute avec Claude directement dans l'app, avec le contexte de ton projet. Nécessite une clé API Anthropic.",
  icon: "✳️",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["claude"],
  category: "développement",
  full,
  widgets: {
    medium: (el, ctx) => {
      el.innerHTML = `<form class="quick-ask"><textarea class="input" rows="3" placeholder="Demande quelque chose à Claude…"></textarea>
        <button class="btn small">Demander</button></form>`;
      el.querySelector("form")!.onsubmit = (e) => {
        e.preventDefault();
        const q = el.querySelector("textarea")!.value.trim();
        if (!q) return;
        ctx.storage.set("pending", q);
        ctx.openModule("claude-chat");
      };
    },
  },
};

export default module;
