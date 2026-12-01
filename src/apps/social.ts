import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "social",
  name: "Social",
  description: "Tes réseaux sociaux dans des onglets, comme dans Chrome : Instagram, TikTok, WhatsApp, Discord, Snapchat, X, Messenger… Tu te connectes une fois et tu vois chaque site tel quel.",
  icon: "🌍",
  version: "2.0.0",
  defaultTab: "social-hub",
  author: "EssentialsApp",
  category: "web",
  default: true,
  modules: ["social-hub"],
};

export default app;
