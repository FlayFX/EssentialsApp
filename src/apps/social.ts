import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "social",
  name: "Réseaux sociaux",
  description: "X, YouTube, TikTok, Instagram, Facebook, Snapchat et plus, à placer en widgets sur l'accueil.",
  icon: "🌍",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "web",
  default: false,
  modules: ["social-x", "social-youtube", "social-tiktok", "social-instagram", "social-facebook", "social-snapchat"],
  defaultTab: "overview",
};

export default app;
