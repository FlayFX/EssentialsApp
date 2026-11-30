import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "social",
  name: "Social",
  description: "Discord, WhatsApp, Instagram et TikTok réunis dans un module, plus X, YouTube, Facebook, Snapchat… à placer sur l’accueil.",
  icon: "🌍",
  version: "1.1.0",
  defaultTab: "social-hub",
  author: "EssentialsApp",
  category: "web",
  default: true,
  modules: ["social-hub", "social-x", "social-youtube", "social-tiktok", "social-instagram", "social-facebook", "social-snapchat"],
};

export default app;
