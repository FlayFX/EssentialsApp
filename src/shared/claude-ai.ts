/**
 * Connexion au compte Claude (clé API Anthropic) et questions rapides,
 * partagées par la recherche, le Chat Claude et les Paramètres.
 * La clé reste sur ce PC et n'est envoyée qu'à api.anthropic.com.
 */

import Anthropic from "@anthropic-ai/sdk";
import { load, save } from "../core/storage";
import { esc, modal } from "../core/ui";

export const CLAUDE_MODEL = "claude-opus-5-5";
const KEY = "module.claude-chat.apiKey";

export const claudeKey = () => load<string>(KEY, "");
export function setClaudeKey(k: string) {
  save(KEY, k.trim());
  window.dispatchEvent(new Event("claude-key-changed"));
}

export function claudeClient(): Anthropic {
  return new Anthropic({ apiKey: claudeKey(), dangerouslyAllowBrowser: true });
}

export function claudeError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "Clé API refusée : reconnecte ton compte Claude.";
  if (e instanceof Anthropic.PermissionDeniedError) return "Cette clé n'a pas accès à ce modèle.";
  if (e instanceof Anthropic.RateLimitError) return "Trop de demandes pour le moment, réessaie dans un instant.";
  if (e instanceof Anthropic.APIConnectionError) return "Impossible de joindre Claude (connexion Internet ?).";
  if (e instanceof Anthropic.APIError) return `Erreur de Claude (${e.status ?? "?"}) : ${e.message}`;
  return String(e);
}

/** Mise en forme légère (code, gras, retours à la ligne). */
export function formatAnswer(text: string): string {
  return esc(text)
    .replace(/```(\w*)\n([\s\S]*?)```/g, (_m, _l, code) => `<pre><code>${code}</code></pre>`)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/\n/g, "<br>");
}

/**
 * Réponse courte (2-3 phrases), en continu : `onText` reçoit le texte déjà écrit.
 * Effort bas : la réponse arrive vite et coûte peu.
 */
export async function askShort(question: string, onText: (text: string) => void, signal?: AbortSignal): Promise<string> {
  const stream = claudeClient().beta.messages.stream(
    {
      model: CLAUDE_MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system:
        "Tu réponds depuis la barre de recherche d'une app de bureau. Réponds en français, en 1 à 3 phrases courtes, " +
        "directement, sans introduction ni liste. Si la question demande du code ou une longue explication, donne l'essentiel en une phrase : " +
        "l'utilisateur peut demander la réponse détaillée ensuite.",
      messages: [{ role: "user", content: question }],
    },
    { signal },
  );
  let text = "";
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      text += event.delta.text;
      onText(text);
    }
  }
  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") throw new Error("Claude a refusé de répondre à cette demande.");
  return text;
}

/** Ouvre le Chat Claude avec cette question, envoyée pour une réponse détaillée. */
export function queueDetailed(question: string) {
  save("module.claude-chat.pending", question);
}

/** Fenêtre « Connecter mon compte Claude ». */
export function connectClaude(onDone: () => void = () => {}) {
  const { el, close } = modal(
    "Connecter mon compte Claude",
    `<ol class="steps">
      <li>Ouvre <b>console.anthropic.com</b> et connecte-toi avec ton compte Claude.</li>
      <li>Va dans <b>API Keys</b> → <b>Create Key</b>, puis copie la clé (elle commence par <code>sk-ant-</code>).</li>
      <li>Colle-la ici.</li>
    </ol>
    <p class="sub">L'API est facturée à l'usage, à part de l'abonnement claude.ai (ajoute un peu de crédit dans Billing).</p>
    <label class="field"><span>Clé API</span><input class="input" type="password" id="key" placeholder="sk-ant-…" value="${esc(claudeKey())}" autocomplete="off" /></label>
    <p class="sub">La clé est enregistrée uniquement sur ce PC et n'est envoyée qu'à api.anthropic.com.</p>
    <p class="sub" id="test-msg"></p>
    <div class="row"><button class="chip" id="console">Ouvrir console.anthropic.com</button><span class="grow"></span>
      ${claudeKey() ? `<button class="btn secondary" id="forget">Déconnecter</button>` : ""}<button class="btn" id="save">Connecter</button></div>`,
  );
  const input = el.querySelector<HTMLInputElement>("#key")!;
  const msg = el.querySelector<HTMLElement>("#test-msg")!;
  el.querySelector<HTMLElement>("#console")!.onclick = () =>
    import("@tauri-apps/api/core").then(({ invoke }) => invoke("open_url", { url: "https://console.anthropic.com/settings/keys" }));
  el.querySelector<HTMLElement>("#forget")?.addEventListener("click", () => {
    setClaudeKey("");
    close();
    onDone();
  });
  el.querySelector<HTMLElement>("#save")!.onclick = async () => {
    const k = input.value.trim();
    if (!k) return void (msg.textContent = "Colle d'abord ta clé.");
    msg.textContent = "Vérification de la clé…";
    try {
      // Vérifie la clé sans rien générer (liste des modèles).
      await new Anthropic({ apiKey: k, dangerouslyAllowBrowser: true }).models.retrieve(CLAUDE_MODEL);
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) return void (msg.textContent = "Cette clé est refusée. Vérifie-la.");
      if (!(e instanceof Anthropic.APIConnectionError)) return void (msg.textContent = claudeError(e));
      // Hors ligne : on garde la clé quand même.
    }
    setClaudeKey(k);
    close();
    onDone();
  };
}
