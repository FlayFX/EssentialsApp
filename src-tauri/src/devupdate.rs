//! « Récupérer les nouveautés » : pour une app lancée depuis le code source
//! (git clone + `npm run tauri dev`), fait le `git pull` à la place de
//! l'utilisateur, puis `npm install` si les dépendances ont changé. Le mode
//! dev recharge ensuite l'interface et recompile le cœur tout seul.

use serde::Serialize;
use std::path::PathBuf;
use std::process::Command;

/// Dossier du projet (celui qui contient .git), connu à la compilation.
fn repo() -> Option<PathBuf> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent()?.to_path_buf();
    root.join(".git").exists().then_some(root)
}

/// Lance une commande sans ouvrir de fenêtre de console (Windows).
fn run(program: &str, args: &[&str], dir: &PathBuf) -> Result<String, String> {
    let mut cmd = Command::new(program);
    cmd.args(args).current_dir(dir);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().map_err(|e| format!("{program} introuvable : {e}"))?;
    let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
    if out.status.success() {
        Ok(text.trim().to_string())
    } else {
        Err(text.trim().to_string())
    }
}

/// Fichiers régénérés tout seuls par npm / cargo : on peut les remettre à zéro.
const GENERATED: &[&str] = &["package-lock.json", "src-tauri/Cargo.lock"];

/// Fichiers modifiés localement, hors fichiers générés.
fn local_changes(dir: &PathBuf) -> Vec<String> {
    run("git", &["status", "--porcelain", "--untracked-files=no"], dir)
        .unwrap_or_default()
        .lines()
        .filter_map(|l| l.get(3..).map(|f| f.trim().to_string()))
        .filter(|f| !GENERATED.contains(&f.as_str()))
        .collect()
}

#[derive(Serialize)]
pub struct DevStatus {
    /// Vrai si l'app tourne depuis un dossier git (sinon : app installée).
    available: bool,
    branch: String,
    head: String,
    /// Nombre de nouveautés sur GitHub pas encore récupérées.
    behind: u32,
    /// Résumé des nouveautés (titres des commits).
    changes: Vec<String>,
    /// Modifications locales non enregistrées (empêchent la mise à jour).
    dirty: bool,
}

/// Regarde sur GitHub s'il y a des nouveautés (git fetch).
#[tauri::command]
pub async fn dev_status() -> DevStatus {
    tauri::async_runtime::spawn_blocking(|| {
        let empty = DevStatus { available: false, branch: String::new(), head: String::new(), behind: 0, changes: vec![], dirty: false };
        let Some(dir) = repo() else { return empty };
        let _ = run("git", &["fetch", "--quiet"], &dir);
        let branch = run("git", &["rev-parse", "--abbrev-ref", "HEAD"], &dir).unwrap_or_default();
        let head = run("git", &["log", "-1", "--format=%h %s"], &dir).unwrap_or_default();
        let behind = run("git", &["rev-list", "--count", "HEAD..@{u}"], &dir).ok().and_then(|s| s.parse().ok()).unwrap_or(0);
        let changes = run("git", &["log", "--format=%s", "HEAD..@{u}", "-n", "15"], &dir)
            .map(|s| s.lines().map(str::to_string).filter(|l| !l.is_empty()).collect())
            .unwrap_or_default();
        let dirty = !local_changes(&dir).is_empty();
        DevStatus { available: true, branch, head, behind, changes, dirty }
    })
    .await
    .unwrap_or(DevStatus { available: false, branch: String::new(), head: String::new(), behind: 0, changes: vec![], dirty: false })
}

#[derive(Serialize)]
pub struct DevUpdate {
    updated: bool,
    from: String,
    to: String,
    /// Fichiers modifiés par la mise à jour.
    files: Vec<String>,
    /// Vrai si `npm install` a été relancé.
    npm: bool,
    /// Vrai si le cœur (Rust) change : l'app va se recompiler et redémarrer.
    rebuild: bool,
}

