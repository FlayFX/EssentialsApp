import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "spotify",
  name: "Spotify",
  description: "Spotify dans l'app : ta bibliothèque, la recherche, les paroles et la musique jouée par EssentialsApp (moteur de Spotifast), plus le lecteur et tes playlists.",
  icon: "🎧",
  version: "1.0.0",
  author: "EssentialsApp",
  category: "médias",
  default: true,
  modules: ["spotify-app", "spotify-player", "spotify-library", "spotify-web"],
  defaultTab: "spotify-app",
};

export default app;
