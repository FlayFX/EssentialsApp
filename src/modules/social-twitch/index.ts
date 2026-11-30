import { webModule } from "../../shared/webmodule";

export default webModule({
  id: "social-twitch",
  name: "Twitch",
  icon: "🟣",
  description: "Tes chaînes Twitch suivies et les lives.",
  url: "https://www.twitch.tv",
  apps: ["social"],
  category: "médias",
  color: "#9146ff",
  mobileWidgets: true,
  mobileUrl: "https://m.twitch.tv",
});
