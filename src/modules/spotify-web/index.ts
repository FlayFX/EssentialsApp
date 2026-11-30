import { webModule } from "../../shared/webmodule";

export default webModule({
  id: "spotify-web",
  name: "Spotify (site)",
  icon: "🎧",
  description: "Le lecteur web de Spotify, intégré à l'app.",
  url: "https://open.spotify.com",
  apps: ["spotify"],
  category: "médias",
  color: "#1db954",
  note: "Si la lecture est refusée (protection DRM), utilise le module « Lecteur Spotify » qui pilote ton app Spotify.",
});
