# Créer un thème EssentialsApp

Un thème est un simple fichier JSON. Tu peux en créer un de deux façons.

## 1. Dans l'app (le plus simple)

**Thèmes** → **Créer un thème**, ou **Dupliquer** sur un thème existant. Change les couleurs, l'arrondi, la police et le fond de l'accueil : tout s'applique en direct. **Enregistrer** l'ajoute à tes thèmes, et **Exporter** produit le fichier `.json` à partager.

Pour utiliser un thème reçu de quelqu'un : **Thèmes** → **Importer**.

## 2. À la main

Crée `themes/<id>.json` :

```json
{
  "$schema": "./theme.schema.json",
  "id": "ocean",
  "name": "Océan",
  "author": "TonPseudo",
  "version": "1.0.0",
  "description": "Bleus profonds.",
  "mode": "dark",
  "colors": {
    "bg": "#07121f",
    "sidebar": "#0a1828",
    "surface": "#0f2236",
    "border": "#1b3550",
    "text": "#e3f1ff",
    "muted": "#88a6c4",
    "accent": "#2ec4ff",
    "accentText": "#041018",
    "ok": "#3ddc97",
    "warn": "#ffc857",
    "danger": "#ff6b6b"
  },
  "radius": 12,
  "font": "\"Segoe UI\", sans-serif",
  "wallpaper": "linear-gradient(180deg, #0b2440 0%, #07121f 70%)"
}
```

| Champ | Description |
|---|---|
| `id` | Unique, a-z 0-9 et tirets, identique au nom du fichier |
| `mode` | `dark` ou `light` (règle les contrôles natifs : barres de défilement, listes…) |
| `colors.bg` | Fond général |
| `colors.sidebar` | Barre latérale |
| `colors.surface` | Cartes, panneaux, widgets |
| `colors.border` | Bordures et séparateurs |
| `colors.text` / `muted` | Texte principal / secondaire |
| `colors.accent` / `accentText` | Couleur d'accent (boutons, sélection) et texte posé dessus |
| `colors.ok` / `warn` / `danger` | États (jauges, alertes) |
| `colors.bar` / `barText` / `barMuted` / `barChip` | Facultatif. Barre flottante : fond, texte, icônes non actives, champ de recherche |
| `colors.player` / `playerText` / `playerMuted` / `playerChip` | Facultatif. Lecteur de musique : fond, texte, texte secondaire, détails |
| `colors.note` / `noteText` | Facultatif. Pense-bête : fond et texte |
| `colors.chip` | Facultatif. Fond des boutons doux (setups, raccourcis fichiers) |
| `radius` | Arrondi des coins, de 0 à 32 px |
| `font` | Police CSS, facultative ; `"Sora Variable"` est fournie avec l'app, les autres doivent être installées sur le PC |
| `wallpaper` | Fond de l'accueil : couleur ou dégradé CSS, facultatif |

Le fichier `themes/theme.schema.json` permet à ton éditeur (VS Code…) de valider le thème et de compléter les champs automatiquement.

**Interdit :** les `url(...)`. Un thème ne doit pas pouvoir charger de ressource externe.

## Proposer ton thème

Ajoute ton fichier dans `themes/` et ouvre une pull request avec le modèle « Nouveau thème ». Une fois le thème validé, il est inclus dans l'app pour tout le monde. Vérifie avant que le texte reste lisible sur toutes les surfaces (contraste suffisant).
