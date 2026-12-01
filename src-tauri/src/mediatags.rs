//! Lecture légère des étiquettes audio / vidéo, sans dépendance :
//! ID3v2 / ID3v1 + durée MP3 (Xing, VBRI ou débit constant), FLAC (Vorbis
//! comments + STREAMINFO), Ogg Vorbis / Opus, MP4 / M4A / MOV (ilst + mvhd),
//! WAV (LIST INFO + débit). On ne lit que l'en-tête et la fin du fichier.

use serde::Serialize;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

#[derive(Serialize, Default)]
pub struct MediaMeta {
    path: String,
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    /// Durée en secondes.
    duration: Option<f64>,
}

pub fn read(path: &Path) -> MediaMeta {
    let mut m = MediaMeta { path: path.to_string_lossy().into_owned(), ..Default::default() };
    let ext = path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    let Ok(mut f) = File::open(path) else { return m };
    let len = f.metadata().map(|x| x.len()).unwrap_or(0);
    let _ = match ext.as_str() {
        "mp3" => mp3(&mut f, len, &mut m),
        "flac" => flac(&mut f, &mut m),
        "ogg" | "oga" | "opus" => ogg(&mut f, len, &mut m),
        "m4a" | "mp4" | "m4v" | "mov" | "aac" | "3gp" => mp4(&mut f, len, &mut m),
        "wav" => wav(&mut f, &mut m),
        _ => None,
    };
    let clean = |s: &mut Option<String>| {
        if let Some(v) = s {
            let t = v.trim_matches(|c: char| c == '\0' || c.is_whitespace()).to_string();
            *s = (!t.is_empty()).then_some(t);
        }
    };
    clean(&mut m.title);
    clean(&mut m.artist);
    clean(&mut m.album);
    m.duration = m.duration.filter(|d| d.is_finite() && *d > 0.0);
    m
}

fn read_at(f: &mut File, off: u64, n: usize) -> Option<Vec<u8>> {
    f.seek(SeekFrom::Start(off)).ok()?;
    let mut buf = Vec::with_capacity(n);
    f.take(n as u64).read_to_end(&mut buf).ok()?;
    Some(buf)
}

fn be32(b: &[u8], o: usize) -> Option<u32> {
    b.get(o..o + 4).map(|x| u32::from_be_bytes([x[0], x[1], x[2], x[3]]))
}
fn le32(b: &[u8], o: usize) -> Option<u32> {
    b.get(o..o + 4).map(|x| u32::from_le_bytes([x[0], x[1], x[2], x[3]]))
}
fn be64(b: &[u8], o: usize) -> Option<u64> {
    b.get(o..o + 8).map(|x| u64::from_be_bytes([x[0], x[1], x[2], x[3], x[4], x[5], x[6], x[7]]))
}

fn latin1(b: &[u8]) -> String {
    b.iter().take_while(|&&c| c != 0).map(|&c| c as char).collect()
}

/// UTF-8 si possible, sinon Latin-1 (vieilles étiquettes WAV).
fn text8(b: &[u8]) -> String {
    let b = b.split(|&c| c == 0).next().unwrap_or_default();
    std::str::from_utf8(b).map(str::to_string).unwrap_or_else(|_| latin1(b))
}

fn utf16(b: &[u8], big: bool) -> String {
    let v: Vec<u16> = b.chunks_exact(2).map(|c| if big { u16::from_be_bytes([c[0], c[1]]) } else { u16::from_le_bytes([c[0], c[1]]) }).take_while(|&c| c != 0).collect();
    String::from_utf16_lossy(&v)
}

// ---------- MP3 ----------

