# Créer une app EssentialsApp

## Apps et modules

| | Rôle | Où on la voit |
|---|---|---|
| **App** | Un onglet qui regroupe des modules | Barre latérale, section « Apps » |
| **Module** | Un conteneur : vue complète et/ou widgets | Dans une ou plusieurs apps, et sur l'accueil |

Une app contient :

- un onglet **Vue d'ensemble** : une grille de widgets de ses modules, personnalisable comme l'accueil (5 dispositions sauvegardées) ;
- un **sous-onglet par module** qui a une vue complète ;
- un bouton ⚙ pour que l'utilisateur **ajoute ou retire des modules** de l'app.

Exemple : l'app « Projets Claude » contient les modules Projets, Suivi, Conversations et Chat.

## Déclarer une app

Une app est un fichier `src/apps/<id>.ts`, découvert automatiquement :

```ts
import type { AppDefinition } from "../core/types";

const app: AppDefinition = {
  id: "musique",
  name: "Musique",
  description: "Contrôle de la lecture et playlists.",
  icon: "🎵",
  version: "1.0.0",
  author: "TonPseudo",
  category: "médias",
  modules: ["now-playing", "playlists"], // modules ajoutés à l'installation
  defaultTab: "now-playing",             // ou "overview"
};

export default app;
```

Écris ensuite les modules (`src/modules/now-playing/`…) comme décrit dans [MODULES.md](MODULES.md), avec `apps: ["musique"]`.

## Installation et retrait

- Installer une app installe aussi ses modules.
- Retirer une app retire ses modules qui ne servent dans aucune autre app (sauf les modules installés par défaut).
- Un module installé reste disponible pour l'accueil, même hors de toute app.

## Proposer ton app

Même procédure que pour un module : fork, `npm run typecheck`, puis une pull request avec le modèle. L'équipe vérifie les modules et leurs permissions avant de l'ajouter à la Bibliothèque.
