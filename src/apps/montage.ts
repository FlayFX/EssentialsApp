import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "montage",
  name: "Éditeur vidéo",
  description: "Assemble et découpe tes vidéos, change vitesse et volume, exporte en MP4, WebM, GIF ou MP3.",
  icon: "🎞️",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "médias",
  default: false,
  modules: ["video-editor"],
};

export default app;
