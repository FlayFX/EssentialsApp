//! Vidéo : téléchargement (yt-dlp), enregistrement d'écran, clips des
//! dernières secondes (tampon de relecture) et export du montage (FFmpeg).
//!
//! FFmpeg et yt-dlp sont des outils libres externes : l'app les cherche dans
//! le PATH (et dans le dossier des liens WinGet sur Windows) et peut lancer
//! leur installation. Les longues opérations envoient leur progression avec
//! les événements « media-progress » et « media-done ».

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

// ---------- État ----------

struct Recording {
    child: Child,
    path: PathBuf,
    started: u64,
}

struct Replay {
    child: Child,
    dir: PathBuf,
    seconds: u32,
}

#[derive(Default)]
pub struct MediaState {
    jobs: Arc<Mutex<HashMap<String, Arc<Mutex<Child>>>>>,
    recording: Mutex<Option<Recording>>,
    replay: Mutex<Option<Replay>>,
    /// Derniers réglages d'enregistrement (réutilisés par le raccourci).
    last_record: Mutex<Option<CaptureOptions>>,
}

#[derive(Deserialize, Clone)]
pub struct CaptureOptions {
    fps: u32,
    /// Périphérique audio (Windows : nom DirectShow ; Linux : « default ») ou rien.
    audio: Option<String>,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

// ---------- Outils externes ----------

/// Cherche un exécutable dans le PATH et les emplacements d'installation courants.
pub fn find_tool(name: &str) -> Option<PathBuf> {
    let exe = if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    };
    #[allow(unused_mut)]
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    // WinGet crée ses liens ici ; le PATH de l'app n'est mis à jour qu'au redémarrage.
    #[cfg(windows)]
    if let Some(l) = dirs::data_local_dir() {
        dirs.push(l.join(r"Microsoft\WinGet\Links"));
    }
    #[cfg(target_os = "macos")]
    {
        dirs.push("/opt/homebrew/bin".into());
        dirs.push("/usr/local/bin".into());
    }
    dirs.into_iter().map(|d| d.join(&exe)).find(|p| p.is_file())
}

/// Commande sans fenêtre de console (Windows).
fn quiet(program: &Path) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c
}

fn tool(name: &str) -> Result<PathBuf, String> {
    find_tool(name).ok_or_else(|| {
        let label = if name == "yt-dlp" { "yt-dlp" } else { "FFmpeg" };
        format!("{label} n'est pas installé. Installe-le depuis l'écran « Outils nécessaires » de l'app.")
    })
}

#[derive(Serialize)]
pub struct ToolsStatus {
    ffmpeg: Option<String>,
    ffprobe: Option<String>,
    ytdlp: Option<String>,
}

#[tauri::command]
pub async fn tools_status() -> ToolsStatus {
    let s = |n: &str| find_tool(n).map(|p| p.to_string_lossy().into_owned());
    ToolsStatus {
        ffmpeg: s("ffmpeg"),
        ffprobe: s("ffprobe"),
        ytdlp: s("yt-dlp"),
    }
}

/// Lance l'installation d'un outil (Windows : WinGet, dans une console visible).
#[tauri::command]
pub async fn tool_install(name: String) -> Result<(), String> {
    let id = match name.as_str() {
        "ffmpeg" => "Gyan.FFmpeg",
        "yt-dlp" => "yt-dlp.yt-dlp",
        _ => return Err("Outil inconnu".into()),
    };
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args([
                "/C",
                "start",
                "Installation",
                "cmd",
                "/K",
                "winget",
                "install",
                "-e",
                "--id",
                id,
                "--accept-source-agreements",
                "--accept-package-agreements",
            ])
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("WinGet introuvable : {e}"))
    }
    #[cfg(target_os = "macos")]
    {
        let _ = id;
        Err(format!(
            "Installe-le dans le Terminal : brew install {name}"
        ))
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = id;
        Err(format!(
            "Installe-le avec ton gestionnaire de paquets, par exemple : sudo apt install {name}"
        ))
    }
}

