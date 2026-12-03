/**
 * Ouvre une adresse YouTube dans l'app YouTube (ou dans le navigateur si
 * c'est le réglage choisi). Utilisé par les autres modules (Visionnage…).
 * Le module appelant doit avoir la permission « apps.launch ».
 */

import { load, save } from "../core/storage";
import type { ModuleContext } from "../core/types";

export function openInYoutube(ctx: ModuleContext, url = "https://www.youtube.com/"): void {
  if (load<boolean>("module.youtube.browser", false)) {
    ctx.invoke("open_url", { url }).catch((e) => ctx.toast(String(e), true));
    return;
  }
  save("module.youtube.pending", url);
  ctx.openModule("youtube");
}
