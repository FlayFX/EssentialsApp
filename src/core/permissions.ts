import type { Permission } from "./types";

/**
 * Commande native -> permission requise. Un module ne peut appeler une
 * commande que s'il déclare la permission dans son manifeste : c'est le
 * premier point vérifié lors de la revue d'un module communautaire.
 */
export const COMMAND_PERMISSIONS: Record<string, Permission> = {
  system_info: "system.info",
  system_stats: "system.info",
  list_disks: "system.info",
  list_system_tools: "system.tools",
  open_system_tool: "system.tools",
  scan_junk: "fs.clean",
  clean_junk: "fs.clean",
  disk_scan: "fs.scan",
  user_folders: "fs.recent",
  recent_files: "fs.recent",
  list_images: "fs.images",
  read_text_file: "fs.dialog",
  write_text_file: "fs.dialog",
  launch_path: "apps.launch",
  open_url: "apps.launch",
  project_run: "apps.run",
  project_open_editor: "apps.run",
  overlay_show: "overlay",
  overlay_hide: "overlay",
  clipboard_history: "clipboard",
  clipboard_copy: "clipboard",
  clipboard_pin: "clipboard",
  clipboard_delete: "clipboard",
  clipboard_clear: "clipboard",
  clipboard_set_paused: "clipboard",
  clipboard_is_paused: "clipboard",
  web_open: "web",
  web_bounds: "web",
  web_reload: "web",
  web_zoom: "web",
  web_visible: "web",
  web_close: "web",
  project_git_summary: "dev.git",
  claude_status: "claude.local",
  claude_sessions: "claude.local",
  claude_session_messages: "claude.local",
};

export const PERMISSION_LABELS: Record<Permission, string> = {
  "system.info": "Lire les informations du système",
  "system.tools": "Ouvrir les outils du système",
  "fs.clean": "Supprimer des fichiers temporaires",
  "fs.scan": "Analyser l'espace disque",
  "fs.recent": "Voir les fichiers récents et dossiers personnels",
  "fs.images": "Lire tes images",
  "fs.dialog": "Lire / écrire les fichiers que tu choisis",
  "apps.launch": "Ouvrir des applications et fichiers",
  "apps.run": "Exécuter les commandes de lancement que tu définis",
  overlay: "Afficher un overlay par-dessus les jeux",
  clipboard: "Lire et garder l'historique du presse-papiers",
  web: "Afficher des pages web",
  "dev.git": "Lire l'historique Git de tes projets",
  "claude.local": "Lire tes conversations Claude Code enregistrées sur ce PC",
};