// ---------- Dossiers ----------

fn base_dir() -> Result<PathBuf, String> {
    dirs::video_dir()
        .or_else(dirs::home_dir)
        .map(|d| d.join("EssentialsApp"))
        .ok_or_else(|| "Dossier Vidéos introuvable".into())
}

fn sub_dir(kind: &str) -> Result<PathBuf, String> {
    let name = match kind {
        "recordings" => "Enregistrements",
        "clips" => "Clips",
        "downloads" => "Téléchargements",
        "exports" => "Montages",
        _ => return Err("Dossier inconnu".into()),
    };
    let d = base_dir()?.join(name);
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

#[tauri::command]
pub async fn media_dir(kind: String) -> Result<String, String> {
    Ok(sub_dir(&kind)?.to_string_lossy().into_owned())
}

// ---------- Tâches longues (progression) ----------

#[derive(Serialize, Clone)]
struct Progress {
    id: String,
    percent: f64,
    text: String,
}

#[derive(Serialize, Clone)]
struct Done {
    id: String,
    ok: bool,
    path: Option<String>,
    error: Option<String>,
}

/// Lance `cmd`, lit sa sortie ligne par ligne avec `parse`, et prévient l'interface.
/// `parse` renvoie une progression, et peut noter le fichier produit.
fn run_job(
    app: &AppHandle,
    state: &MediaState,
    id: String,
    mut cmd: Command,
    output: Option<PathBuf>,
    parse: impl Fn(&str, &mut Option<PathBuf>) -> Option<(f64, String)> + Send + 'static,
) -> Result<(), String> {
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let child = Arc::new(Mutex::new(child));
    state
        .jobs
        .lock()
        .map_err(|e| e.to_string())?
        .insert(id.clone(), child.clone());
    let jobs = state.jobs.clone();
    let app = app.clone();

    // Les messages d'erreur arrivent sur stderr : on garde les dernières lignes.
    let errors = Arc::new(Mutex::new(Vec::<String>::new()));
    if let Some(err) = stderr {
        let errors = errors.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(err).lines().map_while(Result::ok) {
                if let Ok(mut e) = errors.lock() {
                    e.push(line);
                    if e.len() > 8 {
                        e.remove(0);
                    }
                }
            }
        });
    }

    std::thread::spawn(move || {
        let mut produced = output;
        if let Some(out) = stdout {
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                if let Some((percent, text)) = parse(&line, &mut produced) {
                    let _ = app.emit(
                        "media-progress",
                        Progress {
                            id: id.clone(),
                            percent,
                            text,
                        },
                    );
                }
            }
        }
        let status = child.lock().ok().and_then(|mut c| c.wait().ok());
        let cancelled = !jobs.lock().map(|j| j.contains_key(&id)).unwrap_or(false);
        let _ = jobs.lock().map(|mut j| j.remove(&id));
        let ok = status.is_some_and(|s| s.success()) && !cancelled;
        let error = (!ok).then(|| {
            if cancelled {
                "Annulé".to_string()
            } else {
                errors
                    .lock()
                    .map(|e| {
                        e.iter()
                            .rev()
                            .find(|l| !l.trim().is_empty())
                            .cloned()
                            .unwrap_or_default()
                    })
                    .unwrap_or_default()
            }
        });
        let _ = app.emit(
            "media-done",
            Done {
                id,
                ok,
                path: produced
                    .filter(|_| ok)
                    .map(|p| p.to_string_lossy().into_owned()),
                error,
            },
        );
    });
    Ok(())
}

#[tauri::command]
pub fn job_cancel(state: State<'_, MediaState>, id: String) {
    if let Some(child) = state.jobs.lock().ok().and_then(|mut j| j.remove(&id)) {
        let _ = child.lock().map(|mut c| c.kill());
    }
}

// ---------- Téléchargement (yt-dlp) ----------

