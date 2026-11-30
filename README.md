# EssentialsApp

Boîte à outils tout-en-un et modulaire pour PC : **Windows** en priorité, puis **macOS** et **Linux**.

- **Apps et modules** : une app est un onglet qui regroupe des modules (des conteneurs). Tu installes ce que tu veux depuis la Bibliothèque, et tu ajoutes ou retires les modules d'une app.
- **Accueil personnalisable** : place n'importe quel module, déplace-les, étire-les, et garde jusqu'à 5 dispositions. La vue d'ensemble de chaque app fonctionne de la même façon.
- **Thèmes** : 5 thèmes inclus, un éditeur intégré, et l'import / export de fichiers.
- **Open source** : chacun peut créer et proposer ses apps, ses modules et ses thèmes.

Construite avec [Tauri 2](https://tauri.app) : interface en TypeScript, cœur en Rust.

## Apps

| App | Modules | État |
|---|---|---|
| 🛠️ Système & optimisation | Système · Nettoyage & optimisation · Disque | ✅ (pilotes, démarrage : à venir) |
| 📁 Fichiers | Explorateur · Galerie · Disque | ✅ |
| 🗓️ Organisation | Tâches · Calendrier · Horloge | ✅ |
| 🎮 Gaming | Lanceur · Viseur · Infos à l'écran | ✅ (compteur FPS : à venir) |
| ✳️ Projets Claude | Projets (lancement) · Suivi (temps, avancée, Git) · Conversations (Claude Code, claude.ai) · Chat (API Claude) | ✅ |
| 🌐 Navigateur multi-vues | Multi-vues web (1 à 9 pages, actualisation groupée ou automatique, sessions) | ✅ |
| 💬 Discord | Discord (client complet ; sur l'accueil, un salon épinglé) | ✅ |
| 🌍 Réseaux sociaux | X · YouTube · TikTok · Instagram · Facebook · Snapchat (+ Reddit, Twitch, LinkedIn, Threads, Bluesky, WhatsApp dans la Bibliothèque) | ✅ |
| 🎧 Spotify | Lecteur Spotify (API : titre en cours, contrôles, appareils) · Bibliothèque Spotify (playlists, recherche) · Spotify Web | ✅ |
| ◧ Écran partagé | 2 à 4 apps ou pages web côte à côte, séparateurs ajustables | ✅ |
| 📸 Captures d'écran | **Impr. écran** (touche au choix) : zone ou écran entier façon Lightshot, annotations façon Greenshot (flèche, formes, texte, numéros, floutage, recadrage), copie, enregistrement, lien temporaire | ✅ |
| 📱 Téléphone | Téléphone (Android) | 🔜 |

Modules autonomes (pour l'accueil) : 📋 **Presse-papiers** (historique comme Windows + V, raccourci **Ctrl+Maj+V**).

Les modules « site web » (Discord, réseaux sociaux, Spotify Web) affichent le vrai site dans une vue intégrée : en vue complète, dans l'écran partagé ou comme module sur l'accueil (version mobile du site en petit format). La connexion à chaque site est gardée d'une session à l'autre.

### Spotify : Client ID

Le lecteur utilise l'API Web Spotify (connexion PKCE, sans secret). Il faut un **Client ID** créé sur [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) avec la Redirect URI `http://127.0.0.1:43821/callback`. Les mainteneurs peuvent l'inscrire dans `DEFAULT_CLIENT_ID` (`src/shared/spotify.ts`) ; sinon chaque utilisateur le saisit dans l'app. Le contrôle de la lecture demande un compte Premium.

## Télécharger

Chaque push sur `main` compile l'app pour les 3 systèmes via GitHub Actions.
Pour récupérer les installateurs : onglet **Actions** → dernier run **Build** → section **Artifacts** (`.exe` / `.msi`, `.dmg`, `.deb` / `.AppImage`).

Pour publier une version, pousse un tag `vX.Y.Z` : une release est créée en brouillon.

## Développer

```bash
npm install
npm run tauri dev      # lance l'app en mode développement
npm run tauri build    # produit l'installateur
```

## Structure

```
src/
  core/            Registre des apps et modules, thèmes, permissions, stockage, UI
  pages/           Grille de modules (accueil / vue d'ensemble), page d'app, Bibliothèque, Thèmes
  apps/<id>.ts     Une app par fichier (découvertes automatiquement)
  modules/<id>/    Un dossier par module (découverts automatiquement)
  shared/          Code partagé entre modules
  overlay.ts       Fenêtre transparente des outils de jeu
  clipboard-popup.ts  Petite fenêtre Ctrl+Maj+V
themes/            Thèmes JSON (découverts automatiquement) + schéma
src-tauri/src/     Commandes natives en Rust
docs/              Guides pour créer modules et thèmes
```

## Contribuer

- Créer une app : [docs/APPS.md](docs/APPS.md)
- Créer un module : [docs/MODULES.md](docs/MODULES.md)
- Créer un thème : [docs/THEMES.md](docs/THEMES.md)
- Règles générales : [CONTRIBUTING.md](CONTRIBUTING.md)
