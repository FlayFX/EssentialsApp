import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "visionnage",
  name: "Visionnage",
  description: "Ton hub streaming façon Netflix : films du moment, Netflix, Disney+, Prime Video et les autres ouverts dans l'app et tes propres sites. YouTube a sa propre app.",
  icon: "🍿",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "médias",
  modules: ["visionnage"],
  defaultTab: "visionnage",
};

export default app;
