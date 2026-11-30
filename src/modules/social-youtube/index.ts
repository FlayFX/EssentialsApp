import { webModule } from "../../shared/webmodule";

export default webModule({
  id: "social-youtube",
  name: "YouTube",
  icon: "▶️",
  description: "Tes abonnements, recommandations et vidéos.",
  url: "https://www.youtube.com",
  apps: ["social"],
  category: "médias",
  color: "#ff0000",
  mobileWidgets: true,
  mobileUrl: "https://m.youtube.com",
});
