import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "claude",
  name: "Claude",
  description: "Discute avec Claude (connecte ton compte), lance tes apps créées avec Claude, suis le temps passé et l’avancée, relis tes conversations.",
  icon: "✳️",
  version: "1.1.0",
  author: "EssentialsApp",
  category: "développement",
  default: true,
  modules: ["claude-chat", "claude-projects", "claude-tracking", "claude-conversations"],
  defaultTab: "claude-chat",
};

export default app;
