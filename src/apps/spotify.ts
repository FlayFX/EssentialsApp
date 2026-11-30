import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "spotify",
  name: "Spotify",
  description: "Ce que tu écoutes, les contrôles de lecture, tes playlists et le lecteur web Spotify.",
  icon: "🎧",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "médias",
  default: false,
  modules: ["spotify-player", "spotify-library", "spotify-web"],
  defaultTab: "spotify-player",
};

export default app;
