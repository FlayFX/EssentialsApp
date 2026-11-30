import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "gaming",
  name: "Gaming",
  description: "Viseur, infos à l’écran par-dessus tes jeux et lanceur de jeux.",
  icon: "🎮",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "jeu",
  default: false,
  modules: ["launcher", "crosshair", "game-stats"],
  defaultTab: "overview",
};

export default app;
