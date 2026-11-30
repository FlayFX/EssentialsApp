import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "downloader",
  name: "Téléchargeur vidéo",
  description: "Enregistre des vidéos ou leur audio depuis YouTube, TikTok, X, Twitch et plus de 1 000 sites.",
  icon: "⬇️",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "médias",
  default: false,
  modules: ["video-downloader"],
};

export default app;
