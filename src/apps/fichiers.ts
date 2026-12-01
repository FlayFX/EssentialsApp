import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "fichiers",
  name: "Fichiers",
  description: "Tes photos, vidéos, musiques et documents : récents, favoris, dossiers, recherche instantanée et carte de l’espace disque.",
  icon: "📁",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "fichiers",
  default: true,
  modules: ["explorer", "gallery", "videos", "music", "file-search", "disk"],
  defaultTab: "explorer",
};

export default app;
