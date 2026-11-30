/**
 * Mises à jour automatiques : l'app vérifie au démarrage puis toutes les
 * 6 heures s'il existe une version plus récente sur GitHub Releases
 * (fichier latest.json signé). Si oui, elle la télécharge, l'installe
 * et redémarre. La signature est vérifiée avec la clé publique de
 * tauri.conf.json : une mise à jour non signée par nous est refusée.
 */

import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { getSettings } from "../core/settings";
import { toast } from "../core/ui";

let busy = false;

/** `manual` : affiche aussi « déjà à jour » et les erreurs. */
export async function checkForUpdates(manual = false): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const update = await check();
    if (!update) {
      if (manual) toast("EssentialsApp est à jour.");
      return;
    }
    toast(`Mise à jour ${update.version} trouvée : téléchargement…`);
    let total = 0;
    let done = 0;
    let shown = 0;
    await update.downloadAndInstall((e) => {
      if (e.event === "Started") total = e.data.contentLength ?? 0;
      if (e.event === "Progress") {
        done += e.data.chunkLength;
        const pct = total ? Math.floor((done / total) * 100) : 0;
        if (pct >= shown + 50) ((shown = pct), toast(`Mise à jour : ${pct} %`));
      }
    });
    toast(`Version ${update.version} installée : redémarrage…`);
    // Sous Windows, l'installateur relance l'app tout seul ; ailleurs on relance ici.
    setTimeout(() => relaunch().catch(() => {}), 1200);
  } catch (e) {
    if (manual) toast(`Mise à jour impossible : ${String(e)}`, true);
    else console.warn("Mise à jour :", e);
  } finally {
    busy = false;
  }
}

/** Vérification automatique (sauf si l'utilisateur l'a coupée dans Personnaliser). */
export function startAutoUpdate(): void {
  const run = () => getSettings().autoUpdate && checkForUpdates(false);
  setTimeout(run, 10_000);
  setInterval(run, 6 * 60 * 60 * 1000);
}
