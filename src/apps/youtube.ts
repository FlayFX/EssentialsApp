import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "youtube",
  name: "YouTube",
  description: "Ton YouTube dans l'app, connecté à ton compte : recherche, recommandations, abonnements, « Reprendre », tendances de ton pays et un mini lecteur.",
  icon: "▶️",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "médias",
  default: true,
  modules: ["youtube"],
  defaultTab: "youtube",
};

export default app;
