# Contributing to EssentialsApp

Thanks for wanting to help! EssentialsApp is designed so that anyone can extend it.
*(Version française plus bas.)*

## What you can contribute

- **A module** — see [docs/MODULES.md](docs/MODULES.md)
- **An app** (a tab grouping modules) — see [docs/APPS.md](docs/APPS.md)
- **A theme** — see [docs/THEMES.md](docs/THEMES.md)
- Bug fixes, translations, documentation, ideas

Not sure where to start? Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), then look at the issues labelled **good first issue**.

## Setup

1. Install [Node.js](https://nodejs.org) LTS, [Rust](https://rustup.rs) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).
2. Then:

```bash
npm install
npm run tauri dev
```

## Before opening a pull request

```bash
npm run typecheck                          # TypeScript
cd src-tauri && cargo fmt && cargo check   # Rust
```

- One topic per pull request, with a short description and a screenshot for anything visual.
- Fill in the pull request template checklist.

## Review

Every module, app and theme is reviewed before it is merged. For modules we look first at the requested **permissions**, **privacy** (no data sent anywhere without a clear reason), **safety** (every displayed value goes through `esc()`), and how it looks with light and dark themes.

## Code style

- TypeScript: no framework, small functions, French UI strings for now, comments that explain *why*.
- Rust: `cargo fmt`, one file per feature, errors returned as readable `String`s.
- Keep dependencies few; explain any new one in the pull request.

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE) and that you follow the [Code of conduct](CODE_OF_CONDUCT.md).

---

## En français

Merci de vouloir participer ! Tu peux proposer un **module**, une **app**, un **thème**, des corrections, des traductions ou des idées.

1. Installe Node.js LTS, Rust et les prérequis Tauri, puis `npm install` et `npm run tauri dev`.
2. Avant une pull request : `npm run typecheck` et `cd src-tauri && cargo fmt && cargo check`.
3. Remplis la checklist du modèle de pull request.

Chaque contribution est relue : permissions demandées, respect de la vie privée, sécurité de l'affichage (`esc()`), rendu en thème clair et sombre.
