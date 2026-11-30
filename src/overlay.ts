/** Fenêtre transparente d'overlay : viseur + infos à l'écran. */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { crosshairSvg, EVENT_NAME, loadConfig, type OverlayConfig } from "./modules/gaming/overlay-config";

interface Stats { cpu_usage: number; mem_total: number; mem_used: number }

const xh = document.getElementById("crosshair")!;
const stats = document.getElementById("stats")!;
let cfg: OverlayConfig = loadConfig();

function apply() {
  const c = cfg.crosshair;
  xh.style.display = c.enabled ? "" : "none";
  xh.innerHTML = crosshairSvg(c);
  xh.style.transform = `translate(calc(-50% + ${c.offsetX}px), calc(-50% + ${c.offsetY}px))`;

  const s = cfg.stats;
  stats.style.display = s.enabled ? "" : "none";
  stats.className = `${s.corner}${s.background ? " bg" : ""}`;
  stats.style.color = s.color;
  stats.style.fontSize = `${s.fontSize}px`;
}

async function tick() {
  const s = cfg.stats;
  if (!s.enabled) return;
  const lines: string[] = [];
  if (s.clock) lines.push(new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }));
  if (s.cpu || s.ram) {
    try {
      const st = await invoke<Stats>("system_stats");
      if (s.cpu) lines.push(`CPU ${st.cpu_usage.toFixed(0).padStart(3)} %`);
      if (s.ram) lines.push(`RAM ${((st.mem_used / st.mem_total) * 100).toFixed(0).padStart(3)} %`);
    } catch {
      /* ignore */
    }
  }
  stats.textContent = lines.join("\n");
}

listen<OverlayConfig>(EVENT_NAME, (e) => {
  cfg = e.payload;
  apply();
  tick();
});

apply();
tick();
setInterval(tick, 1000);
