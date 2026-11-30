# Créer un module EssentialsApp

Un **module** est un conteneur : il a une vue complète et/ou jusqu'à 3 formats pour l'accueil (petit, moyen, grand ; appelés `widgets` dans le code). Il peut vivre dans une ou plusieurs **apps** (les onglets de la barre latérale, voir [APPS.md](APPS.md)) ou seul, sur l'accueil. Sur l'accueil, l'utilisateur peut placer n'importe quel module installé.

Un module est un dossier `src/modules/<id>/` avec un fichier `index.ts`. Ce fichier exporte par défaut un objet `EssentialsModule`.
L'app découvre ce dossier automatiquement : il n'y a rien à enregistrer ailleurs. Le module apparaît alors dans la **Bibliothèque**, et chaque utilisateur choisit de l'installer ou non.

## Ce qu'un module fournit

| Vue | Obligatoire | Où elle s'affiche |
|---|---|---|
| `full` | non* | Sous-onglet de l'app, ou page seule pour un module autonome |
| `widgets.small` | non | Sur l'accueil, en petit format (3 × 2 cases) |
| `widgets.medium` | non | Sur l'accueil, en format moyen (6 × 3 cases) |
| `widgets.large` | non | Sur l'accueil, en grand format (6 × 5 cases) |

\* Un module doit fournir au moins `full` ou un widget.

`apps: ["claude"]` place le module dans l'app « Projets Claude » quand elle est installée. Sans `apps`, le module est **autonome** : sa vue complète apparaît dans la section « Modules » du menu.

L'utilisateur peut étirer un widget comme il veut. L'app choisit alors la variante la plus adaptée à la place disponible, puis l'affiche à nouveau. Pour un rendu fluide à l'intérieur d'une variante, le conteneur `.widget-body` est un *container* CSS : tu peux utiliser les unités `cqw` / `cqh` et les `@container` queries.

## Exemple minimal

```ts
// src/modules/hello/index.ts
import type { EssentialsModule } from "../../core/types";
import { pageHeader } from "../../core/ui";

const module: EssentialsModule = {
  id: "hello",                 // unique, a-z 0-9 et tirets, = nom du dossier
  name: "Bonjour",
  description: "Un module d'exemple.",
  icon: "👋",
  version: "1.0.0",
  author: "TonPseudo",
  category: "autre",
  apps: [],                    // apps qui l'incluent ; vide = autonome
  permissions: [],             // voir plus bas

  full: (el, ctx) => {
    const count = ctx.storage.get("clicks", 0);
    el.innerHTML = pageHeader("Bonjour", "Mon premier module") +
      `<button class="btn">Cliqué ${count} fois</button>`;
    el.querySelector("button")!.onclick = () => {
      ctx.storage.set("clicks", count + 1);
      ctx.openModule("hello"); // ré-affiche la vue
    };
  },

  widgets: {
    small: (el) => {
      el.innerHTML = `<div class="big-number">👋</div>`;
    },
    medium: (el) => {
      const id = setInterval(() => (el.textContent = new Date().toLocaleTimeString()), 1000);
      return () => clearInterval(id); // nettoyage quand le widget disparaît
    },
  },
};

export default module;
```

Une vue (page ou widget) peut renvoyer une fonction de **nettoyage**, éventuellement de façon asynchrone. L'app l'appelle quand la vue disparaît : changement de page, widget retiré ou redimensionné. Arrête-y tes timers et tes écouteurs.

## Le contexte `ctx`

