/**
 * Claude (claude.ai) directement dans l'app : on se connecte une fois avec son
 * compte Claude et on retrouve tout, historique des conversations compris.
 * La recherche « claude ta question » ouvre ici une nouvelle conversation.
 */

import type { EssentialsModule, ModuleContext } from "../../core/types";
import { load, save } from "../../core/storage";
import { mountWebPane } from "../../shared/webpane";

/** Question envoyée par la recherche, ouverte dans une nouvelle conversation. */
export const CLAUDE_PENDING = "claude.web.pending";
export const askOnClaudeAi = (q: string) => save(CLAUDE_PENDING, q);

function view(el: HTMLElement, ctx: ModuleContext) {
  const q = load<string>(CLAUDE_PENDING, "");
  if (q) save(CLAUDE_PENDING, "");
  const url = q ? `https://claude.ai/new?q=${encodeURIComponent(q)}` : "https://claude.ai/recents";
  el.innerHTML = `<div class="cw">
    <div class="cw-bar">
      <button class="icon-btn" data-a="back" title="Retour" aria-label="Retour">←</button>
      <button class="icon-btn" data-a="reload" title="Actualiser" aria-label="Actualiser">⟳</button>
      <button class="chip" data-a="new">＋ Nouvelle conversation</button>
      <button class="chip" data-a="recents">Historique</button>
      <span class="grow"></span>
      <span class="sub">Connecte-toi une fois avec ton compte Claude : tes conversations sont là.</span>
      <button class="icon-btn" data-a="external" title="Ouvrir dans le navigateur" aria-label="Ouvrir dans le navigateur">↗</button>
    </div>
    <div class="cw-body"></div>
  </div>`;
  const pane = mountWebPane(el.querySelector<HTMLElement>(".cw-body")!, ctx, { id: `claude-${ctx.instanceId}`, url });
  if (q) setTimeout(() => pane.navigate(url).catch(() => {}), 300);
  el.querySelectorAll<HTMLElement>("[data-a]").forEach((b) => {
    b.onclick = async () => {
      switch (b.dataset.a) {
        case "back": return pane.back().catch(() => {});
        case "reload": return pane.reload().catch(() => {});
        case "new": return pane.navigate("https://claude.ai/new").catch(() => {});
        case "recents": return pane.navigate("https://claude.ai/recents").catch(() => {});
        case "external": return ctx.invoke("open_url", { url: (await pane.currentUrl().catch(() => null)) ?? "https://claude.ai" }).catch(() => {});
      }
    };
  });
  return () => pane.detach();
}

const module: EssentialsModule = {
  id: "claude-web",
  name: "Claude",
  description: "Claude dans l'app avec ton compte : toutes tes conversations et ton historique, comme sur claude.ai.",
  icon: "✳️",
  version: "1.0.0",
  author: "EssentialsApp",
  apps: ["claude"],
  category: "productivité",
  permissions: ["web", "apps.launch"],
  default: true,
  full: (el, ctx) => view(el, ctx),
  widgets: {
    medium: (el, ctx) => view(el, ctx),
    large: (el, ctx) => view(el, ctx),
  },
};

export default module;
