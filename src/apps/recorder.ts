import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "recorder",
  name: "Enregistrement & clips",
  description: "Enregistre ton écran et garde les dernières secondes en clip avec un raccourci.",
  icon: "🎥",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "médias",
  default: false,
  modules: ["screen-recorder"],
};

export default app;
