/** Couleurs et descriptions des extensions (liste + carte). */

export interface ExtInfo {
  id: number;
  ext: string;
  bytes: number;
  files: number;
}

export type RGB = [number, number, number];

/** Couleurs bien distinctes pour les extensions qui prennent le plus de place. */
const PALETTE: RGB[] = [
  [66, 133, 244], // bleu
  [234, 67, 53], // rouge
  [52, 168, 83], // vert
  [251, 188, 5], // jaune
  [0, 188, 212], // cyan
  [171, 71, 188], // violet
  [255, 112, 67], // orange
  [236, 64, 122], // rose
  [124, 179, 66], // vert clair
  [92, 107, 192], // indigo
  [38, 166, 154], // sarcelle
  [255, 167, 38], // ambre
  [141, 110, 99], // brun
  [3, 155, 229], // bleu ciel
  [212, 225, 87], // citron
  [126, 87, 194], // violet foncé
];

/** Gris des dossiers trop petits pour être découpés et des petits éléments regroupés. */
export const GREY: RGB = [128, 134, 150];

function hsl(h: number, s: number, l: number): RGB {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/** id d'extension → couleur ; les plus grosses ont la palette, les autres une teinte calculée. */
export function extColors(list: ExtInfo[]): Map<number, RGB> {
  const map = new Map<number, RGB>();
  list.forEach((e, i) => {
    if (i < PALETTE.length) map.set(e.id, PALETTE[i]);
    else {
      let h = 0;
      for (const c of e.ext) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      map.set(e.id, hsl(h % 360, 0.32, 0.55));
    }
  });
  return map;
}

export const css = (c: RGB) => `rgb(${c[0]},${c[1]},${c[2]})`;

const KINDS: [string, string][] = [
  ["Vidéo", "mp4 mkv avi mov wmv webm m4v flv mpg mpeg ts m2ts mts vob 3gp ogv"],
  ["Audio", "mp3 wav flac aac ogg m4a wma opus aiff alac mid midi"],
  ["Image", "jpg jpeg png gif bmp webp tif tiff heic heif avif ico svg jfif"],
  ["Photo brute", "raw cr2 cr3 nef arw dng orf rw2 raf"],
  ["Projet graphique", "psd psb ai xcf kra blend fbx obj"],
  ["Archive", "zip rar 7z tar gz tgz bz2 xz zst lz4 cab"],
  ["Image disque", "iso img vhd vhdx vmdk vdi qcow2 wim esd dmg"],
  ["Programme", "exe com scr appx msix appxbundle msixbundle"],
  ["Installateur", "msi msp msu"],
  ["Bibliothèque", "dll so dylib ocx lib a"],
  ["Pilote / système", "sys drv inf cat mui efi"],
  ["Document", "pdf doc docx odt rtf epub"],
  ["Tableur", "xls xlsx ods csv"],
  ["Présentation", "ppt pptx odp key"],
  ["Texte", "txt md log ini cfg conf"],
  ["Code", "js mjs cjs ts tsx jsx py rs c cpp h hpp cs java go rb php html htm css scss json xml yaml yml toml sh ps1 bat cmd lua"],
  ["Données de jeu", "pak vpk bsa ba2 bik upk uasset uexp ucas utoc forge wad pck rpf big bundle assets resource archive"],
  ["Base de données", "db sqlite sqlite3 mdb accdb ldf mdf edb"],
  ["Police", "ttf otf woff woff2 fon ttc"],
  ["Données", "dat bin data blob idx"],
  ["Cache / temporaire", "tmp temp cache crdownload part"],
  ["Sauvegarde", "bak old backup"],
  ["Symboles de débogage", "pdb dmp mdmp etl"],
  ["Raccourci", "lnk url"],
  ["Machine virtuelle", "vmem vmsn avhdx"],
  ["Java", "jar class"],
  ["Modèle IA", "safetensors ckpt gguf onnx pt pth"],
];

const DESC = new Map<string, string>();
for (const [label, exts] of KINDS) for (const e of exts.split(" ")) DESC.set(e, label);

export function extLabel(ext: string): string {
  return ext ? `.${ext}` : "(sans extension)";
}

export function extDescription(ext: string): string {
  if (!ext) return "Fichier sans extension";
  return DESC.get(ext) ?? `Fichier ${ext.toUpperCase()}`;
}