fn check_url(url: &str) -> Result<(), String> {
    if url.starts_with("https://") || url.starts_with("http://") {
        Ok(())
    } else {
        Err("Colle une adresse qui commence par https://".into())
    }
}

#[derive(Serialize)]
pub struct VideoInfo {
    title: String,
    uploader: String,
    duration: f64,
    thumbnail: String,
    site: String,
    heights: Vec<u32>,
}

#[tauri::command]
pub async fn ytdlp_info(url: String) -> Result<VideoInfo, String> {
    check_url(&url)?;
    let ytdlp = tool("yt-dlp")?;
    tauri::async_runtime::spawn_blocking(move || {
        let out = quiet(&ytdlp)
            .args(["-J", "--no-warnings", "--no-playlist", &url])
            .output()
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr);
            return Err(err
                .lines()
                .last()
                .unwrap_or("Vidéo introuvable")
                .to_string());
        }
        let v: serde_json::Value =
            serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())?;
        let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
        let mut heights: Vec<u32> = v
            .get("formats")
            .and_then(|f| f.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|f| f.get("height")?.as_u64().map(|h| h as u32))
                    .collect()
            })
            .unwrap_or_default();
        heights.sort_unstable_by(|a, b| b.cmp(a));
        heights.dedup();
        Ok(VideoInfo {
            title: s("title"),
            uploader: s("uploader"),
            duration: v.get("duration").and_then(|d| d.as_f64()).unwrap_or(0.0),
            thumbnail: s("thumbnail"),
            site: s("extractor_key"),
            heights,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn ytdlp_download(
    app: AppHandle,
    state: State<'_, MediaState>,
    id: String,
    url: String,
    mode: String,
    quality: Option<u32>,
    audio_format: Option<String>,
) -> Result<(), String> {
    check_url(&url)?;
    let ytdlp = tool("yt-dlp")?;
    let dest = sub_dir("downloads")?;
    let mut cmd = quiet(&ytdlp);
    cmd.args(["--no-playlist", "--newline", "--no-color", "--no-warnings"])
        .args([
            "--progress-template",
            "download:%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s",
        ])
        .args(["--print", "after_move:filepath"])
        .arg("-o")
        .arg(dest.join("%(title).150B [%(id)s].%(ext)s"));
    if let Some(ff) = find_tool("ffmpeg").and_then(|p| p.parent().map(Path::to_path_buf)) {
        cmd.arg("--ffmpeg-location").arg(ff);
    }
    if mode == "audio" {
        let fmt = match audio_format.as_deref() {
            Some("m4a") => "m4a",
            Some("wav") => "wav",
            _ => "mp3",
        };
        cmd.args(["-x", "--audio-format", fmt, "--audio-quality", "0"]);
    } else {
        let f = match quality {
            Some(h) if h > 0 => format!("bv*[height<={h}]+ba/b[height<={h}]/bv*+ba/b"),
            _ => "bv*+ba/b".to_string(),
        };
        cmd.args(["-f", &f, "--merge-output-format", "mp4"]);
    }
    cmd.arg(&url);
    run_job(&app, &state, id, cmd, None, |line, produced| {
        if let Some(rest) = line.strip_prefix("download:") {
            let mut p = rest.split('|');
            let pct = p
                .next()
                .unwrap_or("")
                .trim()
                .trim_end_matches('%')
                .trim()
                .parse::<f64>()
                .unwrap_or(0.0);
            let speed = p.next().unwrap_or("").trim();
            let eta = p.next().unwrap_or("").trim();
            return Some((pct.min(100.0), format!("{speed} · reste {eta}")));
        }
        let path = PathBuf::from(line.trim());
        if path.is_file() {
            *produced = Some(path);
            return Some((100.0, "Terminé".into()));
        }
        None
    })
}

// ---------- Capture d'écran vidéo (FFmpeg) ----------

/// Arguments d'entrée FFmpeg pour capturer l'écran (et l'audio) selon le système.
fn capture_input(o: &CaptureOptions) -> Vec<String> {
    let fps = o.fps.clamp(10, 60).to_string();
    let mut a: Vec<String> = Vec::new();
    #[cfg(windows)]
    {
        a.extend(
            [
                "-f",
                "gdigrab",
                "-framerate",
                &fps,
                "-draw_mouse",
                "1",
                "-i",
                "desktop",
            ]
            .map(String::from),
        );
        if let Some(dev) = &o.audio {
            a.extend([
                "-f".into(),
                "dshow".into(),
                "-i".into(),
                format!("audio={dev}"),
            ]);
        }
    }
    #[cfg(target_os = "macos")]
    {
        let input = if o.audio.is_some() {
            "Capture screen 0:0"
        } else {
            "Capture screen 0:none"
        };
        a.extend(
            [
                "-f",
                "avfoundation",
                "-framerate",
                &fps,
                "-capture_cursor",
                "1",
                "-i",
                input,
            ]
            .map(String::from),
        );
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let display = std::env::var("DISPLAY").unwrap_or_else(|_| ":0".into());
        a.extend([
            "-f".into(),
            "x11grab".into(),
            "-framerate".into(),
            fps.clone(),
            "-i".into(),
            display,
        ]);
        if let Some(dev) = &o.audio {
            a.extend(["-f".into(), "pulse".into(), "-i".into(), dev.clone()]);
        }
    }
    a
}

/// Dimensions paires (exigées par H.264 en yuv420p).
const EVEN: &str = "scale=trunc(iw/2)*2:trunc(ih/2)*2";

fn start_ffmpeg(args: &[String]) -> Result<Child, String> {
    let ffmpeg = tool("ffmpeg")?;
    let mut child = quiet(&ffmpeg)
        .args(["-hide_banner", "-loglevel", "error", "-y"])
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    // Si FFmpeg s'arrête tout de suite, c'est une erreur (périphérique, droits…).
    std::thread::sleep(Duration::from_millis(1200));
    if let Ok(Some(_)) = child.try_wait() {
        let mut msg = String::new();
        if let Some(err) = child.stderr.take() {
            msg = BufReader::new(err)
                .lines()
                .map_while(Result::ok)
                .last()
                .unwrap_or_default();
        }
        return Err(format!("La capture n'a pas pu démarrer : {msg}"));
    }
    Ok(child)
}

/// Arrête FFmpeg proprement (touche « q ») pour que le fichier soit lisible.
fn stop_ffmpeg(mut child: Child) {
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(b"q\n");
    }
    for _ in 0..50 {
        if let Ok(Some(_)) = child.try_wait() {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
}

#[derive(Serialize)]
pub struct RecordStatus {
    recording: bool,
    since: u64,
    path: Option<String>,
    replay: bool,
    replay_seconds: u32,
}

#[tauri::command]
pub fn record_status(state: State<'_, MediaState>) -> RecordStatus {
    let rec = state.recording.lock().ok();
    let rep = state.replay.lock().ok();
    let r = rec.as_ref().and_then(|r| r.as_ref());
    let p = rep.as_ref().and_then(|r| r.as_ref());
    RecordStatus {
        recording: r.is_some(),
        since: r.map(|r| r.started).unwrap_or(0),
        path: r.map(|r| r.path.to_string_lossy().into_owned()),
        replay: p.is_some(),
        replay_seconds: p.map(|p| p.seconds).unwrap_or(0),
    }
}

fn do_record_start(app: &AppHandle, o: CaptureOptions) -> Result<String, String> {
    let state = app.state::<MediaState>();
    let mut rec = state.recording.lock().map_err(|e| e.to_string())?;
    if rec.is_some() {
        return Err("Un enregistrement est déjà en cours.".into());
    }
    let path = sub_dir("recordings")?.join(format!(
        "Enregistrement {}.mp4",
        crate::screenshot::chrono_like()
    ));
    let mut args = capture_input(&o);
    args.extend(
        [
            "-vf", EVEN, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt",
            "yuv420p",
        ]
        .map(String::from),
    );
    if o.audio.is_some() {
        args.extend(["-c:a", "aac", "-b:a", "160k"].map(String::from));
    }
    args.push(path.to_string_lossy().into_owned());
    let child = start_ffmpeg(&args)?;
    *rec = Some(Recording {
        child,
        path: path.clone(),
        started: now(),
    });
    if let Ok(mut l) = state.last_record.lock() {
        *l = Some(o);
    }
    let _ = app.emit("record-changed", ());
    Ok(path.to_string_lossy().into_owned())
}

fn do_record_stop(app: &AppHandle) -> Result<String, String> {
    let state = app.state::<MediaState>();
    let rec = state
        .recording
        .lock()
        .map_err(|e| e.to_string())?
        .take()
        .ok_or("Aucun enregistrement en cours.")?;
    let path = rec.path.clone();
    stop_ffmpeg(rec.child);
    let _ = app.emit("record-changed", ());
    let _ = app.emit("recording-saved", path.to_string_lossy().into_owned());
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn record_start(app: AppHandle, options: CaptureOptions) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || do_record_start(&app, options))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn record_stop(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || do_record_stop(&app))
        .await
        .map_err(|e| e.to_string())?
}

/// Raccourci « record » : démarre ou arrête l'enregistrement.
pub fn hotkey_record(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let recording = app
            .state::<MediaState>()
            .recording
            .lock()
            .map(|r| r.is_some())
            .unwrap_or(false);
        let result = if recording {
            do_record_stop(&app)
        } else {
            let o = app
                .state::<MediaState>()
                .last_record
                .lock()
                .ok()
                .and_then(|l| l.clone())
                .unwrap_or(CaptureOptions {
                    fps: 30,
                    audio: None,
                });
            do_record_start(&app, o)
        };
        if let Err(e) = result {
            let _ = app.emit("media-error", e);
        }
    });
}

