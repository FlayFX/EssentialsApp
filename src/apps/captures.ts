import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "captures",
  name: "Captures d'écran",
  description: "Capture, annote, recadre et partage tes captures d'écran (Ctrl+Maj+S).",
  icon: "📸",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "productivité",
  default: true,
  modules: ["screenshot"],
  defaultTab: "screenshot",
};

export default app;
