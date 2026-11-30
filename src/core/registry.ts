/**
 * Registre des apps et des modules.
 *
 * - `src/modules/<id>/index.ts` (export default EssentialsModule) : modules
 * - `src/apps/<id>.ts` (export default AppDefinition) : apps
 *
 * Tout est découvert automatiquement. Les contributions de la communauté
 * sont ajoutées de la même façon, après revue de la pull request.
 */

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { COMMAND_PERMISSIONS } from "./permissions";
import { load, save } from "./storage";
import { toast } from "./ui";
import type { AppDefinition, EssentialsModule, ModuleContext, Platform, ViewKind } from "./types";

const moduleFiles = import.meta.glob<{ default: EssentialsModule }>("../modules/*/index.ts", { eager: true });
const appFiles = import.meta.glob<{ default: AppDefinition }>("../apps/*.ts", { eager: true });

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, "fr");
export const ALL_MODULES: EssentialsModule[] = Object.values(moduleFiles).map((m) => m.default).sort(byName);
export const ALL_APPS: AppDefinition[] = Object.values(appFiles).map((m) => m.default).sort(byName);

export const PLATFORM: Platform = (() => {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("windows")) return "windows";
  if (ua.includes("mac")) return "macos";
  return "linux";
})();

export const getModule = (id: string) => ALL_MODULES.find((m) => m.id === id);
export const getApp = (id: string) => ALL_APPS.find((a) => a.id === id);
export const isSupported = (x: { platforms?: Platform[] }) => !x.platforms || x.platforms.includes(PLATFORM);

// ---------- Événements ----------

const listeners = new Set<() => void>();
export const onRegistryChanged = (fn: () => void) => listeners.add(fn);
const changed = () => listeners.forEach((l) => l());

// ---------- Installation ----------

const APPS_KEY = "apps.installed";
const MODULES_KEY = "modules.installed";

/** Premier lancement : n'initialise que ce qui manque, sans écraser l'existant. */
function defaults() {
  let appIds = load<string[] | null>(APPS_KEY, null);
  if (appIds === null) {
    appIds = ALL_APPS.filter((a) => a.default && isSupported(a)).map((a) => a.id);
    save(APPS_KEY, appIds);
  }
  if (load<string[] | null>(MODULES_KEY, null) === null) {
    const mods = new Set<string>(ALL_MODULES.filter((m) => m.default && isSupported(m)).map((m) => m.id));
    appIds.forEach((id) => getApp(id)?.modules.forEach((m) => mods.add(m)));
    save(MODULES_KEY, [...mods]);
  }
}

export function installedAppIds(): string[] {
  if (load<string[] | null>(APPS_KEY, null) === null) defaults();
  return load<string[]>(APPS_KEY, []).filter((id) => getApp(id));
}

export function installedModuleIds(): string[] {
  if (load<string[] | null>(MODULES_KEY, null) === null) defaults();
  return load<string[]>(MODULES_KEY, []).filter((id) => getModule(id));
}

export const installedApps = () => installedAppIds().map((id) => getApp(id)!);
export const installedModules = () => installedModuleIds().map((id) => getModule(id)!);
export const isAppInstalled = (id: string) => installedAppIds().includes(id);
export const isModuleInstalled = (id: string) => installedModuleIds().includes(id);

export function installModule(id: string): void {
  const ids = installedModuleIds();
  if (!ids.includes(id)) save(MODULES_KEY, [...ids, id]);
  changed();
}

export function uninstallModule(id: string): void {
  save(MODULES_KEY, installedModuleIds().filter((x) => x !== id));
  changed();
}

/** Installer une app installe aussi ses modules. */
export function installApp(id: string): void {
  const app = getApp(id);
  if (!app) return;
  const ids = installedAppIds();
  if (!ids.includes(id)) save(APPS_KEY, [...ids, id]);
  const mods = new Set(installedModuleIds());
  appModuleIds(id).forEach((m) => mods.add(m));
  save(MODULES_KEY, [...mods]);
  changed();
}

/** Retirer une app retire aussi ses modules qui ne servent nulle part ailleurs. */
export function uninstallApp(id: string): void {
  const remaining = installedAppIds().filter((x) => x !== id);
  save(APPS_KEY, remaining);
  const stillUsed = new Set(remaining.flatMap((a) => appModuleIds(a)));
  const toRemove = appModuleIds(id).filter((m) => !stillUsed.has(m) && !getModule(m)?.default);
  save(MODULES_KEY, installedModuleIds().filter((m) => !toRemove.includes(m)));
  changed();
}

// ---------- Modules d'une app (personnalisables) ----------

const appKey = (id: string) => `app.${id}.modules`;

/** Modules de l'app, dans l'ordre choisi par l'utilisateur. */
export function appModuleIds(appId: string): string[] {
  const app = getApp(appId);
  const saved = load<string[] | null>(appKey(appId), null);
  return (saved ?? app?.modules ?? []).filter((id) => getModule(id));
}

export function addModuleToApp(appId: string, moduleId: string): void {
  const ids = appModuleIds(appId);
  if (!ids.includes(moduleId)) save(appKey(appId), [...ids, moduleId]);
  if (!isModuleInstalled(moduleId)) installModule(moduleId);
  else changed();
}

export function removeModuleFromApp(appId: string, moduleId: string): void {
  save(appKey(appId), appModuleIds(appId).filter((x) => x !== moduleId));
  changed();
}

/** Apps installées qui contiennent ce module. */
export const appsContaining = (moduleId: string) =>
  installedApps().filter((a) => appModuleIds(a.id).includes(moduleId));

// ---------- Navigation ----------

let navigateImpl: (route: string) => void = () => {};
export const setNavigate = (fn: (route: string) => void) => (navigateImpl = fn);
export const navigate = (route: string) => navigateImpl(route);

/** Ouvre la vue complète d'un module : dans une app qui le contient, sinon seul. */
export function openModule(moduleId: string): void {
  const app = appsContaining(moduleId)[0];
  navigate(app ? `app:${app.id}:${moduleId}` : `module:${moduleId}`);
}

// ---------- Contexte fourni aux modules ----------

export function createContext(m: EssentialsModule, view: ViewKind, appId?: string, instanceId = "full"): ModuleContext {
  return {
    moduleId: m.id,
    view,
    appId,
    instanceId,
    platform: PLATFORM,
    invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
      const perm = COMMAND_PERMISSIONS[cmd];
      if (!perm || !m.permissions?.includes(perm)) {
        return Promise.reject(`Le module « ${m.name} » n'a pas la permission d'appeler « ${cmd} ».`);
      }
      return tauriInvoke<T>(cmd, args);
    },
    storage: {
      get: (key, fallback) => load(`module.${m.id}.${key}`, fallback),
      set: (key, value) => save(`module.${m.id}.${key}`, value),
    },
    toast,
    openModule,
  };
}