/// Micros et entrées audio disponibles (Windows : DirectShow).
#[tauri::command]
pub async fn audio_devices() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        {
            let Some(ffmpeg) = find_tool("ffmpeg") else {
                return Vec::new();
            };
            let Ok(out) = quiet(&ffmpeg)
                .args([
                    "-hide_banner",
                    "-list_devices",
                    "true",
                    "-f",
                    "dshow",
                    "-i",
                    "dummy",
                ])
                .output()
            else {
                return Vec::new();
            };
            // Lignes du type : [dshow @ …] "Microphone (Realtek Audio)" (audio)
            String::from_utf8_lossy(&out.stderr)
                .lines()
                .filter(|l| l.contains("(audio)"))
                .filter_map(|l| l.split('"').nth(1).map(str::to_string))
                .collect()
        }
        #[cfg(not(windows))]
        {
            vec!["default".to_string()]
        }
    })
    .await
    .unwrap_or_default()
}

// ---------- Clips : tampon des dernières secondes ----------

const SEGMENT: u32 = 2;

fn replay_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("replay");
    let _ = fs::remove_dir_all(&d);
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

#[tauri::command]
pub async fn clips_start(
    app: AppHandle,
    seconds: u32,
    options: CaptureOptions,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<MediaState>();
        let mut rep = state.replay.lock().map_err(|e| e.to_string())?;
        if rep.is_some() {
            return Err("Les clips sont déjà actifs.".into());
        }
        let seconds = seconds.clamp(10, 300);
        let dir = replay_dir(&app)?;
        let fps = options.fps.clamp(10, 60);
        let mut args = capture_input(&options);
        args.extend(
            [
                "-vf",
                EVEN,
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-crf",
                "26",
                "-pix_fmt",
                "yuv420p",
            ]
            .map(String::from),
        );
        args.extend(["-g".into(), (fps * SEGMENT).to_string()]);
        if options.audio.is_some() {
            args.extend(["-c:a", "aac", "-b:a", "128k"].map(String::from));
        }
        args.extend(
            [
                "-f",
                "segment",
                "-segment_time",
                &SEGMENT.to_string(),
                "-reset_timestamps",
                "1",
            ]
            .map(String::from),
        );
        // FFmpeg tient lui-même la liste ordonnée des segments terminés.
        let keep = seconds / SEGMENT + 1;
        args.extend(["-segment_wrap".into(), (keep + 4).to_string()]);
        args.extend([
            "-segment_list".into(),
            dir.join("segments.csv").to_string_lossy().into_owned(),
        ]);
        args.extend(["-segment_list_type", "csv"].map(String::from));
        args.extend(["-segment_list_size".into(), keep.to_string()]);
        args.push(dir.join("seg%03d.ts").to_string_lossy().into_owned());
        let child = start_ffmpeg(&args)?;
        *rep = Some(Replay {
            child,
            dir,
            seconds,
        });
        let _ = app.emit("record-changed", ());
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn clips_stop(app: AppHandle, state: State<'_, MediaState>) -> Result<(), String> {
    if let Some(r) = state.replay.lock().map_err(|e| e.to_string())?.take() {
        stop_ffmpeg(r.child);
        let _ = fs::remove_dir_all(r.dir);
    }
    let _ = app.emit("record-changed", ());
    Ok(())
}

fn do_clip_save(app: &AppHandle) -> Result<String, String> {
    let state = app.state::<MediaState>();
    let (dir, seconds) = {
        let rep = state.replay.lock().map_err(|e| e.to_string())?;
        let r = rep
            .as_ref()
            .ok_or("Active d'abord les clips (tampon de relecture).")?;
        (r.dir.clone(), r.seconds)
    };
    // Segments terminés, du plus ancien au plus récent (liste tenue par FFmpeg).
    let _ = seconds;
    let csv = fs::read_to_string(dir.join("segments.csv")).unwrap_or_default();
    let segs: Vec<PathBuf> = csv
        .lines()
        .filter_map(|l| l.split(',').next())
        .map(|name| dir.join(name.trim()))
        .filter(|p| p.is_file())
        .collect();
    if segs.is_empty() {
        return Err(
            "Pas encore assez d'images enregistrées, réessaie dans quelques secondes.".into(),
        );
    }
    let list = dir.join("list.txt");
    let content: String = segs
        .iter()
        .map(|p| format!("file '{}'\n", p.to_string_lossy().replace('\'', "'\\''")))
        .collect();
    fs::write(&list, content).map_err(|e| e.to_string())?;
    let out = sub_dir("clips")?.join(format!("Clip {}.mp4", crate::screenshot::chrono_like()));
    let ffmpeg = tool("ffmpeg")?;
    let status = quiet(&ffmpeg)
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
        ])
        .arg(&list)
        .args(["-c", "copy", "-movflags", "+faststart"])
        .arg(&out)
        .status()
        .map_err(|e| e.to_string())?;
    if !status.success() {
        return Err("Impossible d'assembler le clip.".into());
    }
    let path = out.to_string_lossy().into_owned();
    let _ = app.emit("clip-saved", path.clone());
    Ok(path)
}

