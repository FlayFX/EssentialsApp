import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "mood-auto",
  name: "Mood Auto",
  description: "Des scénarios en un clic : tes apps sur les bons écrans, le reste rangé. Comme les Raccourcis d'iOS.",
  icon: "🪄",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "productivité",
  default: true,
  modules: ["moods", "mood-launcher"],
};

export default app;
