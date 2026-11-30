/**
 * Contrat public d'un module EssentialsApp.
 * Documentation complète : docs/MODULES.md
 */

export type WidgetSize = "small" | "medium" | "large";

/** Fonction appelée pour nettoyer (timers, écouteurs…) quand la vue disparaît. */
export type Cleanup = void | (() => void);

/** Affiche une vue (page ou widget) dans `el`. */
export type RenderFn = (el: HTMLElement, ctx: ModuleContext) => Cleanup | Promise<Cleanup>;

export interface ModuleManifest {
  /** Identifiant unique, en minuscules avec tirets (ex : "disk-viewer"). */
  id: string;
  name: string;
  description: string;
  /** Un caractère ou un emoji. */
  icon: string;
  version: string;
  author: string;
  category: "système" | "productivité" | "fichiers" | "jeu" | "médias" | "appareils" | "autre";
  /** Systèmes supportés. Absent = tous. */
  platforms?: Platform[];
  /** Commandes natives que le module a le droit d'appeler (voir core/permissions.ts). */
  permissions?: Permission[];
  /** "stable" ou "preview" (en développement). */
  status?: "stable" | "preview";
  /** Installé par défaut au premier lancement. */
  default?: boolean;
}

export interface EssentialsModule extends ModuleManifest {
  /** Vue pleine page (accessible depuis la barre latérale). */
  page: RenderFn;
  /** Variantes widget pour la page d'accueil. */
  widgets?: Partial<Record<WidgetSize, RenderFn>>;
}

export type Platform = "windows" | "macos" | "linux";

export type Permission =
  | "system.info"
  | "system.tools"
  | "fs.clean"
  | "fs.scan"
  | "fs.recent"
  | "fs.images"
  | "fs.dialog"
  | "apps.launch"
  | "overlay";

export interface ModuleContext {
  /** Identifiant du module qui reçoit ce contexte. */
  moduleId: string;
  /** Taille courante quand la vue est un widget, sinon "page". */
  view: WidgetSize | "page";
  /** Appel d'une commande native ; refusé si la permission n'est pas déclarée. */
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  /** Stockage persistant propre au module. */
  storage: {
    get<T>(key: string, fallback: T): T;
    set(key: string, value: unknown): void;
  };
  toast(message: string, error?: boolean): void;
  /** Ouvre la page d'un module. */
  navigate(moduleId: string): void;
  /** Le système d'exploitation courant. */
  platform: Platform;
}

export interface ThemeDefinition {
  id: string;
  name: string;
  author: string;
  version: string;
  description?: string;
  mode: "dark" | "light";
  colors: {
    bg: string;
    sidebar: string;
    surface: string;
    border: string;
    text: string;
    muted: string;
    accent: string;
    accentText: string;
    ok: string;
    warn: string;
    danger: string;
  };
  /** Arrondi des coins en px. */
  radius: number;
  /** Police CSS (doit être installée sur le système). */
  font?: string;
  /** Fond de la page d'accueil : couleur, dégradé CSS ou rien. */
  wallpaper?: string;
}
