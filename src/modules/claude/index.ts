import type { EssentialsModule } from "../../core/types";
import { pageHeader } from "../../core/ui";

const module: EssentialsModule = {
  id: "claude",
  name: "Projets Claude",
  description: "Retrouve et gère tes projets Claude depuis EssentialsApp.",
  icon: "✳️",
  version: "0.1.0",
  author: "EssentialsApp",
  category: "productivité",
  status: "preview",
  page: (el) => {
    el.innerHTML =
      pageHeader("Projets Claude", "En développement") +
      `<section class="panel soon"><span class="badge">En développement</span>
        <ul>
          <li>Liste de tes projets et conversations récentes</li>
          <li>Ouverture rapide d'un projet</li>
          <li>Widget « projets récents » pour l'accueil</li>
        </ul></section>`;
  },
};

export default module;