/// Texte d'une trame ID3 (premier octet = encodage).
fn id3_text(b: &[u8]) -> Option<String> {
    let (&enc, rest) = b.split_first()?;
    Some(match enc {
        0 => latin1(rest),
        1 => match rest {
            [0xFF, 0xFE, r @ ..] => utf16(r, false),
            [0xFE, 0xFF, r @ ..] => utf16(r, true),
            r => utf16(r, false),
        },
        2 => utf16(rest, true),
        _ => String::from_utf8_lossy(rest.split(|&c| c == 0).next().unwrap_or_default()).into_owned(),
    })
}

fn syncsafe(b: &[u8]) -> usize {
    b.iter().take(4).fold(0usize, |a, &x| (a << 7) | (x & 0x7F) as usize)
}

/// Lit l'étiquette ID3v2 ; renvoie la position du début de l'audio.
fn id3v2(f: &mut File, m: &mut MediaMeta) -> Option<u64> {
    let head = read_at(f, 0, 10)?;
    if head.len() < 10 || &head[0..3] != b"ID3" {
        return Some(0);
    }
    let ver = head[3];
    let flags = head[5];
    let size = syncsafe(&head[6..10]);
    let total = 10 + size + if flags & 0x10 != 0 { 10 } else { 0 };
    // Les trames de texte sont au début ; les pochettes, souvent énormes, sont ignorées.
    let tag = read_at(f, 10, size.min(512 * 1024))?;
    let mut o = 0usize;
    if flags & 0x40 != 0 && ver >= 3 {
        o = if ver == 4 { syncsafe(tag.get(0..4)?) } else { be32(&tag, 0)? as usize + 4 };
    }
    let (id_len, head_len) = if ver == 2 { (3, 6) } else { (4, 10) };
    while o + head_len <= tag.len() {
        let id = &tag[o..o + id_len];
        if id[0] == 0 {
            break;
        }
        let fsize = match ver {
            2 => ((tag[o + 3] as usize) << 16) | ((tag[o + 4] as usize) << 8) | tag[o + 5] as usize,
            4 => syncsafe(&tag[o + 4..o + 8]),
            _ => be32(&tag, o + 4)? as usize,
        };
        let Some(body) = tag.get(o + head_len..(o + head_len + fsize).min(tag.len())) else { break };
        let slot = match id {
            b"TIT2" | b"TT2" => Some(&mut m.title),
            b"TPE1" | b"TP1" => Some(&mut m.artist),
            b"TALB" | b"TAL" => Some(&mut m.album),
            _ => None,
        };
        if let Some(s) = slot {
            if s.is_none() {
                *s = id3_text(body);
            }
        }
        if fsize == 0 {
            break;
        }
        o += head_len + fsize;
    }
    Some(total as u64)
}

