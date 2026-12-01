import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "claude",
  name: "Claude",
  description: "Claude avec ton compte et tout ton historique, réponses rapides dans la recherche, lance tes apps créées avec Claude, suis le temps passé et l’avancée, relis tes conversations.",
  icon: "✳️",
  version: "1.2.0",
  author: "EssentialsApp",
  category: "développement",
  default: true,
  modules: ["claude-web", "claude-chat", "claude-projects", "claude-tracking", "claude-conversations"],
  defaultTab: "claude-web",
};

export default app;
