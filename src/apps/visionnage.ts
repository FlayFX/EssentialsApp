import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "visionnage",
  name: "Visionnage",
  description: "Ton hub streaming façon Netflix : films du moment, Netflix, Disney+, Prime Video et les autres ouverts dans l'app, YouTube et tes propres sites.",
  icon: "🍿",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "médias",
  modules: ["visionnage"],
  defaultTab: "visionnage",
};

export default app;
