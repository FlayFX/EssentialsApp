//! App « Projets Claude » : lancement de projets, suivi Git et lecture des
//! conversations Claude Code enregistrées sur le PC.

use serde::Serialize;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

// ---------- Lancement ----------

/// Lance la commande d'un projet dans son dossier, dans un nouveau terminal
/// quand c'est possible pour que l'utilisateur voie ce qui se passe.
#[tauri::command]
pub async fn project_run(path: String, command: String, title: Option<String>) -> Result<(), String> {
    let dir = Path::new(&path);
    if !dir.is_dir() {
        return Err(format!("Dossier introuvable : {path}"));
    }
    if command.trim().is_empty() {
        return Err("Aucune commande de lancement définie.".into());
    }
    let title = title.unwrap_or_else(|| "Projet".into());

    #[cfg(windows)]
    let result = Command::new("cmd")
        .args(["/C", "start", &title, "/D", &path, "cmd", "/K", &command])
        .spawn();

    #[cfg(target_os = "macos")]
    let result = {
        let script = format!(
            "tell application \"Terminal\" to do script \"cd {} && {}\"",
            path.replace('"', "\\\""),
            command.replace('"', "\\\"")
        );
        let _ = &title;
        Command::new("osascript").args(["-e", &script]).spawn()
    };

    #[cfg(all(unix, not(target_os = "macos")))]
    let result = {
        let _ = &title;
        Command::new("x-terminal-emulator")
            .args(["-e", "sh", "-c", &format!("{command}; exec $SHELL")])
            .current_dir(dir)
            .spawn()
            .or_else(|_| {
                Command::new("sh")
                    .args(["-c", &command])
                    .current_dir(dir)
                    .spawn()
            })
    };

    result
        .map(|_| ())
        .map_err(|e| format!("Impossible de lancer : {e}"))
}

/// Ouvre le dossier dans VS Code (ou l'éditeur `code` disponible).
#[tauri::command]
pub async fn project_open_editor(path: String) -> Result<(), String> {
    #[cfg(windows)]
    let r = Command::new("cmd").args(["/C", "code", &path]).spawn();
    #[cfg(not(windows))]
    let r = Command::new("code").arg(&path).spawn();
    r.map(|_| ())
        .map_err(|_| "VS Code (commande « code ») introuvable.".into())
}

// ---------- Suivi Git ----------

#[derive(Serialize)]
pub struct Commit {
    hash: String,
    message: String,
    author: String,
    /// Secondes depuis l'époque Unix.
    date: u64,
}

#[derive(Serialize, Default)]
pub struct GitSummary {
    is_repo: bool,
    branch: String,
    total_commits: u64,
    first_commit: u64,
    last_commit: u64,
    /// Estimation du temps passé : sessions de travail déduites des commits.
    estimated_minutes: u64,
    sessions: u64,
    commits_7d: u64,
    uncommitted_files: u64,
    recent: Vec<Commit>,
}

