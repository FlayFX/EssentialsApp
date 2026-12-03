import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "systeme",
  name: "Maintenance PC",
  description: "Surveille ton PC, ferme ce qui bloque, teste ta connexion, vérifie si un service est en panne et fais le ménage.",
  icon: "🛠️",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "système",
  default: true,
  modules: ["system", "perf", "taskmgr", "speedtest", "status", "cleaner", "drivers", "startup-power", "disk"],
  defaultTab: "system",
};

export default app;
