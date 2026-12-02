<div align="center">

# EssentialsApp

**An all-in-one, modular desktop toolbox — Windows first, then macOS and Linux.**

Install only the apps you need, arrange modules on your own Home and HUD-style Desk, theme everything, and build your own modules.

[![Build](https://github.com/FlayFX/EssentialsApp/actions/workflows/build.yml/badge.svg)](https://github.com/FlayFX/EssentialsApp/actions/workflows/build.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-informational)
![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri%202-24c8db)

🇫🇷 [Lire en français](README.fr.md)

</div>

---

## What is it?

EssentialsApp gathers the small tools you use every day in one light app (a few MB, built with Tauri: a Rust core and a TypeScript interface).

It is built from three simple pieces:

| Piece | What it is | Where you see it |
|---|---|---|
| **App** | A tab that groups modules (e.g. *Spotify*, *Captures*) | The floating top bar (or a sidebar) |
| **Module** | A container: a full view and/or a small, medium and large format | Inside apps, and on the Home and the Desk |
| **Theme** | Colours, corners, font and wallpaper, as a JSON file | Themes page |

- **Floating top bar** with a global search (`Ctrl+K`): everything in the app (apps, tabs, setups, actions, settings, tasks, notes, clipboard) plus every file on your drives, instantly, like Everything.
- **Audio mixer** on the Home, like EarTrumpet: the volume of each app, with live levels.
- **7 themes**: Sombre (default), Clair, Rouge, Néon, Violet, Forêt and Sable, plus any theme you create or import.
- **Customize everything**: floating bar, or a bar on the left, right, top or bottom; choose and order the apps it shows; interface size, spacing, font, accent, corners, module transparency and blur, your own wallpapers, start page, export / import of all settings.
- **Home** and **Desk** are free-form grids: drag, stretch, and save up to 5 layouts each. The Desk uses a finer grid and stays empty until you fill it.
- The **Library** lets you install and remove apps and modules. Community modules are added after review.

> ℹ️ The interface is currently in **French**. Translations are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Apps included

| App | Modules | Status |
|---|---|---|
| 🛠️ Performance | Monitor · Cleaner · Drivers (list, updates, backup) · Startup & power · Disk map | ✅ |
| 📁 Files | My files (This PC, Downloads, Documents, recent files) · Instant file search (like Everything) · Gallery · Disk map | ✅ |
| 🗓️ Agenda | Tasks · Sticky note · Calendar · Clock | ✅ |
| 🎮 Gaming | Launcher · Crosshair overlay · FPS counter overlay | ✅ (in-game FPS: planned) |
| ✳️ Claude | Launch projects · Time & progress (Git) · Claude Code conversations · Chat (Claude API) | ✅ |
| 🌐 Multi-view | 1–9 web pages in a grid, refresh all, sessions | ✅ |
| 💬 Discord | Full client, a pinned channel on the Home | ✅ |
| 🌍 Social | X · YouTube · TikTok · Instagram · Facebook · Snapchat (+ Reddit, Twitch, LinkedIn, Threads, Bluesky, WhatsApp) | ✅ |
| 🎧 Spotify | Player (Web API) · Library · Web player | ✅ |
| ◧ Side by side | 2–4 apps or web pages side by side | ✅ |
| 📸 Captures | Print Screen → region or full screen, annotations, copy, temporary link | ✅ |
| 🪄 Setups | One-click scenarios (like iOS Shortcuts): launch apps and games, place each window on a chosen screen and zone, minimize or close the rest, hotkeys | ✅ |
| 🎨 Photo | Adjustments, filters, crop, rotate, resize, drawing and text, PNG/JPEG/WebP export | ✅ |
| 🎞️ Montage | Trim, split, reorder, speed, volume; export MP4, WebM, GIF or MP3 (FFmpeg) | ✅ |
| ⬇️ Downloader | Video or audio from YouTube, TikTok, X, Twitch and 1,000+ sites (yt-dlp) | ✅ |
| 🎥 Recorder | Record the screen, keep the last seconds as a clip with a hotkey (Alt+F10) | ✅ |
| 📱 Phone | Android screen mirroring and control (scrcpy), battery, storage, USB or Wi-Fi | ✅ |

Standalone module: 📋 **Clipboard history** (like Windows + V, shortcut `Ctrl+Shift+V`).

## Download

Get the latest version from **[Releases](https://github.com/FlayFX/EssentialsApp/releases/latest)**: `EssentialsApp_x.y.z_x64-setup.exe` on Windows, `.dmg` on macOS, `.AppImage` / `.deb` on Linux.
**The app updates itself**: it checks at startup and every 6 hours, downloads the new version, checks its signature and restarts (can be turned off in *Customize → Updates*).

Test builds of every push to `main` are in the **Actions** tab → latest **Build** run → **Artifacts**.

Tagged versions (`v1.2.3`) also create a draft **Release**.

> The installers are not code-signed yet, so Windows SmartScreen may show a warning ("More info" → "Run anyway").

## Try it in a browser

A web demo with fake data runs the same interface without the native features:

```bash
npm install
npm run build:demo   # → dist-demo/demo.html, open it in any browser
```

## Memory use (RAM)

Every embedded web page (Social, Streaming, Claude, Multi-view…) is a real browser view: **WebView2**, i.e. Chromium, on Windows. Each one costs memory, so EssentialsApp keeps it under control:

- web pages are created only when they are first shown;
- a page hidden for more than 10 minutes (5, 10, 30 min or never, in *Customize › System*) is closed after remembering its address, and reopened at the same address when you come back (while asleep, its unread badge in Social stops updating);
- *Customize › System › Free memory* puts every hidden page to sleep right away;
- **game mode**: while a full-screen game (or video) runs, the app pauses itself: web pages and the Desktop layer hidden, no widget refresh, file indexing postponed.

**How to measure it yourself** (we don't publish numbers: they depend on the pages you open):

1. In the app: *Customize › System* shows the memory of EssentialsApp **and all its child processes** (the `msedgewebview2.exe` processes of the web pages), refreshed every 5 s, plus the number of open web pages. The *Monitor* page shows the same figure.
2. In Windows Task Manager › *Processes*: expand **EssentialsApp**; the WebView2 processes are listed under it.
3. In PowerShell, the same sum as the app (working set of the process tree):

```powershell
$app = Get-Process essentialsapp | Select-Object -First 1
$all = Get-CimInstance Win32_Process
function Tree($id) { $all | Where-Object ParentProcessId -eq $id | ForEach-Object { $_; Tree $_.ProcessId } }
$tree = @($all | Where-Object ProcessId -eq $app.Id) + @(Tree $app.Id)
"{0} processes, {1:N0} MB" -f $tree.Count, (($tree | Measure-Object WorkingSetSize -Sum).Sum / 1MB)
```

The working set counts memory shared between processes once per process, so it is higher than Task Manager's *Memory* column (private working set). Compare like with like: measure, click *Free memory*, wait a few seconds, measure again.

## Develop

Requirements: [Node.js](https://nodejs.org) LTS, [Rust](https://rustup.rs) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```bash
npm install
npm run tauri dev      # run the app with hot reload
npm run typecheck      # check the TypeScript code
npm run tauri build    # build an installer for your system
```

## Project structure

```
src/
  core/            Registry of apps & modules, themes, permissions, storage, UI helpers
  pages/           Module grid (Home / Desk), app page, Library, Themes
  apps/<id>.ts     One file per app (auto-discovered)
  modules/<id>/    One folder per module (auto-discovered)
  shared/          Code shared by several modules
  demo/            Mocked native core for the web demo
themes/            JSON themes (auto-discovered) + JSON schema
src-tauri/src/     Native commands in Rust
docs/              Guides (architecture, apps, modules, themes)
```

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the big picture.

## Contribute

- Create a module: [docs/MODULES.md](docs/MODULES.md)
- Create an app: [docs/APPS.md](docs/APPS.md)
- Create a theme: [docs/THEMES.md](docs/THEMES.md)
- General rules: [CONTRIBUTING.md](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md)

Ideas and bugs: open an [issue](https://github.com/FlayFX/EssentialsApp/issues/new/choose).

## Privacy

EssentialsApp has no account, no analytics and no server. Your data (layouts, tasks, clipboard history…) stays on your computer. Network access only happens when you use a feature that needs it (web modules, Spotify, Claude chat, temporary image links), and each module declares its permissions in the Library.

## License

[MIT](LICENSE) © FlayFX and contributors.
