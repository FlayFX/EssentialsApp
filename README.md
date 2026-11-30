# EssentialsApp

Boîte à outils tout-en-un pour PC — **Windows** en priorité, puis **macOS** et **Linux**.

Construite avec [Tauri 2](https://tauri.app) : interface en HTML/TypeScript, cœur en Rust. L'app est légère (quelques Mo) et rapide.

## Fonctionnalités

| Module | État |
|---|---|
| Tableau de bord (CPU, mémoire, disques, système) | ✅ |
| Nettoyage des fichiers temporaires | ✅ |
| Lanceur d'applications / jeux / dossiers | ✅ |
| Utilitaires (raccourcis vers les outils du système) | ✅ |
| Pilotes (liste, mises à jour, sauvegarde) | 🔜 |
| Optimisation (démarrage, alimentation, services) | 🔜 |

## Télécharger

Chaque push sur `main` compile l'app pour les 3 systèmes via GitHub Actions.
Va dans l'onglet **Actions** → dernier run **Build** → section **Artifacts** :

- `EssentialsApp-windows-latest` → installateur `.exe` / `.msi`
- `EssentialsApp-macos-latest` → `.dmg`
- `EssentialsApp-ubuntu-22.04` → `.deb` / `.AppImage`

Pour publier une version : créer un tag `vX.Y.Z` (une release en brouillon est créée).

## Développer en local

Prérequis : [Node.js](https://nodejs.org) LTS, [Rust](https://rustup.rs) et les [prérequis Tauri](https://tauri.app/start/prerequisites/).

```bash
npm install
npm run tauri dev     # lance l'app en mode développement
npm run tauri build   # produit l'installateur
```

## Structure

```
src/              Interface (TypeScript + CSS)
src-tauri/src/
  system.rs       Infos système (tableau de bord)
  cleaner.rs      Analyse et nettoyage des fichiers inutiles
  tools.rs        Lanceur et outils système
```

## Sécurité

- Le nettoyage ne supprime que dans une liste fermée de dossiers définie côté Rust : l'interface ne peut pas envoyer de chemin arbitraire.
- Seuls les fichiers non modifiés depuis plus de 24 h sont supprimés.
- Les outils système lançables sont une liste fixe par OS.
