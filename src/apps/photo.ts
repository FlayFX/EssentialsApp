import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "photo",
  name: "Retouche photo",
  description: "Réglages, filtres, recadrage, dessin et texte, export PNG, JPEG ou WebP.",
  icon: "🎨",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "médias",
  default: false,
  modules: ["photo-editor"],
};

export default app;
