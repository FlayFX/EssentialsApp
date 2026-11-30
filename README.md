# EssentialsApp

Boîte à outils tout-en-un et modulaire pour PC : **Windows** en priorité, puis **macOS** et **Linux**.

- **Modulaire** : installe seulement les modules que tu veux depuis la Bibliothèque intégrée.
- **Accueil personnalisable** : place les widgets de tes modules, déplace-les, étire-les, et garde jusqu'à 5 dispositions.
- **Thèmes** : 5 thèmes inclus, un éditeur intégré, et l'import / export de fichiers.
- **Open source** : chacun peut créer et proposer ses modules et ses thèmes.

Construite avec [Tauri 2](https://tauri.app) : interface en TypeScript, cœur en Rust. L'app est légère et rapide.

## Modules

| Module | Page | Widgets | État |
|---|---|---|---|
| 📊 Système | ✅ | S · M · L | ✅ |
| 🧹 Nettoyage & optimisation | ✅ | S · M | ✅ (pilotes, démarrage : à venir) |
| 💽 Disque (carte de l'espace occupé) | ✅ | S · M | ✅ |
| 🚀 Lanceur | ✅ | S · M · L | ✅ |
| 📁 Explorateur (dossiers, fichiers récents) | ✅ | S · M · L | ✅ |
| 🎮 Outils de jeu (viseur, infos à l'écran) | ✅ | S | ✅ (compteur FPS : à venir) |
| ✅ Tâches & calendrier | ✅ | S · M · L | ✅ |
| 🖼️ Galerie | ✅ | S · M · L | ✅ |
| 🕒 Horloge | ✅ | S · M | ✅ |
| ✳️ Projets Claude | – | – | 🔜 |
| 📱 Téléphone (Android) | – | – | 🔜 |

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
  core/            Registre des modules, thèmes, permissions, stockage, UI
  pages/           Accueil (HUD), Bibliothèque, Thèmes
  modules/<id>/    Un dossier par module (découverts automatiquement)
  overlay.ts       Fenêtre transparente des outils de jeu
themes/            Thèmes JSON (découverts automatiquement) + schéma
src-tauri/src/     Commandes natives en Rust
docs/              Guides pour créer modules et thèmes
```

## Contribuer

- Créer un module : [docs/MODULES.md](docs/MODULES.md)
- Créer un thème : [docs/THEMES.md](docs/THEMES.md)
- Règles générales : [CONTRIBUTING.md](CONTRIBUTING.md)