| Membre | Rôle |
|---|---|
| `ctx.invoke(cmd, args)` | Appelle une commande native, refusée si la permission n'est pas déclarée |
| `ctx.storage.get(key, défaut)` / `set(key, valeur)` | Stockage persistant propre au module |
| `ctx.toast(message, erreur?)` | Affiche une notification |
| `ctx.openModule(moduleId)` | Ouvre la vue complète d'un module (dans son app si elle est installée) |
| `ctx.view` | `"full"`, `"small"`, `"medium"` ou `"large"` |
| `ctx.appId` | App dans laquelle la vue est affichée (vide sur l'accueil) |
| `ctx.platform` | `"windows"`, `"macos"` ou `"linux"` |

Utilitaires disponibles dans `src/core/ui.ts` : `esc` (échappement HTML, à utiliser **toujours** sur les données affichées), `fmtBytes`, `fmtDate`, `meter`, `pageHeader`, `modal`, `every`.

## Permissions

Un module ne peut appeler une commande native que s'il déclare la permission correspondante (`src/core/permissions.ts`). L'utilisateur voit ces permissions dans « Détails » de la Bibliothèque.

| Permission | Commandes |
|---|---|
| `system.info` | `system_info`, `system_stats`, `list_disks` |
| `system.tools` | `list_system_tools`, `open_system_tool` |
| `fs.clean` | `scan_junk`, `clean_junk` |
| `fs.scan` | `disk_scan` |
| `fs.recent` | `user_folders`, `recent_files` |
| `fs.manage` | `dir_list`, `files_paste`, `files_trash`, `file_rename`, `folder_create`, `archive_extract`, `file_properties`, `clipboard_set_files`, `clipboard_get_files` |
| `fs.search` | `finder_search`, `finder_status`, `finder_reindex`, `reveal_path` |
| `audio` | `audio_mixer`, `audio_set`, `audio_outputs`, `audio_set_output`, `audio_set_app_output` |
| `fs.images` | `list_images` |
| `fs.dialog` | `read_text_file`, `write_text_file` |
| `apps.launch` | `launch_path`, `open_url`, `open_this_pc`, `spotify_launch` |
| `apps.run` | `project_run`, `project_open_editor`, `mood_*`, `games_list`, `apps_recent`, `apps_installed` |
| `overlay` | `overlay_show`, `overlay_hide` |
| `clipboard` | `clipboard_*` |
| `web` | `web_*` (pages web natives du navigateur multi-vues) |
| `dev.git` | `project_git_summary` |
| `claude.local` | `claude_status`, `claude_sessions`, `claude_session_messages` |

| `screenshot` | `screenshot_*` |
| `oauth` | `oauth_listen` (connexion à un service en ligne) |
| `media` | `tools_status`, `ytdlp_*`, `record_*`, `clips_*`, `clip_save`, `video_*`, `media_*`, `image_read`, `image_save`, `hotkey_*` |
| `apps.run` | `project_run`, `project_open_editor`, `mood_monitors`, `mood_windows`, `mood_run` |
| `system.optimize` | `drivers_*`, `startup_list`, `power_*`, `open_windows_settings` |
| `devices` | `phone_status`, `phone_mirror`, `phone_connect` |

### Module « site web » en 10 lignes

Pour intégrer un site (vue complète + widgets sur l'accueil), utilise la fabrique `webModule` :

```ts
import { webModule } from "../../shared/webmodule";

export default webModule({
  id: "social-mastodon",
  name: "Mastodon",
  icon: "🐘",
  description: "Ton fil Mastodon.",
  url: "https://mastodon.social",
  apps: ["social"],
  mobileWidgets: true, // version mobile dans les widgets
});
```

Pour afficher une page web dans ta propre vue, utilise `mountWebPane(element, ctx, { id, url })` (`src/shared/webpane.ts`).

Pour partager des données entre plusieurs modules d'une même app, place le code commun dans `src/shared/` (exemples : `shared/tasks.ts`, `shared/claude.ts`).

Besoin d'une nouvelle capacité native ? Ajoute une commande Rust dans `src-tauri/src/`, enregistre-la dans `lib.rs` et associe-la à une permission. Ces modifications sont relues avec une attention particulière.

## Style

Utilise les classes existantes (`panel`, `card`, `btn`, `chip`, `input`, `grid`, `row`, `muted`…) et les variables CSS des thèmes : `var(--accent)`, `var(--surface)`, `var(--radius)`… Ton module s'adapte ainsi automatiquement à tous les thèmes. N'écris pas de couleurs en dur.

## Proposer ton module

1. Fais un fork du dépôt et crée ton dossier `src/modules/<id>/`.
2. Teste avec `npm run tauri dev`, puis vérifie avec `npm run typecheck`.
3. Ouvre une pull request avec le modèle « Nouveau module ».
4. L'équipe vérifie le code, en particulier les permissions et le respect de la vie privée. Une fois la PR fusionnée, ton module est disponible dans la Bibliothèque de tous les utilisateurs à la prochaine version.

### Règles de validation

- Pas d'envoi de données sur Internet sans que ce soit clairement indiqué et utile au module.
- Pas de `eval`, pas de script chargé depuis l'extérieur.
- Toutes les données affichées passent par `esc()`.
- Les permissions demandées sont le strict minimum.
- Le module fonctionne avec les thèmes clair et sombre.
