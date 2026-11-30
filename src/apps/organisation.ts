import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "organisation",
  name: "Organisation",
  description: "Tâches, calendrier et horloge pour organiser tes journées.",
  icon: "🗓️",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "productivité",
  default: true,
  modules: ["tasks", "calendar", "clock"],
  defaultTab: "overview",
};

export default app;
