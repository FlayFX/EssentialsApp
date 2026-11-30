import { webModule } from "../../shared/webmodule";

export default webModule({
  id: "discord",
  name: "Discord",
  icon: "💬",
  description: "Ton Discord complet : conversations, salons, partages. Sur l'accueil, épingle (📌) un salon pour le suivre depuis l'accueil.",
  url: "https://discord.com/channels/@me",
  apps: ["discord"],
  category: "web",
  color: "#5865f2",
  note: "Connecte-toi une fois : la session est gardée. Les appels vocaux et le partage d'écran restent plus fiables dans l'app Discord officielle.",
});
