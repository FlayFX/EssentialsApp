//! Disposition « squarified » de la carte du disque (Bruls, Huizing, van Wijk).
//!
//! Sortie : une liste de rectangles en ordre préfixe (un dossier avant ses
//! enfants), 24 octets chacun, petit-boutiste :
//!
//! | octets | contenu                                            |
//! |--------|----------------------------------------------------|
//! | 0..16  | x, y, largeur, hauteur (f32, en pixels)            |
//! | 16..20 | id du nœud (u32) ; pour « petits éléments » : le dossier |
//! | 20..22 | id d'extension (u16, 0 = aucune)                   |
//! | 22     | profondeur (u8, 0 = racine affichée)               |
//! | 23     | type : 0 fichier, 1 dossier découpé, 2 dossier trop petit pour être découpé, 3 petits éléments regroupés |
//!
//! L'interface recalcule l'ombrage « coussin » à partir de la profondeur.

use super::Tree;

const KIND_FILE: u8 = 0;
const KIND_DIR: u8 = 1;
const KIND_DIR_LEAF: u8 = 2;
const KIND_REST: u8 = 3;

/// En dessous de cette surface (px²), un élément est regroupé avec les plus petits.
const MIN_AREA: f64 = 6.0;
/// En dessous de cette surface, un dossier n'est pas découpé.
const MIN_SPLIT: f64 = 30.0;

#[derive(Clone, Copy)]
struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

struct Out {
    buf: Vec<u8>,
    count: usize,
    max: usize,
}

impl Out {
    fn push(&mut self, r: Rect, id: u32, ext: u16, depth: usize, kind: u8) -> usize {
        let at = self.buf.len();
        for v in [r.x, r.y, r.w, r.h] {
            self.buf.extend_from_slice(&(v as f32).to_le_bytes());
        }
        self.buf.extend_from_slice(&id.to_le_bytes());
        self.buf.extend_from_slice(&ext.to_le_bytes());
        self.buf.push(depth.min(255) as u8);
        self.buf.push(kind);
        self.count += 1;
        at
    }
    fn set_kind(&mut self, at: usize, kind: u8) {
        if let Some(b) = self.buf.get_mut(at + 23) {
            *b = kind;
        }
    }
}

pub fn layout(tree: &Tree, root: u32, w: f32, h: f32, max: usize) -> Vec<u8> {
    let mut out = Out { buf: Vec::with_capacity(max.min(50_000) * 24), count: 0, max };
    let rect = Rect { x: 0.0, y: 0.0, w: w as f64, h: h as f64 };
    place(tree, root, rect, 0, &mut out);
    out.buf
}

fn place(tree: &Tree, id: u32, rect: Rect, depth: usize, out: &mut Out) {
    let node = &tree.nodes[id as usize];
    if !node.is_dir() {
        out.push(rect, id, node.ext, depth, KIND_FILE);
        return;
    }
    let at = out.push(rect, id, 0, depth, KIND_DIR);
    let area = rect.w * rect.h;
    if area < MIN_SPLIT || node.size == 0 || out.count >= out.max {
        out.set_kind(at, KIND_DIR_LEAF);
        return;
    }
    let mut kids: Vec<(u64, u32)> = tree
        .children(id)
        .map(|c| (tree.nodes[c as usize].size, c))
        .filter(|(s, _)| *s > 0)
        .collect();
    if kids.is_empty() {
        out.set_kind(at, KIND_DIR_LEAF);
        return;
    }
    kids.sort_by(|a, b| b.0.cmp(&a.0));
    let total: u64 = kids.iter().map(|k| k.0).sum();
    let scale = area / total as f64;
    // Les éléments trop petits pour être vus (ou au-delà du budget) sont regroupés.
    let budget = out.max.saturating_sub(out.count).max(1);
    let mut keep = kids.iter().take_while(|k| k.0 as f64 * scale >= MIN_AREA).count();
    keep = keep.min(budget);
    let rest: u64 = kids[keep..].iter().map(|k| k.0).sum();
    let mut values: Vec<f64> = kids[..keep].iter().map(|k| k.0 as f64 * scale).collect();
    if rest > 0 {
        values.push(rest as f64 * scale);
    }
    let rects = squarify(&values, rect);
    for (i, r) in rects.into_iter().enumerate() {
        if i < keep {
            place(tree, kids[i].1, r, depth + 1, out);
        } else {
            out.push(r, id, 0, depth + 1, KIND_REST);
        }
    }
}

/// Rapport d'aspect le plus défavorable d'une rangée (surfaces triées décroissantes).
fn worst(sum: f64, max: f64, min: f64, side: f64) -> f64 {
    let s2 = sum * sum;
    let w2 = side * side;
    (w2 * max / s2).max(s2 / (w2 * min))
}

/// `areas` : surfaces en px², triées de la plus grande à la plus petite
/// (le regroupement final peut être plus grand, ce n'est pas grave).
fn squarify(areas: &[f64], rect: Rect) -> Vec<Rect> {
    let mut out = Vec::with_capacity(areas.len());
    let mut r = rect;
    let mut i = 0;
    while i < areas.len() {
        let side = r.w.min(r.h).max(1e-9);
        let mut sum = areas[i];
        let mut max = areas[i];
        let mut min = areas[i];
        let mut j = i + 1;
        while j < areas.len() {
            let a = areas[j];
            let (ns, nmax, nmin) = (sum + a, max.max(a), min.min(a));
            if worst(ns, nmax, nmin, side) > worst(sum, max, min, side) {
                break;
            }
            sum = ns;
            max = nmax;
            min = nmin;
            j += 1;
        }
        let last = j == areas.len();
        if r.w >= r.h {
            // rangée verticale à gauche
            let w = if last { r.w } else { (sum / r.h.max(1e-9)).min(r.w) };
            let mut y = r.y;
            for (k, a) in areas[i..j].iter().enumerate() {
                let hh = if k + 1 == j - i { r.y + r.h - y } else { a / w.max(1e-9) };
                out.push(Rect { x: r.x, y, w, h: hh });
                y += hh;
            }
            r = Rect { x: r.x + w, y: r.y, w: r.w - w, h: r.h };
        } else {
            let hh = if last { r.h } else { (sum / r.w.max(1e-9)).min(r.h) };
            let mut x = r.x;
            for (k, a) in areas[i..j].iter().enumerate() {
                let ww = if k + 1 == j - i { r.x + r.w - x } else { a / hh.max(1e-9) };
                out.push(Rect { x, y: r.y, w: ww, h: hh });
                x += ww;
            }
            r = Rect { x: r.x, y: r.y + hh, w: r.w, h: r.h - hh };
        }
        i = j;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn squarify_fills_rect() {
        let areas = [6.0, 6.0, 4.0, 3.0, 2.0, 2.0, 1.0];
        let rects = squarify(&areas, Rect { x: 0.0, y: 0.0, w: 6.0, h: 4.0 });
        assert_eq!(rects.len(), areas.len());
        let total: f64 = rects.iter().map(|r| r.w * r.h).sum();
        assert!((total - 24.0).abs() < 1e-6);
        for (r, a) in rects.iter().zip(areas) {
            assert!((r.w * r.h - a).abs() < 1e-6, "{} vs {}", r.w * r.h, a);
        }
    }
}
