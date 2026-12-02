# Politique de confidentialité — EssentialsApp

*Dernière mise à jour : 2 décembre 2026 · English version below.*

EssentialsApp est une app open source (licence MIT) publiée par FlayFX. Cette page explique ce que l'app fait de tes données. En bref : **nous ne collectons rien**.

## Ce que nous collectons

**Rien.** EssentialsApp n'a ni compte, ni serveur, ni statistiques d'utilisation, ni publicité, ni outil de suivi. Aucune donnée n'est envoyée à FlayFX ou aux contributeurs du projet.

## Ce qui reste sur ton ordinateur

- Tes réglages, dispositions, tâches, notes, setups et l'historique du presse-papiers sont enregistrés **uniquement sur ton PC** (stockage local de l'app).
- Les clés et jetons que tu ajoutes (par exemple ta clé d'API Claude ou ta connexion Spotify) sont gardés **localement** sur ton PC. Ils ne sont envoyés qu'au service concerné, quand tu utilises la fonction correspondante.
- L'index de recherche de fichiers ne contient que des noms de fichiers ; il est gardé **en mémoire** et n'est jamais envoyé.
- En cas de plantage, un journal technique est écrit **sur ton PC** (`%APPDATA%\EssentialsApp\crash.log` sous Windows). Il n'est jamais envoyé automatiquement ; tu peux le joindre toi-même à un signalement si tu le souhaites.

## Quand l'app se connecte à Internet

Seulement quand tu utilises une fonction qui en a besoin :

- **Pages web intégrées** (Social, Visionnage, Claude, Multi-vues, Spotify…) : ces sites s'affichent dans l'app comme dans un navigateur (WebView2 de Microsoft sous Windows). Ils ont leurs propres conditions et **leur propre politique de confidentialité** ; leurs cookies sont gardés sur ton PC, dans le profil de l'app.
- **Services que tu connectes** (Spotify, API Claude…) : les requêtes partent de ton PC vers ces services, avec tes identifiants.
- **Mises à jour** : l'app vérifie sur GitHub (github.com) s'il existe une nouvelle version. Cette vérification peut être désactivée dans Personnaliser › Système.
- **Fonctions à la demande** : test de débit (Cloudflare), état des services en ligne, téléchargement d'outils (FFmpeg, yt-dlp), lien temporaire pour une capture d'écran (uniquement si tu cliques sur ce bouton : l'image est alors envoyée à un hébergeur temporaire).

Chaque module indique ses permissions dans la Bibliothèque de l'app.

## Enfants

L'app ne collecte aucune donnée, y compris sur les enfants. Les sites que tu ouvres dans l'app appliquent leurs propres règles d'âge.

## Contact

Pour toute question sur la confidentialité, ouvre une issue sur GitHub : <https://github.com/FlayFX/EssentialsApp/issues>.
Pour une faille de sécurité, suis [SECURITY.md](../../SECURITY.md).

## Changements

Toute modification de cette politique est publiée dans ce fichier, sur le dépôt GitHub du projet, avec sa date.

---

# Privacy policy — EssentialsApp

*Last updated: December 2, 2026.*

EssentialsApp is an open-source app (MIT licence) published by FlayFX. In short: **we collect nothing**.

## What we collect

**Nothing.** EssentialsApp has no account, no server, no usage analytics, no ads and no tracking. No data is sent to FlayFX or to the project's contributors.

## What stays on your computer

- Your settings, layouts, tasks, notes, setups and clipboard history are stored **only on your PC**.
- Keys and tokens you add (for example your Claude API key or your Spotify connection) are kept **locally** and are only sent to the service they belong to, when you use that feature.
- The file search index only holds file names, is kept **in memory** and is never sent anywhere.
- If the app crashes, a technical log is written **on your PC** (`%APPDATA%\EssentialsApp\crash.log` on Windows). It is never sent automatically; you can attach it to a bug report yourself.

## When the app goes online

Only when you use a feature that needs it:

- **Embedded web pages** (Social, Streaming, Claude, Multi-view, Spotify…) are shown like in a browser (Microsoft WebView2 on Windows). Those sites have their own terms and **their own privacy policies**; their cookies are stored on your PC, in the app's profile.
- **Services you connect** (Spotify, Claude API…): requests go from your PC to those services, with your credentials.
- **Updates**: the app checks GitHub (github.com) for a new version. This can be turned off in Customize › System.
- **On-demand features**: speed test (Cloudflare), online service status, tool downloads (FFmpeg, yt-dlp), temporary link for a screenshot (only when you click that button: the image is then uploaded to a temporary host).

## Contact

Questions about privacy: open an issue on GitHub, <https://github.com/FlayFX/EssentialsApp/issues>.