/// git pull (+ npm install si besoin).
#[tauri::command]
pub async fn dev_update() -> Result<DevUpdate, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let dir = repo().ok_or("Cette copie de l'app n'a pas été lancée depuis le code source (git).")?;
        let before = run("git", &["rev-parse", "HEAD"], &dir)?;
        // npm install / cargo réécrivent parfois ces fichiers : on les remet
        // comme sur GitHub pour que le pull passe.
        for f in GENERATED {
            let _ = run("git", &["checkout", "--", f], &dir);
        }
        run("git", &["pull", "--ff-only"], &dir).map_err(|e| {
            if e.contains("local changes") || e.contains("would be overwritten") {
                "Des fichiers ont été modifiés à la main dans le projet : mise à jour impossible sans les écraser.".to_string()
            } else {
                format!("git pull a échoué : {e}")
            }
        })?;
        let after = run("git", &["rev-parse", "HEAD"], &dir)?;
        if before == after {
            return Ok(DevUpdate { updated: false, from: before.clone(), to: after, files: vec![], npm: false, rebuild: false });
        }
        let files: Vec<String> = run("git", &["diff", "--name-only", &before, &after], &dir)?
            .lines()
            .map(str::to_string)
            .collect();
        let npm = files.iter().any(|f| f == "package.json" || f == "package-lock.json");
        if npm {
            let program = if cfg!(windows) { "npm.cmd" } else { "npm" };
            run(program, &["install", "--no-audit", "--no-fund"], &dir).map_err(|e| format!("npm install a échoué : {e}"))?;
        }
        let rebuild = files.iter().any(|f| f.starts_with("src-tauri/"));
        Ok(DevUpdate { updated: true, from: before[..7.min(before.len())].to_string(), to: after[..7.min(after.len())].to_string(), files, npm, rebuild })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Script qui lance l'app depuis le code sans fenêtre de console (Windows).
#[cfg(windows)]
fn launcher_script(dir: &std::path::Path) -> String {
    let d = dir.to_string_lossy().replace('"', "");
    format!(
        "' Lance EssentialsApp depuis le code source, sans fenêtre de console.\r\nSet sh = CreateObject(\"WScript.Shell\")\r\nsh.CurrentDirectory = \"{d}\"\r\nsh.Run \"cmd /c npm.cmd run tauri dev\", 0, False\r\n"
    )
}

/// Lanceur de l'app (mode code source) : sur le Bureau, ou au démarrage de Windows.
/// `place` = « desktop » ou « startup » ; `enable` = créer ou retirer.
#[tauri::command]
pub async fn dev_launcher(place: String, enable: bool) -> Result<String, String> {
    #[cfg(windows)]
    {
        let dir = repo().ok_or("Cette copie de l'app n'a pas été lancée depuis le code source (git).")?;
        let folder = match place.as_str() {
            "desktop" => dirs::desktop_dir().ok_or("Bureau introuvable")?,
            "startup" => dirs::data_dir().ok_or("Dossier introuvable")?.join("Microsoft\\Windows\\Start Menu\\Programs\\Startup"),
            _ => return Err("Emplacement inconnu".into()),
        };
        let file = folder.join("EssentialsApp.vbs");
        if enable {
            std::fs::write(&file, launcher_script(&dir)).map_err(|e| e.to_string())?;
        } else if file.exists() {
            std::fs::remove_file(&file).map_err(|e| e.to_string())?;
        }
        Ok(file.to_string_lossy().into_owned())
    }
    #[cfg(not(windows))]
    {
        let _ = (place, enable);
        Err("Disponible sur Windows.".into())
    }
}

/// Le lanceur de démarrage (mode code source) est-il en place ?
#[tauri::command]
pub async fn dev_launcher_status() -> bool {
    #[cfg(windows)]
    {
        dirs::data_dir()
            .map(|d| d.join("Microsoft\\Windows\\Start Menu\\Programs\\Startup\\EssentialsApp.vbs").exists())
            .unwrap_or(false)
    }
    #[cfg(not(windows))]
    false
}