#[tauri::command]
pub async fn clip_save(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || do_clip_save(&app))
        .await
        .map_err(|e| e.to_string())?
}

pub fn hotkey_clip(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = do_clip_save(&app) {
            let _ = app.emit("media-error", e);
        }
    });
}

// ---------- Montage (FFmpeg) ----------

#[derive(Serialize, Clone, Copy)]
pub struct Probe {
    duration: f64,
    width: u32,
    height: u32,
    has_audio: bool,
}

fn probe(path: &str) -> Result<Probe, String> {
    let ffprobe = tool("ffprobe")?;
    let out = quiet(&ffprobe)
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration:stream=codec_type,width,height",
            "-of",
            "json",
            path,
        ])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err("Fichier vidéo illisible".into());
    }
    let v: serde_json::Value = serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())?;
    let streams = v
        .get("streams")
        .and_then(|s| s.as_array())
        .cloned()
        .unwrap_or_default();
    let video = streams
        .iter()
        .find(|s| s.get("codec_type").and_then(|c| c.as_str()) == Some("video"));
    Ok(Probe {
        duration: v
            .pointer("/format/duration")
            .and_then(|d| d.as_str())
            .and_then(|d| d.parse().ok())
            .unwrap_or(0.0),
        width: video.and_then(|s| s.get("width")?.as_u64()).unwrap_or(0) as u32,
        height: video.and_then(|s| s.get("height")?.as_u64()).unwrap_or(0) as u32,
        has_audio: streams
            .iter()
            .any(|s| s.get("codec_type").and_then(|c| c.as_str()) == Some("audio")),
    })
}

