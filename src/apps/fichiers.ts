import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "fichiers",
  name: "Fichiers",
  description: "Dossiers, fichiers récents, photos et carte de l’espace disque.",
  icon: "📁",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "fichiers",
  default: true,
  modules: ["explorer", "gallery", "disk"],
  defaultTab: "explorer",
};

export default app;
