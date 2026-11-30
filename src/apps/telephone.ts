import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "telephone",
  name: "Téléphone",
  description: "Affiche et contrôle ton téléphone Android depuis ton PC.",
  icon: "📱",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "appareils",
  status: "preview",
  default: false,
  modules: ["phone"],
  defaultTab: "phone",
};

export default app;
