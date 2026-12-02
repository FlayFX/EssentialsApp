# EssentialsApp

🇬🇧 [Read in English](README.md) · Licence [MIT](LICENSE)

Boîte à outils tout-en-un et modulaire pour PC : **Windows** en priorité, puis **macOS** et **Linux**.

- **Apps et modules** : une app est un onglet qui regroupe des modules (des conteneurs). Tu installes ce que tu veux depuis la Bibliothèque, et tu ajoutes ou retires les modules d'une app.
- **Accueil et Bureau personnalisables** : place n'importe quel module, déplace-le, étire-le, et garde jusqu'à 5 dispositions. Le Bureau est un espace vide façon HUD (« Jarvis ») avec une grille plus fine.
- **Menu** : uniquement les apps, que tu choisis et ranges ; chaque app affiche ses modules en onglets.
- **Tout se personnalise** : barre à gauche, à droite, en haut ou en bas ; taille de l’interface, espacement, police, accent, arrondis, transparence et flou des modules, fonds d’écran perso, page de démarrage, export / import de tous les réglages.
- **Thèmes** : 5 thèmes inclus, un éditeur intégré, et l'import / export de fichiers.
- **Open source** : chacun peut créer et proposer ses apps, ses modules et ses thèmes.

Construite avec [Tauri 2](https://tauri.app) : interface en TypeScript, cœur en Rust.

## Interface

- **Barre flottante en haut** avec une recherche globale (`Ctrl+K`) : tout le contenu de l'app (apps, onglets, setups, actions, réglages, tâches, pense-bête, presse-papiers) et tous les fichiers de tes disques, instantanément, comme Everything.
- **Mixeur audio** sur l'Accueil, comme EarTrumpet : le volume de chaque app, avec le niveau sonore en direct.
- **7 thèmes** : Sombre (par défaut), Clair, Rouge, Néon, Violet, Forêt et Sable, plus ceux que tu crées ou importes.
- **Accueil** prêt à l'emploi : boutons Setup, lecteur Spotify, pense-bête, accès à tes fichiers. Le **Bureau** reste vide tant que tu ne l'as pas rempli.

## Apps

| App | Modules | État |
|---|---|---|
| 🛠️ Performance | Moniteur · Nettoyeur · Pilotes (liste, mises à jour, sauvegarde) · Démarrage & énergie · Carte du disque | ✅ |
| 📁 Fichiers | Mes fichiers (Ce PC, Téléchargements, Documents, récents) · Recherche de fichiers instantanée (façon Everything) · Galerie · Carte du disque | ✅ |
| 🗓️ Agenda | Tâches · Pense-bête · Calendrier · Horloge | ✅ |
| 🎮 Gaming | Lanceur · Viseur · Compteur FPS (affichage) | ✅ (FPS en jeu : à venir) |
| ✳️ Claude | Projets Claude · Temps & avancement (Git) · Conversations (Claude Code, claude.ai) · Chat Claude (API) | ✅ |
| 🌐 Multi-vues | Multi-vues (1 à 9 pages, actualisation groupée ou automatique, sessions) | ✅ |
| 💬 Discord | Discord (client complet ; sur l'accueil, un salon épinglé) | ✅ |
| 🌍 Social | X · YouTube · TikTok · Instagram · Facebook · Snapchat (+ Reddit, Twitch, LinkedIn, Threads, Bluesky, WhatsApp dans la Bibliothèque) | ✅ |
| 🎧 Spotify | En écoute (API : titre en cours, contrôles, appareils) · Playlists (et recherche) · Spotify (site) | ✅ |
| ◧ Côte à côte | 2 à 4 apps ou pages web côte à côte, séparateurs ajustables | ✅ |
| 📸 Captures | **Impr. écran** (touche au choix) : zone ou écran entier façon Lightshot, annotations façon Greenshot (flèche, formes, texte, numéros, floutage, recadrage), copie, enregistrement, lien temporaire | ✅ |
| 🪄 Setups | Des scénarios en un clic (comme Raccourcis sur iOS) : lance apps et jeux, place chaque fenêtre sur l’écran et la zone choisis, réduit ou ferme le reste, raccourcis clavier | ✅ |
| 🎨 Photo | Réglages, filtres, recadrage, rotation, taille, dessin et texte, export PNG/JPEG/WebP | ✅ |
| 🎞️ Montage | Découpe, coupe en deux, ordre, vitesse, volume ; export MP4, WebM, GIF ou MP3 (FFmpeg) | ✅ |
| ⬇️ Téléchargeur | Vidéo ou audio depuis YouTube, TikTok, X, Twitch et plus de 1 000 sites (yt-dlp) | ✅ |
| 🎥 Enregistreur | Enregistre l’écran, garde les dernières secondes en clip avec un raccourci (Alt+F10) | ✅ |
| 📱 Téléphone | Écran Android affiché et contrôlé (scrcpy), batterie, stockage, USB ou Wi-Fi | ✅ |

Modules autonomes (pour l'accueil) : 📋 **Presse-papiers** (historique comme Windows + V, raccourci **Ctrl+Maj+V**).

Les modules « site web » (Discord, réseaux sociaux, Spotify Web) affichent le vrai site dans une vue intégrée : en vue complète, dans l'écran partagé ou comme module sur l'accueil (version mobile du site en petit format). La connexion à chaque site est gardée d'une session à l'autre.

### Spotify : Client ID

Le lecteur utilise l'API Web Spotify (connexion PKCE, sans secret). Il faut un **Client ID** créé sur [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) avec la Redirect URI `http://127.0.0.1:43821/callback`. Les mainteneurs peuvent l'inscrire dans `DEFAULT_CLIENT_ID` (`src/shared/spotify.ts`) ; sinon chaque utilisateur le saisit dans l'app. Le contrôle de la lecture demande un compte Premium.

## Télécharger

Télécharge la dernière version dans **[Releases](https://github.com/FlayFX/EssentialsApp/releases/latest)** : `EssentialsApp_x.y.z_x64-setup.exe` sur Windows, `.dmg` sur macOS, `.AppImage` / `.deb` sur Linux.
**L'app se met à jour toute seule** : elle vérifie au démarrage puis toutes les 6 heures, télécharge la nouvelle version, vérifie sa signature et redémarre (désactivable dans *Personnaliser → Mises à jour*).

Les builds de test de chaque push sur `main` sont dans l'onglet **Actions** → dernier run **Build** → **Artifacts**.

Pour publier une version, pousse un tag `vX.Y.Z` : une release est créée en brouillon.

## Essayer dans un navigateur

Une démo web avec des données fictives :

```bash
npm install
npm run build:demo   # → dist-demo/demo.html, à ouvrir dans un navigateur
```

## Mémoire (RAM)

Chaque page web intégrée (Social, Visionnage, Claude, Multi-vues…) est une vraie vue de navigateur : **WebView2**, donc Chromium, sous Windows. Chacune coûte de la mémoire, alors l'app la surveille :

- une page web n'est créée qu'au moment où elle s'affiche pour la première fois ;
- une page cachée depuis plus de 10 minutes (5, 10, 30 min ou jamais, dans *Personnaliser › Système*) est fermée après avoir noté son adresse, puis rouverte à la même adresse quand tu y reviens (pendant sa veille, sa pastille de non-lus dans Social ne bouge plus) ;
- *Personnaliser › Système › Libérer la mémoire* met tout de suite en veille toutes les pages cachées ;
- **mode jeu** : pendant un jeu (ou une vidéo) en plein écran, l'app se met en pause : pages web et Bureau cachés, plus aucun rafraîchissement, index des fichiers reporté.

**Mesurer toi-même** (on ne publie pas de chiffres : ils dépendent des pages ouvertes) :

1. Dans l'app : *Personnaliser › Système* affiche la mémoire d'EssentialsApp **et de tous ses processus enfants** (les `msedgewebview2.exe` des pages web), mise à jour toutes les 5 s, et le nombre de pages web ouvertes. La page *Moniteur* affiche le même chiffre.
2. Gestionnaire des tâches › *Processus* : déplie **EssentialsApp**, les processus WebView2 sont dessous.
3. Dans PowerShell, la même somme que l'app (working set de l'arbre de processus) :

```powershell
$app = Get-Process essentialsapp | Select-Object -First 1
$all = Get-CimInstance Win32_Process
function Tree($id) { $all | Where-Object ParentProcessId -eq $id | ForEach-Object { $_; Tree $_.ProcessId } }
$tree = @($all | Where-Object ProcessId -eq $app.Id) + @(Tree $app.Id)
"{0} processus, {1:N0} Mo" -f $tree.Count, (($tree | Measure-Object WorkingSetSize -Sum).Sum / 1MB)
```

Le working set compte la mémoire partagée entre processus une fois par processus : le total est plus haut que la colonne *Mémoire* du Gestionnaire des tâches (working set privé). Compare ce qui est comparable : mesure, clique sur *Libérer la mémoire*, attends quelques secondes, mesure à nouveau.

## Développer

```bash
npm install
npm run tauri dev      # lance l'app en mode développement
npm run tauri build    # produit l'installateur
```

## Structure

```
src/
  core/            Registre des apps et modules, thèmes, permissions, stockage, UI
  pages/           Grille de modules (accueil / vue d'ensemble), page d'app, Bibliothèque, Thèmes
  apps/<id>.ts     Une app par fichier (découvertes automatiquement)
  modules/<id>/    Un dossier par module (découverts automatiquement)
  shared/          Code partagé entre modules
  overlay.ts       Fenêtre transparente des outils de jeu
  clipboard-popup.ts  Petite fenêtre Ctrl+Maj+V
themes/            Thèmes JSON (découverts automatiquement) + schéma
src-tauri/src/     Commandes natives en Rust
docs/              Guides pour créer modules et thèmes
```

## Contribuer

- Comprendre l'architecture : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Créer une app : [docs/APPS.md](docs/APPS.md)
- Créer un module : [docs/MODULES.md](docs/MODULES.md)
- Créer un thème : [docs/THEMES.md](docs/THEMES.md)
- Règles générales : [CONTRIBUTING.md](CONTRIBUTING.md)

## Licence

[MIT](LICENSE) © FlayFX et contributeurs.
