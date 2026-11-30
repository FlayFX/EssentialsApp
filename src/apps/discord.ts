import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "discord",
  name: "Discord",
  description: "Ton Discord dans l'app : conversations, salons et partages, et un salon épinglé en widget sur l'accueil.",
  icon: "💬",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "web",
  default: false,
  modules: ["discord"],
  defaultTab: "discord",
};

export default app;
