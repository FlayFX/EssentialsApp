import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "systeme",
  name: "Système & optimisation",
  description: "Surveille ton PC, nettoie les fichiers inutiles et vois ce qui occupe ton disque.",
  icon: "🛠️",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "système",
  default: true,
  modules: ["system", "cleaner", "drivers", "startup-power", "disk"],
  defaultTab: "system",
};

export default app;
