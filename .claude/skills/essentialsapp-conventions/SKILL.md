---
name: essentialsapp-conventions
description: Conventions of the EssentialsApp codebase (Tauri 2 + vanilla TypeScript, Bento design, French UI). Load before writing or reviewing any code in this repository.
---

# EssentialsApp — how we build

## Stack
- Tauri 2. Rust backend in `src-tauri/src` (`#[tauri::command]`), frontend vanilla TypeScript + Vite in `src/`.
- Modules: `src/modules/<id>/index.ts` export an `EssentialsModule` (see `src/core/types.ts`); apps: `src/apps/<id>.ts` list module ids. Both are auto-discovered.
- Modules call native code only through `ctx.invoke(cmd, args)`; every command must be mapped to a permission in `src/core/permissions.ts` and the module must declare it. Core code (`src/main.ts`, `src/pages/*`, `src/shared/*`) may use `invoke` from `@tauri-apps/api/core` directly.
- Settings: `src/core/settings.ts` (`getSettings`, `updateSettings`). Storage: `src/core/storage.ts` (`load`/`save`, keys prefixed `essentials.`).
- One-time upgrades for existing installs go in `src/main.ts` as `if (!load("migrations.<name>")) { …; save("migrations.<name>", true) }`.

## Rust rules (stability)
- Every new command is `pub async fn`; heavy work in `tauri::async_runtime::spawn_blocking`. Sync commands run on the UI thread and freeze or deadlock the app on Windows (especially anything creating a window/webview).
- No `unwrap()`/`expect()` on runtime data. Windows child processes use `creation_flags(0x0800_0000)` (CREATE_NO_WINDOW).
- Windows code under `#[cfg(windows)]` with a fallback. Always run `cargo check` AND `cargo check --target x86_64-pc-windows-gnu`.

## Design: « Bento »
- Global layer `src/bento.css`. Tiles radius 28 px, pill buttons/chips/inputs, soft warm shadows, Plus Jakarta Sans (titles 800, body 500) + DM Mono for small labels/figures.
- Colours only from theme variables: `--bg --surface --text --muted --accent --accent-text --chip --border --ok --warn --danger --player --note`; per-app colours `--c-*` (see top of `bento.css`). 10 themes in `themes/*.json` (5 light, 5 dark) — check both modes.
- No emoji as UI icons in new work: use line icons from `src/core/icons.ts`. Text contrast ≥ 4.5:1. Real `<button>`/`<label>`; `aria-label` on icon buttons.
- Module CSS: a `style.css` next to the module, imported by it, or append to `bento.css`.

## Copy
- French, informal « tu », short and plain, no jargon. Never invent numbers.

## Verify before handing back
- `npx tsc --noEmit -p .`, `npm run build`, `npm run build:demo`.
- The web demo (`dist-demo/demo.html`) uses a mocked backend in `src/demo/tauri-mock.ts`: add realistic mocks for new commands, then screenshot with Playwright (`require('playwright')`, `chromium.launch()`, script in a scratch folder outside the repo) and LOOK at the result in a light and a dark theme.

## Git
- Commit as `git -c user.name=FlayFX -c user.email=FlayFX@users.noreply.github.com commit`, English message ending with:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01Y9U4zs2YKWqQrMUzpkDyGg`.
- Never commit secrets. Releases: bump version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `index.html`, `demo.html`, add a CHANGELOG entry, then run the Release workflow.