#[tauri::command]
pub async fn video_probe(path: String) -> Result<Probe, String> {
    tauri::async_runtime::spawn_blocking(move || probe(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[derive(Deserialize)]
pub struct ClipSpec {
    path: String,
    start: f64,
    end: f64,
}

#[derive(Deserialize)]
pub struct ExportSpec {
    clips: Vec<ClipSpec>,
    /// mp4, webm, gif ou mp3.
    format: String,
    /// Hauteur de sortie (0 = celle du premier clip).
    height: u32,
    mute: bool,
    speed: f64,
    volume: f64,
    dest: String,
}

/// Construit la commande FFmpeg du montage : découpe, mise à l'échelle,
/// vitesse, volume, puis assemblage des clips à la suite.
#[tauri::command]
pub async fn video_export(app: AppHandle, id: String, spec: ExportSpec) -> Result<(), String> {
    if spec.clips.is_empty() {
        return Err("Ajoute au moins un clip.".into());
    }
    let ext = match spec.format.as_str() {
        "mp4" | "webm" | "gif" | "mp3" => spec.format.clone(),
        _ => return Err("Format non pris en charge".into()),
    };
    let dest = PathBuf::from(&spec.dest).with_extension(&ext);
    let ffmpeg = tool("ffmpeg")?;
    let probes: Vec<Probe> = tauri::async_runtime::spawn_blocking({
        let paths: Vec<String> = spec.clips.iter().map(|c| c.path.clone()).collect();
        move || {
            paths
                .iter()
                .map(|p| probe(p))
                .collect::<Result<Vec<_>, _>>()
        }
    })
    .await
    .map_err(|e| e.to_string())??;

    let speed = spec.speed.clamp(0.5, 2.0);
    let first = probes[0];
    let h = if spec.height > 0 {
        spec.height
    } else {
        first.height.max(2)
    };
    let w = ((first.width as f64 * h as f64 / first.height.max(1) as f64) / 2.0).round() as u32 * 2;
    let audio_only = ext == "mp3";
    let with_audio = !spec.mute && ext != "gif";

    let mut cmd = quiet(&ffmpeg);
    cmd.args(["-hide_banner", "-y", "-progress", "pipe:1", "-nostats"]);
    let mut filters = Vec::new();
    let mut concat_in = String::new();
    let mut extra_inputs = 0usize;
    let n = spec.clips.len();
    let mut total = 0.0;
    for (i, c) in spec.clips.iter().enumerate() {
        cmd.arg("-i").arg(&c.path);
        let (s, e) = (c.start.max(0.0), c.end.max(c.start + 0.1));
        total += (e - s) / speed;
        if !audio_only {
            filters.push(format!(
                "[{i}:v]trim=start={s}:end={e},setpts=(PTS-STARTPTS)/{speed},scale={w}:{h}:force_original_aspect_ratio=decrease,\
                 pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v{i}]"
            ));
        }
        if with_audio || audio_only {
            if probes[i].has_audio {
                filters.push(format!(
                    "[{i}:a]atrim=start={s}:end={e},asetpts=PTS-STARTPTS,atempo={speed},volume={vol}[a{i}]",
                    vol = spec.volume.clamp(0.0, 3.0)
                ));
            } else {
                // Clip sans son : on ajoute un silence de la bonne durée.
                extra_inputs += 1;
                filters.push(format!(
                    "[{k}:a]atrim=0:{d}[a{i}]",
                    k = n + extra_inputs - 1,
                    d = (e - s) / speed
                ));
            }
        }
        if !audio_only {
            concat_in.push_str(&format!("[v{i}]"));
        }
        if with_audio || audio_only {
            concat_in.push_str(&format!("[a{i}]"));
        }
    }
    for _ in 0..extra_inputs {
        cmd.args(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]);
    }
    let (v, a) = (
        if audio_only { 0 } else { 1 },
        if with_audio || audio_only { 1 } else { 0 },
    );
    let outs = format!(
        "{}{}",
        if v == 1 { "[v]" } else { "" },
        if a == 1 { "[a]" } else { "" }
    );
    filters.push(format!("{concat_in}concat=n={n}:v={v}:a={a}{outs}"));
    if ext == "gif" {
        filters.push("[v]fps=12,scale=480:-2:flags=lanczos,split[g0][g1];[g0]palettegen[pal];[g1][pal]paletteuse[gif]".into());
    }
    cmd.arg("-filter_complex").arg(filters.join(";"));
    match ext.as_str() {
        "mp4" => {
            cmd.args([
                "-map",
                "[v]",
                "-c:v",
                "libx264",
                "-preset",
                "medium",
                "-crf",
                "20",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
            ]);
            if a == 1 {
                cmd.args(["-map", "[a]", "-c:a", "aac", "-b:a", "192k"]);
            }
        }
        "webm" => {
            cmd.args([
                "-map",
                "[v]",
                "-c:v",
                "libvpx-vp9",
                "-b:v",
                "0",
                "-crf",
                "32",
                "-row-mt",
                "1",
            ]);
            if a == 1 {
                cmd.args(["-map", "[a]", "-c:a", "libopus", "-b:a", "128k"]);
            }
        }
        "gif" => {
            cmd.args(["-map", "[gif]"]);
        }
        _ => {
            cmd.args(["-map", "[a]", "-c:a", "libmp3lame", "-q:a", "2"]);
        }
    }
    cmd.arg(&dest);
    let state = app.state::<MediaState>();
    run_job(&app, &state, id, cmd, Some(dest), move |line, _| {
        let us = line
            .strip_prefix("out_time_us=")
            .or_else(|| line.strip_prefix("out_time_ms="))?;
        let secs = us.trim().parse::<f64>().ok()? / 1_000_000.0;
        Some((
            ((secs / total.max(0.1)) * 100.0).clamp(0.0, 99.0),
            format!("{secs:.0} s / {total:.0} s"),
        ))
    })
}

#[derive(Serialize)]
pub struct MediaFile {
    name: String,
    path: String,
    size: u64,
    modified: u64,
}

/// Vidéos d'un dossier de l'app (enregistrements, clips, téléchargements, montages).
#[tauri::command]
pub async fn media_list(kind: String) -> Result<Vec<MediaFile>, String> {
    let dir = sub_dir(&kind)?;
    let mut out: Vec<MediaFile> = fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            let ext = p.extension()?.to_str()?.to_lowercase();
            if !["mp4", "webm", "mkv", "mov", "mp3", "m4a", "wav", "gif"].contains(&ext.as_str()) {
                return None;
            }
            let meta = e.metadata().ok()?;
            Some(MediaFile {
                name: e.file_name().to_string_lossy().into_owned(),
                path: p.to_string_lossy().into_owned(),
                size: meta.len(),
                modified: meta
                    .modified()
                    .ok()?
                    .duration_since(UNIX_EPOCH)
                    .ok()?
                    .as_secs(),
            })
        })
        .collect();
    out.sort_by(|a, b| b.modified.cmp(&a.modified));
    Ok(out)
}
