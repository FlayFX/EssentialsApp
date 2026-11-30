import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "claude",
  name: "Projets Claude",
  description: "Lance tes apps créées avec Claude, suis le temps passé et l’avancée, relis tes conversations et discute avec Claude.",
  icon: "✳️",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "développement",
  default: false,
  modules: ["claude-projects", "claude-tracking", "claude-conversations", "claude-chat"],
  defaultTab: "claude-projects",
};

export default app;
