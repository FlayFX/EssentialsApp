/**
 * Registre des modules.
 *
 * Chaque dossier `src/modules/<id>/index.ts` qui exporte par défaut un
 * `EssentialsModule` est découvert automatiquement. Les modules de la
 * communauté sont ajoutés de la même façon, après revue de leur pull request.
 * L'utilisateur choisit ensuite lesquels installer depuis la Bibliothèque.
 */

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { COMMAND_PERMISSIONS } from "./permissions";
import { load, save } from "./storage";
import { toast } from "./ui";
import type { EssentialsModule, ModuleContext, Platform, WidgetSize } from "./types";

const found = import.meta.glob<{ default: EssentialsModule }>("../modules/*/index.ts", {
  eager: true,
});

export const ALL_MODULES: EssentialsModule[] = Object.values(found)
  .map((m) => m.default)
  .sort((a, b) => a.name.localeCompare(b.name, "fr"));

export const PLATFORM: Platform = (() => {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("windows")) return "windows";
  if (ua.includes("mac")) return "macos";
  return "linux";
})();

export function getModule(id: string): EssentialsModule | undefined {
  return ALL_MODULES.find((m) => m.id === id);
}

export function isSupported(m: EssentialsModule): boolean {
  return !m.platforms || m.platforms.includes(PLATFORM);
}

// ---------- Modules installés ----------

const INSTALLED_KEY = "modules.installed";
type Listener = () => void;
const listeners = new Set<Listener>();

export function onModulesChanged(fn: Listener): void {
  listeners.add(fn);
}

export function installedIds(): string[] {
  const ids = load<string[] | null>(INSTALLED_KEY, null);
  if (ids) return ids.filter((id) => getModule(id));
  const defaults = ALL_MODULES.filter((m) => m.default && isSupported(m)).map((m) => m.id);
  save(INSTALLED_KEY, defaults);
  return defaults;
}

export function installedModules(): EssentialsModule[] {
  const ids = installedIds();
  return ids.map((id) => getModule(id)!).filter(Boolean);
}

export function isInstalled(id: string): boolean {
  return installedIds().includes(id);
}

export function install(id: string): void {
  const ids = installedIds();
  if (!ids.includes(id)) save(INSTALLED_KEY, [...ids, id]);
  listeners.forEach((l) => l());
}

export function uninstall(id: string): void {
  save(INSTALLED_KEY, installedIds().filter((x) => x !== id));
  listeners.forEach((l) => l());
}

// ---------- Contexte fourni aux modules ----------

let navigateImpl: (id: string) => void = () => {};
export function setNavigate(fn: (id: string) => void): void {
  navigateImpl = fn;
}

export function createContext(m: EssentialsModule, view: WidgetSize | "page"): ModuleContext {
  return {
    moduleId: m.id,
    view,
    platform: PLATFORM,
    invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
      const perm = COMMAND_PERMISSIONS[cmd];
      if (!perm || !m.permissions?.includes(perm)) {
        return Promise.reject(
          `Le module « ${m.name} » n'a pas la permission d'appeler « ${cmd} ».`,
        );
      }
      return tauriInvoke<T>(cmd, args);
    },
    storage: {
      get: (key, fallback) => load(`module.${m.id}.${key}`, fallback),
      set: (key, value) => save(`module.${m.id}.${key}`, value),
    },
    toast,
    navigate: (id) => navigateImpl(id),
  };
}
