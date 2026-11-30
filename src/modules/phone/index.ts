import type { EssentialsModule } from "../../core/types";
import { pageHeader } from "../../core/ui";

const module: EssentialsModule = {
  id: "phone",
  name: "Téléphone",
  description: "Affiche et contrôle ton téléphone Android depuis ton PC.",
  icon: "📱",
  version: "0.1.0",
  author: "EssentialsApp",
  apps: ["telephone"],
  category: "appareils",
  status: "preview",
  full: (el) => {
    el.innerHTML =
      pageHeader("Téléphone", "En développement") +
      `<section class="panel soon"><span class="badge">En développement</span>
        <ul>
          <li>Connexion d'un téléphone Android en USB ou Wi-Fi (débogage ADB)</li>
          <li>Affichage de l'écran du téléphone et contrôle à la souris / au clavier</li>
          <li>Batterie, stockage et notifications en widget</li>
          <li>Transfert de fichiers par glisser-déposer</li>
        </ul>
        <p class="sub">L'iPhone ne permet pas ce type de contrôle : seuls les téléphones Android seront pris en charge.</p>
      </section>`;
  },
};

export default module;
