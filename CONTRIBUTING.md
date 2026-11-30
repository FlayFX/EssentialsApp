# Contribuer à EssentialsApp

Merci de vouloir participer ! EssentialsApp est open source et pensé pour que chacun puisse l'étendre.

## Ce que tu peux proposer

- **Une app** : voir [docs/APPS.md](docs/APPS.md)
- **Un module** : voir [docs/MODULES.md](docs/MODULES.md)
- **Un thème** : voir [docs/THEMES.md](docs/THEMES.md)
- Des corrections de bugs, des traductions, des améliorations

## Mettre en place l'environnement

1. Installe [Node.js](https://nodejs.org) LTS, [Rust](https://rustup.rs) et les [prérequis Tauri](https://tauri.app/start/prerequisites/).
2. Puis :

```bash
npm install
npm run tauri dev
```

## Avant d'ouvrir une pull request

```bash
npm run typecheck                         # TypeScript
cd src-tauri && cargo fmt && cargo check  # Rust
```

## Revue

Chaque module ou thème est relu par l'équipe avant d'être fusionné. Pour un module, on regarde en priorité les permissions demandées, la sécurité (pas de données envoyées sans raison, `esc()` sur l'affichage) et la compatibilité avec les thèmes.
