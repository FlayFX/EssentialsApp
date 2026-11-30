import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "split",
  name: "Écran partagé",
  description: "Deux à quatre apps ou pages web côte à côte, avec des séparateurs ajustables.",
  icon: "◧",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "productivité",
  default: false,
  modules: ["split-view"],
  defaultTab: "split-view",
};

export default app;
