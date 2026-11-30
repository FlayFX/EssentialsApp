# Architecture

This page explains how EssentialsApp is put together, so you can find your way in the code in a few minutes.
*(Version française plus bas.)*

## The big picture

```
┌──────────────────────── Window (Tauri) ────────────────────────┐
│  Sidebar: Home · Desk · Apps…            Library · Themes      │
│ ┌────────────────────────────────────────────────────────────┐ │
│ │  Page: Home / Desk (module grid)  or  App (module tabs)   │ │
│ │     ┌ module ┐ ┌ module ┐ ┌ module ┐  ← src/modules/<id>   │ │
│ └────────────────────────────────────────────────────────────┘ │
└───────────────────────────┬────────────────────────────────────┘
                            │ ctx.invoke("command", args)   (checked against permissions)
                            ▼
                 Rust core  (src-tauri/src/*.rs)
     system info · files · cleaner · clipboard · screenshots · web views · …
```

- **Frontend** (`src/`): TypeScript, no framework. Each view is a function that receives an HTML element and fills it.
- **Backend** (`src-tauri/`): Rust, one file per feature. Each `#[tauri::command]` is callable from the frontend.
- **Glue**: modules never call the backend directly. They go through `ctx.invoke`, which refuses any command not covered by a permission declared in the module's manifest (`src/core/permissions.ts`).

## Key files

| File | Role |
|---|---|
| `src/main.ts` | Starts the app, draws the sidebar, routes between pages |
| `src/core/types.ts` | Public contracts: `EssentialsModule`, `AppDefinition`, `ModuleContext`, `ThemeDefinition` |
| `src/core/registry.ts` | Discovers apps and modules, tracks what is installed, builds each module's `ctx` |
| `src/core/permissions.ts` | Native command → permission table |
| `src/core/themes.ts` | Loads `themes/*.json`, applies a theme as CSS variables |
| `src/pages/board.ts` | The free-form module grid used by Home and Desk (gridstack) |
| `src/pages/app.ts` | An app page: one tab per module |
| `src/pages/library.ts` | Install / remove apps and modules |
| `src/shared/webpane.ts` | Embeds a real web page (native webview) over any HTML element |
| `src-tauri/src/lib.rs` | Creates the window, registers plugins, shortcuts and commands |

## Lifecycle of a module view

1. The registry finds `src/modules/<id>/index.ts` at build time (`import.meta.glob`).
2. When the view is shown, the app calls `full(el, ctx)` or `widgets.small|medium|large(el, ctx)`.
3. The view may return a **cleanup function**; it is called when the view disappears (page change, module removed or resized).
4. On the Home and the Desk, the format (small / medium / large) is picked from the space the module actually takes.

## Windows created by the app

| Label | Purpose |
|---|---|
| `main` | The app (a window holding several webviews: the UI plus embedded web pages) |
| `overlay` | Transparent, click-through game overlay (crosshair, stats) |
| `clipboard-popup` | Small clipboard history popup (`Ctrl+Shift+V`) |
| `capture-overlay` | Frozen screen for region screenshots (Print Screen) |

## Data storage

Everything is stored locally: `localStorage` for settings, layouts and module data (keys start with `essentials.`), and the app data folder for the clipboard history. Screenshots go to `Pictures/Screenshots/EssentialsApp`.

---

## En français

- **Interface** (`src/`) : TypeScript sans framework. Chaque vue est une fonction qui remplit un élément HTML.
- **Cœur natif** (`src-tauri/`) : Rust, un fichier par fonctionnalité ; chaque `#[tauri::command]` est appelable depuis l'interface.
- **Lien entre les deux** : un module passe toujours par `ctx.invoke`, qui refuse toute commande non couverte par une permission déclarée dans son manifeste.
- **Apps** : `src/apps/<id>.ts`. **Modules** : `src/modules/<id>/index.ts`. **Thèmes** : `themes/<id>.json`. Tout est découvert automatiquement.
- **Accueil et Bureau** : grilles libres (`src/pages/board.ts`). Le format du module (petit / moyen / grand) suit la place qu'il occupe.
- **Données** : tout reste sur le PC (`localStorage`, dossier de données de l'app, `Images/Screenshots/EssentialsApp`).

Guides détaillés : [MODULES.md](MODULES.md) · [APPS.md](APPS.md) · [THEMES.md](THEMES.md).
