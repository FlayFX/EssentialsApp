import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "jeux",
  name: "Jeux",
  description: "Tous tes jeux au même endroit (Steam, Epic, Xbox, Riot, GOG, Ubisoft…), lancés en un clic avec leur setup : Discord sur le 2e écran, ta musique, le volume.",
  icon: "🎮",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "jeu",
  default: true,
  modules: ["games", "moods", "games-carousel"],
  defaultTab: "games",
};

export default app;