fn mp3(f: &mut File, len: u64, m: &mut MediaMeta) -> Option<()> {
    let start = id3v2(f, m).unwrap_or(0);
    // ID3v1 à la fin, si l'ID3v2 manque.
    let mut end = len;
    if len >= 128 {
        if let Some(t) = read_at(f, len - 128, 128) {
            if t.starts_with(b"TAG") {
                end = len - 128;
                if m.title.is_none() {
                    m.title = Some(latin1(&t[3..33]));
                }
                if m.artist.is_none() {
                    m.artist = Some(latin1(&t[33..63]));
                }
                if m.album.is_none() {
                    m.album = Some(latin1(&t[63..93]));
                }
            }
        }
    }
    // Première trame audio.
    let buf = read_at(f, start, 16 * 1024)?;
    let pos = buf.windows(4).position(|w| {
        w[0] == 0xFF && w[1] & 0xE0 == 0xE0 && (w[1] >> 1) & 3 == 1 && w[2] >> 4 != 0 && w[2] >> 4 != 15 && (w[2] >> 2) & 3 != 3
    })?;
    let h = &buf[pos..];
    let version = (h[1] >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
    let mpeg1 = version == 3;
    let rates = [44100.0, 48000.0, 32000.0];
    let sr = rates[((h[2] >> 2) & 3) as usize] / if mpeg1 { 1.0 } else if version == 2 { 2.0 } else { 4.0 };
    let br_tab: [u32; 15] = if mpeg1 { [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] } else { [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
    let bitrate = br_tab[(h[2] >> 4) as usize] as f64 * 1000.0;
    let spf = if mpeg1 { 1152.0 } else { 576.0 };
    let mono = h[3] >> 6 == 3;
    let side = match (mpeg1, mono) {
        (true, false) => 32,
        (true, true) => 17,
        (false, false) => 17,
        (false, true) => 9,
    };
    let x = 4 + side;
    let frames = if h.get(x..x + 4).is_some_and(|t| t == b"Xing" || t == b"Info") && be32(h, x + 4)? & 1 != 0 {
        be32(h, x + 8)
    } else if h.get(36..40) == Some(b"VBRI") {
        be32(h, 36 + 14)
    } else {
        None
    };
    m.duration = match frames {
        Some(n) if n > 0 => Some(n as f64 * spf / sr),
        _ if bitrate > 0.0 => Some((end.saturating_sub(start + pos as u64)) as f64 * 8.0 / bitrate),
        _ => None,
    };
    Some(())
}

// ---------- Vorbis comments (FLAC, Ogg) ----------

fn vorbis_comments(b: &[u8], m: &mut MediaMeta) -> Option<()> {
    let vendor = le32(b, 0)? as usize;
    let mut o = 4 + vendor;
    let count = le32(b, o)?;
    o += 4;
    for _ in 0..count.min(500) {
        let l = le32(b, o)? as usize;
        o += 4;
        let s = String::from_utf8_lossy(b.get(o..o + l)?);
        o += l;
        if let Some((k, v)) = s.split_once('=') {
            let slot = match k.to_ascii_uppercase().as_str() {
                "TITLE" => &mut m.title,
                "ARTIST" => &mut m.artist,
                "ALBUM" => &mut m.album,
                _ => continue,
            };
            if slot.is_none() {
                *slot = Some(v.to_string());
            }
        }
    }
    Some(())
}

fn flac(f: &mut File, m: &mut MediaMeta) -> Option<()> {
    let head = read_at(f, 0, 4)?;
    if head != b"fLaC" {
        return None;
    }
    let mut off = 4u64;
    for _ in 0..64 {
        let h = read_at(f, off, 4)?;
        if h.len() < 4 {
            break;
        }
        let last = h[0] & 0x80 != 0;
        let kind = h[0] & 0x7F;
        let len = ((h[1] as usize) << 16) | ((h[2] as usize) << 8) | h[3] as usize;
        if kind == 0 {
            let b = read_at(f, off + 4, len.min(64))?;
            if b.len() >= 18 {
                let sr = ((b[10] as u64) << 12) | ((b[11] as u64) << 4) | (b[12] as u64 >> 4);
                let total = ((b[13] as u64 & 0x0F) << 32) | be32(&b, 14)? as u64;
                if sr > 0 {
                    m.duration = Some(total as f64 / sr as f64);
                }
            }
        } else if kind == 4 {
            let b = read_at(f, off + 4, len.min(256 * 1024))?;
            vorbis_comments(&b, m);
        }
        if last {
            break;
        }
        off += 4 + len as u64;
    }
    Some(())
}

fn ogg(f: &mut File, len: u64, m: &mut MediaMeta) -> Option<()> {
    let head = read_at(f, 0, 64 * 1024)?;
    let find = |pat: &[u8]| head.windows(pat.len()).position(|w| w == pat);
    let rate = if let Some(p) = find(b"\x01vorbis") {
        le32(&head, p + 12).map(|r| r as f64)
    } else {
        find(b"OpusHead").map(|_| 48000.0)
    };
    if let Some(p) = find(b"\x03vorbis") {
        vorbis_comments(&head[p + 7..], m);
    } else if let Some(p) = find(b"OpusTags") {
        vorbis_comments(&head[p + 8..], m);
    }
    // Position du dernier échantillon : dans la dernière page Ogg.
    let tail_start = len.saturating_sub(64 * 1024);
    let tail = read_at(f, tail_start, 64 * 1024)?;
    let last = tail.windows(4).rposition(|w| w == b"OggS")?;
    let gp = tail.get(last + 6..last + 14).map(|x| u64::from_le_bytes([x[0], x[1], x[2], x[3], x[4], x[5], x[6], x[7]]))?;
    if let Some(r) = rate.filter(|r| *r > 0.0) {
        m.duration = Some(gp as f64 / r);
    }
    Some(())
}

// ---------- MP4 / M4A / MOV ----------

/// Parcourt les boîtes (atomes) d'un bloc : (type, début du contenu, fin).
fn boxes(b: &[u8]) -> Vec<([u8; 4], usize, usize)> {
    let mut out = Vec::new();
    let mut o = 0usize;
    while o + 8 <= b.len() {
        let Some(size) = be32(b, o) else { break };
        let kind = [b[o + 4], b[o + 5], b[o + 6], b[o + 7]];
        let (head, size) = match size {
            1 => match be64(b, o + 8) {
                Some(s) => (16usize, s as usize),
                None => break,
            },
            0 => (8, b.len() - o),
            s => (8, s as usize),
        };
        if size < head {
            break;
        }
        let end = (o + size).min(b.len());
        out.push((kind, o + head, end));
        o += size;
    }
    out
}

fn mp4(f: &mut File, len: u64, m: &mut MediaMeta) -> Option<()> {
    // Cherche « moov » parmi les boîtes du premier niveau sans lire « mdat ».
    let mut off = 0u64;
    let moov = loop {
        if off + 8 > len {
            return None;
        }
        let h = read_at(f, off, 16)?;
        let size32 = be32(&h, 0)? as u64;
        let size = match size32 {
            1 => be64(&h, 8)?,
            0 => len - off,
            s => s,
        };
        if &h[4..8] == b"moov" {
            // Gros film : « mvhd » (la durée) est au début, on ne lit que 64 Ko.
            let n = if size > 2 * 1024 * 1024 { 64 * 1024 } else { size };
            break read_at(f, off, n as usize)?;
        }
        if size < 8 {
            return None;
        }
        off += size;
    };
    let top = boxes(&moov);
    let (_, s, e) = *top.first()?;
    let inner = &moov[s..e];
    for (kind, s, e) in boxes(inner) {
        let b = &inner[s..e];
        if &kind == b"mvhd" {
            let (scale, dur) = if b.first() == Some(&1) { (be32(b, 20)?, be64(b, 24)?) } else { (be32(b, 12)?, be32(b, 16)? as u64) };
            if scale > 0 {
                m.duration = Some(dur as f64 / scale as f64);
            }
        } else if &kind == b"udta" {
            for (k2, s2, e2) in boxes(b) {
                if &k2 != b"meta" || e2 < s2 + 4 {
                    continue;
                }
                let meta = &b[s2 + 4..e2];
                for (k3, s3, e3) in boxes(meta) {
                    if &k3 != b"ilst" {
                        continue;
                    }
                    let ilst = &meta[s3..e3];
                    for (k4, s4, e4) in boxes(ilst) {
                        let item = &ilst[s4..e4];
                        let text = boxes(item)
                            .into_iter()
                            .find(|(k, _, _)| k == b"data")
                            .and_then(|(_, ds, de)| item.get(ds + 8..de))
                            .map(|t| String::from_utf8_lossy(t).into_owned());
                        let slot = match &k4 {
                            b"\xA9nam" => &mut m.title,
                            b"\xA9ART" | b"aART" => &mut m.artist,
                            b"\xA9alb" => &mut m.album,
                            _ => continue,
                        };
                        if slot.is_none() {
                            *slot = text;
                        }
                    }
                }
            }
        }
    }
    Some(())
}

// ---------- WAV ----------

fn wav(f: &mut File, m: &mut MediaMeta) -> Option<()> {
    let h = read_at(f, 0, 12)?;
    if h.len() < 12 || &h[0..4] != b"RIFF" || &h[8..12] != b"WAVE" {
        return None;
    }
    let mut off = 12u64;
    let mut byte_rate = 0u32;
    for _ in 0..64 {
        let c = read_at(f, off, 8)?;
        if c.len() < 8 {
            break;
        }
        let size = le32(&c, 4)? as u64;
        match &c[0..4] {
            b"fmt " => byte_rate = le32(&read_at(f, off + 8, 16)?, 8)?,
            b"data" => {
                if byte_rate > 0 {
                    m.duration = Some(size as f64 / byte_rate as f64);
                }
            }
            b"LIST" => {
                let b = read_at(f, off + 8, size.min(64 * 1024) as usize)?;
                if b.starts_with(b"INFO") {
                    let mut o = 4;
                    while o + 8 <= b.len() {
                        let l = le32(&b, o + 4)? as usize;
                        let v = b.get(o + 8..(o + 8 + l).min(b.len())).map(text8);
                        match &b[o..o + 4] {
                            b"INAM" => m.title = v,
                            b"IART" => m.artist = v,
                            b"IPRD" => m.album = v,
                            _ => {}
                        }
                        o += 8 + l + (l & 1);
                    }
                }
            }
            _ => {}
        }
        off += 8 + size + (size & 1);
    }
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("ea-tags-{}-{name}", std::process::id()));
        std::fs::write(&p, bytes).unwrap();
        p
    }

    #[test]
    fn id3_and_cbr_duration() {
        let mut b = b"ID3\x03\x00\x00".to_vec();
        let title = b"\x00Ma chanson";
        let artist = b"\x00Artiste";
        let mut frames = Vec::new();
        for (id, body) in [(b"TIT2", &title[..]), (b"TPE1", &artist[..])] {
            frames.extend_from_slice(id);
            frames.extend_from_slice(&(body.len() as u32).to_be_bytes());
            frames.extend_from_slice(&[0, 0]);
            frames.extend_from_slice(body);
        }
        let n = frames.len();
        b.extend_from_slice(&[0, 0, (n >> 7) as u8 & 0x7F, n as u8 & 0x7F]);
        b.extend_from_slice(&frames);
        // Trames MPEG1 Layer III à 128 kb/s, 44,1 kHz : 1 s = 16 000 octets.
        let mut audio = vec![0u8; 16_000];
        audio[0..4].copy_from_slice(&[0xFF, 0xFB, 0x90, 0x00]);
        b.extend_from_slice(&audio);
        let p = tmp("a.mp3", &b);
        let m = read(&p);
        let _ = std::fs::remove_file(&p);
        assert_eq!(m.title.as_deref(), Some("Ma chanson"));
        assert_eq!(m.artist.as_deref(), Some("Artiste"));
        assert!((m.duration.unwrap() - 1.0).abs() < 0.01);
    }

    #[test]
    fn wav_duration() {
        let mut b = b"RIFF\0\0\0\0WAVEfmt ".to_vec();
        b.extend_from_slice(&16u32.to_le_bytes());
        b.extend_from_slice(&[1, 0, 1, 0]);
        b.extend_from_slice(&8000u32.to_le_bytes());
        b.extend_from_slice(&16000u32.to_le_bytes());
        b.extend_from_slice(&[2, 0, 16, 0]);
        b.extend_from_slice(b"data");
        b.extend_from_slice(&32000u32.to_le_bytes());
        b.extend_from_slice(&vec![0u8; 32000]);
        let p = tmp("b.wav", &b);
        let m = read(&p);
        let _ = std::fs::remove_file(&p);
        assert!((m.duration.unwrap() - 2.0).abs() < 0.01);
    }
}
