import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "navigateur",
  name: "Navigateur multi-vues",
  description: "Plusieurs pages web en grille, actualisées ensemble : streams, tableaux de bord, suivi en temps réel.",
  icon: "🌐",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "web",
  default: false,
  modules: ["web-grid"],
  defaultTab: "web-grid",
};

export default app;