fn git(path: &str, args: &[&str]) -> Option<String> {
    let out = Command::new("git")
        .arg("-C")
        .arg(path)
        .args(args)
        .output()
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Regroupe les commits en sessions (moins de 2 h d'écart) ; chaque session
/// compte sa durée + 30 min pour le travail avant le premier commit.
fn estimate(mut times: Vec<u64>) -> (u64, u64) {
    const GAP: u64 = 2 * 3600;
    const LEAD: u64 = 30 * 60;
    times.sort_unstable();
    let mut total = 0;
    let mut sessions = 0;
    let mut start = 0;
    let mut prev = 0;
    for (i, t) in times.iter().copied().enumerate() {
        if i == 0 || t - prev > GAP {
            if i > 0 {
                total += prev - start + LEAD;
            }
            sessions += 1;
            start = t;
        }
        prev = t;
    }
    if !times.is_empty() {
        total += prev - start + LEAD;
    }
    (total / 60, sessions)
}

#[tauri::command]
pub async fn project_git_summary(path: String) -> GitSummary {
    tauri::async_runtime::spawn_blocking(move || {
        if git(&path, &["rev-parse", "--is-inside-work-tree"]).is_none() {
            return GitSummary::default();
        }
        let branch = git(&path, &["branch", "--show-current"])
            .unwrap_or_default()
            .trim()
            .to_string();
        let log = git(
            &path,
            &[
                "log",
                "--pretty=format:%H%x1f%s%x1f%an%x1f%ct",
                "-n",
                "2000",
            ],
        )
        .unwrap_or_default();
        let commits: Vec<Commit> = log
            .lines()
            .filter_map(|l| {
                let mut p = l.split('\u{1f}');
                Some(Commit {
                    hash: p.next()?.chars().take(7).collect(),
                    message: p.next()?.to_string(),
                    author: p.next()?.to_string(),
                    date: p.next()?.trim().parse().ok()?,
                })
            })
            .collect();
        let now = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let (estimated_minutes, sessions) = estimate(commits.iter().map(|c| c.date).collect());
        let uncommitted = git(&path, &["status", "--porcelain"])
            .map(|s| s.lines().count() as u64)
            .unwrap_or(0);
        GitSummary {
            is_repo: true,
            branch,
            total_commits: git(&path, &["rev-list", "--count", "HEAD"])
                .and_then(|s| s.trim().parse().ok())
                .unwrap_or(commits.len() as u64),
            first_commit: commits.last().map(|c| c.date).unwrap_or(0),
            last_commit: commits.first().map(|c| c.date).unwrap_or(0),
            estimated_minutes,
            sessions,
            commits_7d: commits
                .iter()
                .filter(|c| now.saturating_sub(c.date) < 7 * 86400)
                .count() as u64,
            uncommitted_files: uncommitted,
            recent: commits.into_iter().take(15).collect(),
        }
    })
    .await
    .unwrap_or_default()
}

// ---------- Conversations Claude Code ----------

fn claude_projects_dir() -> Option<PathBuf> {
    dirs::home_dir().map(|h| h.join(".claude").join("projects"))
}

#[derive(Serialize)]
pub struct ClaudeStatus {
    claude_code_found: bool,
    projects: u64,
}

#[tauri::command]
pub async fn claude_status() -> ClaudeStatus {
    let dir = claude_projects_dir();
    let projects = dir
        .as_ref()
        .and_then(|d| fs::read_dir(d).ok())
        .map(|it| it.flatten().filter(|e| e.path().is_dir()).count() as u64)
        .unwrap_or(0);
    ClaudeStatus {
        claude_code_found: dir.is_some_and(|d| d.is_dir()),
        projects,
    }
}

/// Claude Code range les conversations d'un dossier dans
/// ~/.claude/projects/<chemin où chaque caractère non alphanumérique devient '-'>.
fn encoded(path: &str) -> String {
    path.trim_end_matches(['/', '\\'])
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

#[derive(Serialize)]
pub struct SessionInfo {
    id: String,
    file: String,
    title: String,
    messages: u64,
    /// Secondes depuis l'époque Unix.
    updated: u64,
}

fn text_of(content: &serde_json::Value) -> Option<String> {
    match content {
        serde_json::Value::String(s) => Some(s.clone()),
        serde_json::Value::Array(blocks) => {
            let parts: Vec<String> = blocks
                .iter()
                .filter_map(|b| match b.get("type")?.as_str()? {
                    "text" => b.get("text")?.as_str().map(str::to_string),
                    "tool_use" => Some(format!("🔧 {}", b.get("name")?.as_str()?)),
                    _ => None,
                })
                .collect();
            (!parts.is_empty()).then(|| parts.join("\n"))
        }
        _ => None,
    }
}

#[tauri::command]
pub async fn claude_sessions(path: String) -> Vec<SessionInfo> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(root) = claude_projects_dir() else {
            return Vec::new();
        };
        let dir = root.join(encoded(&path));
        let Ok(entries) = fs::read_dir(&dir) else {
            return Vec::new();
        };
        let mut out: Vec<SessionInfo> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|x| x == "jsonl"))
            .filter_map(|p| {
                let updated = fs::metadata(&p)
                    .ok()?
                    .modified()
                    .ok()?
                    .duration_since(UNIX_EPOCH)
                    .ok()?
                    .as_secs();
                let reader = BufReader::new(fs::File::open(&p).ok()?);
                let mut title = String::new();
                let mut summary = String::new();
                let mut messages = 0;
                for line in reader.lines().map_while(Result::ok) {
                    let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) else {
                        continue;
                    };
                    match v.get("type").and_then(|t| t.as_str()) {
                        Some("summary") => {
                            summary = v
                                .get("summary")
                                .and_then(|s| s.as_str())
                                .unwrap_or_default()
                                .to_string();
                        }
                        Some("user") | Some("assistant") => {
                            messages += 1;
                            if title.is_empty()
                                && v.get("type").and_then(|t| t.as_str()) == Some("user")
                            {
                                if let Some(t) = v
                                    .get("message")
                                    .and_then(|m| m.get("content"))
                                    .and_then(text_of)
                                {
                                    if !t.starts_with('<') {
                                        title = t.chars().take(120).collect();
                                    }
                                }
                            }
                        }
                        _ => {}
                    }
                }
                Some(SessionInfo {
                    id: p.file_stem()?.to_string_lossy().into_owned(),
                    file: p.to_string_lossy().into_owned(),
                    title: if summary.is_empty() { title } else { summary },
                    messages,
                    updated,
                })
            })
            .filter(|s| s.messages > 0)
            .collect();
        out.sort_by(|a, b| b.updated.cmp(&a.updated));
        out
    })
    .await
    .unwrap_or_default()
}

#[derive(Serialize)]
pub struct SessionMessage {
    role: String,
    text: String,
    timestamp: String,
}

#[tauri::command]
pub async fn claude_session_messages(file: String) -> Result<Vec<SessionMessage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        // Seuls les fichiers du dossier des conversations Claude Code sont lisibles.
        let root = claude_projects_dir()
            .and_then(|r| r.canonicalize().ok())
            .ok_or("Claude Code introuvable")?;
        let path = Path::new(&file).canonicalize().map_err(|e| e.to_string())?;
        if !path.starts_with(&root) {
            return Err("Accès refusé".into());
        }
        let reader = BufReader::new(fs::File::open(&path).map_err(|e| e.to_string())?);
        Ok(reader
            .lines()
            .map_while(Result::ok)
            .filter_map(|line| {
                let v: serde_json::Value = serde_json::from_str(&line).ok()?;
                let role = v.get("type")?.as_str()?;
                if role != "user" && role != "assistant" {
                    return None;
                }
                let text = text_of(v.get("message")?.get("content")?)?;
                Some(SessionMessage {
                    role: role.to_string(),
                    text,
                    timestamp: v
                        .get("timestamp")
                        .and_then(|t| t.as_str())
                        .unwrap_or_default()
                        .to_string(),
                })
            })
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}
