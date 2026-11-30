import type { Permission } from "./types";

/**
 * Commande native -> permission requise.
 * Un module ne peut appeler une commande que s'il déclare la permission
 * correspondante dans son manifeste : c'est ce que l'équipe vérifie
 * lors de la revue d'un module communautaire.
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
  overlay_show: "overlay",
  overlay_hide: "overlay",
};

export const PERMISSION_LABELS: Record<Permission, string> = {
  "system.info": "Lire les informations du système",
  "system.tools": "Ouvrir les outils du système",
  "fs.clean": "Supprimer des fichiers temporaires",
  "fs.scan": "Analyser l'espace disque",
  "fs.recent": "Voir les fichiers récents et dossiers personnels",
  "fs.images": "Lire tes images",
  "fs.dialog": "Lire / écrire les fichiers que tu choisis",
  "apps.launch": "Lancer des applications et fichiers",
  overlay: "Afficher un overlay par-dessus les jeux",
};
