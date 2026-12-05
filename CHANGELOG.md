# Changelog

All notable changes to this project. Format inspired by [Keep a Changelog](https://keepachangelog.com/).

## [0.14.3] - 2026-12-05

### Ajouté
- Spotify dans l'app, façon Spotifast : nouvel onglet principal de l'app Spotify avec ta bibliothèque (titres likés, playlists), l'accueil (récemment écouté, tes titres et artistes du moment), la recherche, les pages playlist / album / artiste, la file d'attente, les paroles synchronisées (LRCLIB) et une barre de lecture complète (aléatoire, répétition, position, volume, appareil).
- Lecture dans l'app (Windows, compte Premium) : la musique est jouée par EssentialsApp elle-même grâce à librespot, le moteur de Spotifast. Ce PC apparaît dans Spotify Connect (« EssentialsApp ») et se pilote aussi depuis le téléphone. Connexion une seule fois dans le navigateur.
- Le lecteur « En écoute » de l'Accueil suit et pilote la musique jouée dans l'app ; un clic sur la pochette ouvre Spotify dans l'app.
- Spotifast peut aussi être choisi comme lecteur externe.
- Accueil : couleur au choix pour chaque module, bouton Dispositions de retour, Sortie audio avec liste et sorties épinglées.
- Setups : tailles minimales des apps mesurées et respectées (plus de fenêtre qui déborde sur l'autre écran).

### Ajouté
- Nouvelle app YouTube, connectée à ton compte : grande recherche (avec tes recherches récentes), raccourcis vers tes recommandations, abonnements, historique, « À regarder plus tard », vidéos aimées, playlists, Shorts, directs et musique, rangée « Reprendre » avec les vidéos ouvertes dans l'app, et tendances de ton pays par catégorie (Musique, Jeux vidéo, Sport…) avec ta clé YouTube Data API.
- YouTube : lecteur intégré avec retour, suivant, actualiser, barre d'adresse (une adresse ou une recherche), « Ouvrir dans le navigateur » et un mini lecteur qui garde la vidéo dans un coin pendant que tu parcours l'accueil. Les liens « nouvel onglet » vers YouTube restent dans l'app, les autres partent dans ton navigateur.
- YouTube : modules pour l'Accueil en trois tailles (raccourcis, recherche, tendances ou vidéos à reprendre).

### Modifié
- Visionnage : les rangées YouTube et la clé YouTube passent dans l'app YouTube. Une tuile « YouTube » parmi tes plateformes ouvre l'app, et « Chercher sur YouTube » ou les bandes-annonces sans lecteur s'y ouvrent aussi. Ta clé, ton pays et ton choix « ouvrir dans le navigateur » sont repris.

### Corrigé
- Visionnage : dans une petite fenêtre, le bandeau ne passe plus sous la barre du haut ; le genre du film ne chevauche plus l'affiche ; texte du pied de page plus lisible ; « Mes sites » explique à quoi il sert quand il est vide.

## [0.14.2] - 2026-12-03

### Ajouté
- Setups : « Disposer les fenêtres visuellement ». Chaque écran est dessiné, chaque app est un rectangle à glisser et redimensionner (aimanté aux bords, au centre et aux autres fenêtres ; une bordure partagée déplace les deux fenêtres), avec des modèles (50/50, 60/40, 70/30, 3 colonnes, 1 grand + 2, 4 coins…), « Reprendre mes fenêtres actuelles » et « Essayer maintenant ».
- Nouveau module Performances (Accueil et Maintenance PC) : état du PC (Fluide, Chargé, Saturé), processeur, mémoire, carte graphique et réseau en direct, et les programmes les plus gourmands.

### Corrigé
- Accueil : un module posé contre un autre s'y colle au lieu de le pousser vers le bas, et l'aimant du centre ne l'en éloigne plus.

### Modifié
- Module Playlists : plus de bouton « Ouvrir Spotify » ni de grande barre de recherche, juste tes playlists et une petite loupe.

## [0.14.1] - 2026-12-03

### Ajouté
- Spotify › En écoute : la liste de ta playlist en cours (ou de l'album, ou de la file d'attente) à côté du lecteur, avec le titre actuel en surbrillance, la recherche dans la liste et un clic pour sauter à un titre (compte Spotify connecté ; sauter à un titre demande Premium).
- Accueil : le grand module « En écoute » affiche aussi la playlist en cours sous le lecteur.
- Visionnage : choix « Ouvrir dans l'app / le navigateur » pour YouTube.

## [0.14.0] - 2026-12-03

### Ajouté
- Nouvelle app Dessin (dans Toutes les apps, hors de la barre par défaut) : un tableau infini pour tes brouillons, schémas et explications. Déplacement (Espace + glisser, molette, clic du milieu, deux doigts) et zoom de 25 à 400 % (Ctrl + molette, pince, « Ajuster »), net à tous les zooms.
- Stylet : pression (avec courbe Douce, Normale ou Ferme), inclinaison pour le crayon, bout gomme et bouton latéral qui gomment, aperçu de la taille du pinceau au survol, mode « Stylet seulement » (la main et le doigt déplacent le tableau). Souris : pression simulée selon la vitesse (désactivable).
- Outils : sélection et lasso (déplacer, redimensionner, dupliquer, recolorer, supprimer), stylo, crayon, surligneur (derrière l'encre), gomme entière ou précise, formes (rectangle, ellipse, ligne, flèche, triangle, « Formes parfaites », reconnaissance quand tu gardes le stylo immobile), texte, post-it, image à annoter, remplissage, pipette. Raccourcis clavier pour tout (V, P, B, M, E, R, O, L, A, Y, T, N, F, I, H, G).
- Couleurs du Bento, couleurs récentes et couleur libre, 6 tailles et réglage précis, opacité, trait plein ou en tirets, remplissage.
- Fonds : Blanc (uni en mode sombre), Quadrillage, Points, Lignes de cahier, Tableau noir à la craie, Tableau blanc.
- « Mes dessins » : miniatures, tri, renommer, dupliquer, supprimer ; plusieurs pages par dessin ; enregistrement automatique sur ce PC ; annuler / rétablir (200 étapes par page).
- Export PNG (page ou sélection, fond transparent possible), SVG, copie de l'image dans le presse-papiers ; coller une image avec Ctrl+V.
- Accueil : widget « Brouillon » pour griffonner vite (stylo, gomme, effacer, ouvrir en grand) et petit widget avec le dernier dessin.
- Recherche : « Nouveau dessin » et « Mes dessins ».
- Accueil : réglage du volume de Spotify dans le lecteur (curseur et bouton muet).
- Fichiers › Musique : panneau « Nettoyer la liste » pour masquer les enregistrements datés (TRACKING, Take, Bounce…), ne garder que la dernière prise, masquer les sons de jeux, les sons de moins de 5 s (durée réglable), et tes propres dossiers ou mots (clic droit › « Masquer ce dossier »).

## [0.13.0] - 2026-12-02

### Ajouté
- Nouvelle app Jeux, à la place de Setups dans la barre : bibliothèque façon Playnite avec tous tes jeux (Steam, Epic, Xbox, Riot, GOG, Ubisoft et ceux que tu ajoutes), filtres (favoris, avec setup, récents, par boutique, jeux masqués), recherche, tri, jaquettes ou liste détaillée, taille des jaquettes.
- Fiche du jeu : grande image, bouton Jouer, favori, temps de jeu mesuré par l'app, dernière partie, renommer, changer la jaquette, ouvrir l'emplacement, masquer.
- Setups intégrés aux jeux : « Créer un setup pour ce jeu » (Discord sur le 2e écran, musique, volume…), Jouer lance le setup. Les autres setups sont dans « Setups libres ».
- 10 contours au choix pour les jeux avec setup (Néon, Or, Arc-en-ciel, Feu, Glace, Pointillés, Double trait, Coins, Pixel, Pulsation), par défaut ou jeu par jeu.
- Accueil : carrousel « Mes jeux » à la place de « Mes setups », avec ta sélection, tes dernières parties, tes favoris ou tes jeux avec setup.
- Recherche : « Lancer <jeu> » pour chaque jeu de la bibliothèque.
- Mémoire : les pages web cachées (Social, Netflix, Claude…) se mettent en veille après 10 min (réglable) et se rouvrent au même endroit ; compteur de mémoire de l'app et bouton « Libérer la mémoire » (Personnaliser › Système).
- Mode jeu automatique : pendant un jeu en plein écran, l'app se met en pause (widgets, pages web, Accueil sur le bureau, animations, index des fichiers).
- Distribution : signature Windows SignPath et publication winget prêtes à activer, dossier Microsoft Store (docs/DISTRIBUTION.md).

### Corrigé
- Barre du haut qui débordait sur les petits écrans, Échap ferme les fenêtres, bibliothèque bloquée en chargement si aucun jeu n'est trouvé, réouverture de l'app depuis le Bureau Windows.

### Modifié
- Tes setups sont gardés : ceux qui lancent un jeu sont reliés à ce jeu, le carrousel de l'Accueil est rempli avec ces jeux et tes plus récents.

## [0.12.0] - 2026-12-01

### Modifié
- Nouvelle direction artistique « Bento » sur toute l'app : tuiles de 28 px, une couleur par app et par widget, boutons en pilule, Plus Jakarta Sans et DM Mono, barre blanche avec pastilles de couleur.
- Nouveau logo « Module » (quatre tuiles, une qui se lève) : barre, icônes de l'app, favicon. Charte du logo et fichiers dans docs/brand/module/.

### Ajouté
- 10 thèmes de couleur Bento : Papier, Lavande, Menthe, Pêche, Ciel (clairs) et Nuit, Graphite, Océan, Forêt, Cerise (sombres), dans Personnaliser › Apparence.

## [0.11.0] - 2026-12-01

### Ajouté
- Maintenance PC (anciennement Performance) : gestionnaire de tâches, test de débit, état des services façon Downdetector (35 services), nettoyeur, pilotes et démarrage refaits, carte du disque façon WinDirStat.
- Visionnage : catalogue façon Netflix (films du mois, dernières sorties, Top 10, genres), Netflix / Disney+ / Prime Video et autres dans l'app, tes sites, YouTube.
- Social : navigateur à onglets façon Chrome pour WhatsApp, Instagram, TikTok, Discord, Messenger, X, Telegram… avec pastilles de messages non lus.
- Fichiers : filtres partout, fichiers techniques cachés, vues Photos, Vidéos et Musique (avec lecteur), favoris.
- Claude dans l'app avec ton compte et tout ton historique ; « claude question » dans la recherche l'ouvre.
- Personnaliser › Comptes : tous les comptes utilisés, connectés ou non.
- Setups : action « De la musique », raccourci sur le Bureau, page refaite.
- Accueil : 5 dispositions toutes prêtes, modification depuis Personnaliser.

### Modifié
- Lecteur de musique sans connexion (commandes média de Windows) ; lecture lance Spotify s'il est fermé.
- Barre épurée : Claude, Toutes les apps, Maintenance PC, Setups, Social, Visionnage.
- Moniteur : températures retirées.

### Corrigé
- Boutons qui ne répondaient plus : les commandes du cœur ne tournent plus sur le fil de la fenêtre.
- L'app se ferme vraiment quand on ferme la fenêtre ; journal des plantages dans %APPDATA%\EssentialsApp\crash.log.

## [0.10.0] - 2026-12-01

### Ajouté
- Accueil sur le Bureau Windows : l'app transparente posée sur le fond d'écran, sous les fenêtres, modules utilisables, clics sur le vide pour Windows, petite barre pour passer de l'Accueil à un Bureau, rechercher ou ouvrir l'app.
- Personnaliser regroupe tout : onglets Barre et apps, Apparence, Accueil et Bureaux, Système (mises à jour, démarrage, index, comptes, raccourcis). Barre configurable à 100 % : boutons fixes, ordre par glisser-déposer, ajout et retrait d'apps.
- Recherche : « claude ta question » (ou « ? question ») donne une réponse courte de Claude sous la barre, avec un bouton pour la réponse détaillée dans l'app Claude.
- Connexion du compte Claude (clé API, gardée sur le PC) dans l'app Claude et dans Paramètres → Comptes.
- Recherche sur le Bureau : le raccourci ouvre la recherche par-dessus les autres fenêtres, mais pas pendant un jeu en plein écran.
- Moniteur : carte graphique (utilisation, mémoire vidéo, température, consommation, ventilateur, fréquences), températures et ventilateurs (via LibreHardwareMonitor), cœurs, réseau, programmes gourmands.
- Module « Messages & réseaux » : Discord, WhatsApp, Instagram, TikTok (et Messenger, Telegram, Snapchat, X en option) dans un seul module.
- Page « Toutes les apps » en grandes cartes, avec un interrupteur pour choisir les apps de la barre du haut.
- Plusieurs Bureaux, à ajouter, renommer et supprimer.
- Verre : l'app peut devenir translucide (Mica, Acrylique ou simple transparence), avec l'opacité du fond et des panneaux réglables dans Personnaliser.
- Pense-bête : choix de la couleur.
- Accueil et Bureaux : menu « Aligner » (centrer l'ensemble, centrer chaque ligne, coller à gauche / à droite / au centre, répartir l'espace, combler les trous), bouton pour centrer un module, ligne du milieu et aimant pendant le déplacement.

### Modifié
- Paramètres : plus d'erreurs quand une réponse lente (git, index) arrive après avoir changé de page ; l'état des nouveautés s'affiche tout de suite.
- Carte Spotify : pochette plus petite, plus de barre de défilement.

## [0.9.0]
### Added
- **Automatic updates**: the app checks GitHub Releases at startup and every 6 hours, downloads the signed update, installs it and restarts. Can be turned off in Customize → Updates, with a "Check now" button (also in the Ctrl+K search).
- Windows: a single per-user setup `.exe` (NSIS, no administrator rights needed, so updates install silently).
- Release workflow: pushing a `v*` tag builds, signs and publishes the release with `latest.json`.
- 5 more themes: Rouge, Néon, Violet, Forêt, Sable.
- Spotify on the Home: open the Spotify app from EssentialsApp, last 3 playlists played, search, pinned playlists. Playing starts Spotify on the PC if no device is active.
- Option to start EssentialsApp with the computer (Customize → Home and startup).
- **Audio output** module: switch the computer's sound between headset, speakers or any output in one click (Windows, Linux; macOS with SwitchAudioSource).
- New setup steps: **app volume** (e.g. Spotify at 10 %, applied as soon as the app plays sound), **audio output**, **Spotify playlist** (with an optional volume).
- Centered search palette (Ctrl+K) like FX Console, and every shortcut can be changed in Customize → Keyboard shortcuts, including global ones (quick search, clipboard, capture, clip, record).
- Home: setups in a **Netflix-style carousel** across the top (big cards, arrows, wheel or drag), with each game's artwork found automatically (Steam covers, or a Steam store search by game name) or a picture you choose in the setup editor; coloured banner otherwise.
- Spotify card: choose **where Spotify plays** — a single output of this PC just for Spotify (headset while the game stays on the speakers; Windows per-app output, PulseAudio on Linux) or another Spotify device (phone, speaker).
- **Settings** page (gear icon): updates, start with the computer, keyboard shortcuts, file index, accounts, about. Customize now only holds the look.
- When the app runs from the source code: **Get the latest changes** button (git pull, then npm install if needed; the dev server reloads or rebuilds by itself), a dot on Settings when changes are waiting (checked every 30 min), optional automatic pull, and a Desktop / startup launcher that starts the app without a console window.
- Setups: **pick an app or a game** from lists instead of browsing: installed games detected automatically (Steam, Epic Games, Riot, Xbox / Microsoft Store, GOG, Ubisoft Connect, with Steam covers), recently run apps (Windows UserAssist history) and all Start menu apps, with search. "Spotify + a playlist" in one pick (music starts at the same time as the game). Quick buttons: add a game, add an app, add Spotify. **Duplicate** a setup.
- **My files** is now a real file browser: recent files and folders in a Windows-like icon grid (small, medium, large or detailed list), photo and video previews, a built-in viewer (← →), right-click menu (open, location, cut, copy, paste, copy path, extract, rename, delete to the Recycle Bin, properties), Ctrl+C / X / V, Delete, F2, drag files out to other apps and drop files into the open folder. Copy / paste works with Windows Explorer too.
- Archives: .zip extracted natively; .rar / .7z with 7-Zip if installed, otherwise Windows' built-in tar.
- Windows recent files now point to the real files instead of their shortcuts.
- Customize: "Apps in the bar" highlighted at the top, with the same line icons as the bar and a live preview.

## [0.8.0]
### Added
- **Audio mixer** module (like EarTrumpet): master volume and per-app volume with live levels (Windows Core Audio; PulseAudio / PipeWire on Linux; master volume only on macOS). On the Home by default.
- **Instant file search** (like Everything): a native in-memory index of every file name on the internal drives, rebuilt every 20 minutes; `ext:`, `dossier:` and path filters; new *File search* tab in the Files app.
- The `Ctrl+K` search now indexes the app itself: pages, apps and their tabs, setups, quick actions, themes, settings, tasks, sticky note lines and clipboard history, then files on the PC. `Ctrl+Enter` shows a file in its folder.
- New design: floating top bar (default), Sora font, rounded cards, line icons instead of emoji in the navigation.
- Global search (`Ctrl+K`) in the bar: pages, apps, modules, setups, folders and recent files, keyboard navigation.
- 2 themes matching the mockup: Sombre (default) and Clair. Themes can now set optional colours for the floating bar, the music player, the sticky note and soft buttons.
- **Sticky note** module (Pense-bête) and a new **My files** home module (This PC, Downloads, Documents, Pictures, recent files).
- Default Home: setup buttons, Spotify player, sticky note and files. The Desk stays empty until you add modules, with a clear empty state.
### Changed
- Clearer names: Performance, Agenda, Multi-view, Side by side, Captures, Photo, Montage, Downloader, Recorder, Social; Mood Auto is now **Setups**.
- The Desk uses the same design as the Home (the HUD style is gone).
### Removed
- The old themes (Minuit, Néon, Forêt, Crépuscule, Clair v1).

## [0.7.0]
### Added
- **Customize** page: sidebar position (left, right, top, bottom) and style, which apps it shows and in which order, interface size, spacing, font, accent colour, corners, module opacity / blur / gap / title bar / border / shadow, custom wallpapers for Home and Desk, start page, quick styles, full settings export / import.
- **Mood Auto** app: one-click scenarios that launch apps and games, place each window on a chosen screen and zone, minimize the others or close apps, wait, switch power plan or open an EssentialsApp page; per-mood hotkeys and run at startup; ready-made templates; Mood launcher module for the Home and Desk.
- **Photo editor**: adjustments and filters (pixel-exact on every system), crop, rotate, flip, resize, drawing and text, PNG / JPEG / WebP export.
- **Video editor** (FFmpeg): trim, split, reorder, speed, volume, export to MP4, WebM, GIF or MP3.
- **Video downloader** (yt-dlp): video or audio with quality choice and progress.
- **Screen recording & clips** (FFmpeg): record the screen with optional audio, and a replay buffer that saves the last seconds as a clip (Alt+F9 / Alt+F10 by default).
- Configurable global hotkeys for every action; one-click install of FFmpeg and yt-dlp on Windows (WinGet).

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
