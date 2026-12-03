import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "dessin",
  name: "Dessin",
  description: "Un tableau infini pour tes brouillons, schémas et explications. Souris, stylet (pression, inclinaison, gomme) et tactile.",
  icon: "✏️",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "productivité",
  default: false,
  modules: ["sketch"],
  defaultTab: "sketch",
};

export default app;
