/**
 * Contrats publics d'EssentialsApp.
 *
 * - Une APP est un onglet de la barre latérale. Elle regroupe des modules :
 *   une « vue d'ensemble » (grille de widgets) + un sous-onglet par module
 *   qui a une vue complète.
 * - Un MODULE est un conteneur. Il peut avoir une vue complète et jusqu'à
 *   3 widgets (petit / moyen / grand). Un module peut vivre dans une ou
 *   plusieurs apps, ou seul (uniquement sur l'accueil).
 * - L'ACCUEIL accepte les widgets de n'importe quel module installé.
 *
 * Documentation : docs/MODULES.md et docs/APPS.md
 */

export type WidgetSize = "small" | "medium" | "large";
export type ViewKind = WidgetSize | "full";

/** Fonction de nettoyage (timers, écouteurs…) appelée quand la vue disparaît. */
export type Cleanup = void | (() => void);

/** Affiche une vue (complète ou widget) dans `el`. */
export type RenderFn = (el: HTMLElement, ctx: ModuleContext) => Cleanup | Promise<Cleanup>;

export type Platform = "windows" | "macos" | "linux";

export type Category =
  | "système"
  | "productivité"
  | "fichiers"
  | "jeu"
  | "médias"
  | "web"
  | "développement"
  | "appareils"
  | "autre";

interface Manifest {
  /** Identifiant unique, a-z 0-9 et tirets (= nom du dossier / fichier). */
  id: string;
  name: string;
  description: string;
  /** Un caractère ou un emoji. */
  icon: string;
  version: string;
  author: string;
  category: Category;
  platforms?: Platform[];
  /** "preview" = en développement. */
  status?: "stable" | "preview";
  /** Installé au premier lancement. */
  default?: boolean;
}

export interface EssentialsModule extends Manifest {
  /** Apps dans lesquelles ce module apparaît par défaut. Vide = module autonome (accueil). */
  apps?: string[];
  /** Commandes natives autorisées (voir core/permissions.ts). */
  permissions?: Permission[];
  /** Vue complète (sous-onglet de l'app, ou page seule pour un module autonome). */
  full?: RenderFn;
  /** Variantes widget, pour l'accueil et la vue d'ensemble des apps. */
  widgets?: Partial<Record<WidgetSize, RenderFn>>;
}

export interface AppDefinition extends Manifest {
  /** Modules ajoutés à l'app quand on l'installe. L'utilisateur peut en ajouter / retirer. */
  modules: string[];
  /** Onglet ouvert par défaut : l'id d'un module (sinon le premier). */
  defaultTab?: string;
}

export type Permission =
  | "system.info"
  | "system.tools"
  | "fs.clean"
  | "fs.scan"
  | "fs.recent"
  | "fs.images"
  | "fs.dialog"
  | "apps.launch"
  | "apps.run"
  | "overlay"
  | "clipboard"
  | "web"
  | "dev.git"
  | "claude.local"
  | "screenshot"
  | "oauth"
  | "system.optimize"
  | "devices"
  | "media"
  | "fs.search"
  | "fs.manage"
  | "audio"
  | "processes"
  | "network"
  | "drawings";

export interface ModuleContext {
  moduleId: string;
  /** Vue courante. */
  view: ViewKind;
  /** App dans laquelle la vue est affichée (undefined sur l'accueil). */
  appId?: string;
  /** Identifiant unique de cette instance (un même module peut être affiché plusieurs fois). */
  instanceId: string;
  /** Appel natif ; refusé si la permission n'est pas déclarée. */
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  /** Stockage persistant propre au module. */
  storage: {
    get<T>(key: string, fallback: T): T;
    set(key: string, value: unknown): void;
  };
  toast(message: string, error?: boolean): void;
  /** Ouvre la vue complète d'un module (dans son app si elle est installée). */
  openModule(moduleId: string): void;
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
    /** Couleurs facultatives : sans elles, l'app les déduit des couleurs ci-dessus. */
    bar?: string;
    barText?: string;
    barMuted?: string;
    barChip?: string;
    player?: string;
    playerText?: string;
    playerMuted?: string;
    playerChip?: string;
    note?: string;
    noteText?: string;
    chip?: string;
  };
  radius: number;
  font?: string;
  wallpaper?: string;
}
