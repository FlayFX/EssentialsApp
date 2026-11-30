# Changelog

All notable changes to this project. Format inspired by [Keep a Changelog](https://keepachangelog.com/).

## [0.6.0]
### Added
- **Drivers** module (Windows): installed drivers with old ones highlighted, Windows Update shortcut, full backup.
- **Startup & power** module (Windows): startup programs and one-click power plan switching.
- **Phone** app: Android screen mirroring and control through ADB + scrcpy, battery and storage, Wi-Fi connection.

## [0.5.0]
### Added
- **Desk**: an empty HUD-style workspace with a finer grid to arrange modules freely.
- Region screenshots (Print Screen, configurable key): freeze the screen, select an area or the full screen, annotate (arrow, shapes, text, numbered steps, pixelate), copy, save or get a temporary link.
- Captures page shows all screenshots in a grid; per-image editor with crop.
- Web demo build (`npm run build:demo`) with a mocked native core.
- Open-source files: MIT license, English README, architecture guide, issue templates, code of conduct, security policy.
### Changed
- Sidebar lists only apps; modules are placed on the Home and the Desk.
- "Widgets" are now called "modules" in the interface.
### Fixed
- First-launch defaults could overwrite the list of installed apps.

## [0.4.0]
### Added
- Discord, Social networks (13 sites), Spotify (Web API player + library + web player), Split screen and Screenshots apps.
- Embedded web pages usable as full views and on the Home.

## [0.3.0]
### Added
- Apps (tabs) and modules (containers) structure, Library with apps and modules.
- Clipboard history (`Ctrl+Shift+V`), Multi-view browser, Claude projects (launch, tracking, conversations, chat).

## [0.2.0]
### Added
- Module system with permissions, customizable Home with 5 saved layouts, themes with an in-app editor.
- Disk map, Explorer, Gallery, Tasks & calendar, Clock, Gaming overlay.

## [0.1.0]
### Added
- First version: dashboard, cleaner, launcher, system tools, Windows / macOS / Linux builds.
