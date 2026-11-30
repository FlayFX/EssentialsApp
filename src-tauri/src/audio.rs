//! Mixeur audio façon EarTrumpet : volume général et volume de chaque app.
//!
//! - Windows : API Core Audio (WASAPI), avec le niveau sonore en direct.
//! - Linux : `pactl` (PulseAudio / PipeWire).
//! - macOS : volume général seulement (le système ne règle pas le son par app).
//!
//! Chaque app est identifiée par une clé (le nom de son exécutable) : régler
//! « chrome » règle tous les onglets / fenêtres de Chrome qui font du son.

use serde::Serialize;

#[derive(Serialize, Clone, Debug)]
pub struct AppVolume {
    /// Clé stable (nom de l'exécutable en minuscules, ou « system »).
    key: String,
    name: String,
    volume: f32,
    muted: bool,
    /// Niveau sonore actuel, de 0 à 1 (0 si le système ne le donne pas).
    peak: f32,
}

#[derive(Serialize, Debug)]
pub struct Mixer {
    device: String,
    volume: f32,
    muted: bool,
    peak: f32,
    apps: Vec<AppVolume>,
    /// Faux sur les systèmes qui ne gèrent pas le volume par app.
    per_app: bool,
}

/// « spotify.exe » → « Spotify ».
#[allow(dead_code)]
fn pretty(exe: &str) -> String {
    let stem = exe.rsplit(['\\', '/']).next().unwrap_or(exe);
    let stem = stem.strip_suffix(".exe").or_else(|| stem.strip_suffix(".EXE")).unwrap_or(stem);
    let known = [("msedge", "Edge"), ("chrome", "Chrome"), ("firefox", "Firefox"), ("discord", "Discord"), ("spotify", "Spotify"), ("steam", "Steam"), ("valorant-win64-shipping", "Valorant"), ("cs2", "Counter-Strike 2"), ("vlc", "VLC"), ("obs64", "OBS")];
    if let Some((_, n)) = known.iter().find(|(k, _)| stem.eq_ignore_ascii_case(k)) {
        return n.to_string();
    }
    let mut c = stem.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

// ------------------------------------------------------------------ Windows
#[cfg(windows)]
mod imp {
    use super::{pretty, AppVolume, Mixer};
    use windows::core::Interface;
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Media::Audio::Endpoints::{IAudioEndpointVolume, IAudioMeterInformation};
    use windows::Win32::Media::Audio::{
        eConsole, eRender, AudioSessionStateExpired, IAudioSessionControl2, IAudioSessionManager2, IMMDevice,
        IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ};

    fn device() -> windows::core::Result<IMMDevice> {
        unsafe {
            // Déjà initialisé sur ce fil : l'erreur est sans conséquence.
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            en.GetDefaultAudioEndpoint(eRender, eConsole)
        }
    }

    fn process_exe(pid: u32) -> Option<String> {
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut len);
            CloseHandle(h);
            if ok == 0 {
                return None;
            }
            let path = String::from_utf16_lossy(&buf[..len as usize]);
            path.rsplit('\\').next().map(|s| s.to_string())
        }
    }

    /// Toutes les sessions audio de l'appareil, avec leur clé d'app.
    fn sessions(dev: &IMMDevice) -> windows::core::Result<Vec<(String, IAudioSessionControl2)>> {
        unsafe {
            let mgr: IAudioSessionManager2 = dev.Activate(CLSCTX_ALL, None)?;
            let list = mgr.GetSessionEnumerator()?;
            let mut out = Vec::new();
            for i in 0..list.GetCount()? {
                let Ok(ctrl) = list.GetSession(i) else { continue };
                if ctrl.GetState().map(|s| s == AudioSessionStateExpired).unwrap_or(true) {
                    continue;
                }
                let Ok(c2) = ctrl.cast::<IAudioSessionControl2>() else { continue };
                let key = if c2.IsSystemSoundsSession().0 == 0 {
                    "system".to_string()
                } else {
                    match c2.GetProcessId().ok().and_then(process_exe) {
                        Some(exe) => exe.to_lowercase(),
                        None => continue,
                    }
                };
                out.push((key, c2));
            }
            Ok(out)
        }
    }

    pub fn read() -> Result<Mixer, String> {
        let r = (|| -> windows::core::Result<Mixer> {
            unsafe {
                let dev = device()?;
                let ep: IAudioEndpointVolume = dev.Activate(CLSCTX_ALL, None)?;
                let meter: Option<IAudioMeterInformation> = dev.Activate(CLSCTX_ALL, None).ok();
                let name = dev
                    .OpenPropertyStore(STGM_READ)
                    .and_then(|s| s.GetValue(&PKEY_Device_FriendlyName))
                    .map(|v| v.to_string())
                    .unwrap_or_else(|_| "Sortie audio".into());
                let mut apps: Vec<AppVolume> = Vec::new();
                for (key, c2) in sessions(&dev)? {
                    let Ok(vol) = c2.cast::<ISimpleAudioVolume>() else { continue };
                    let peak = c2.cast::<IAudioMeterInformation>().and_then(|m| m.GetPeakValue()).unwrap_or(0.0);
                    let volume = vol.GetMasterVolume().unwrap_or(1.0);
                    let muted = vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
                    // Plusieurs sessions pour la même app : on n'en garde qu'une ligne.
                    if let Some(a) = apps.iter_mut().find(|a| a.key == key) {
                        a.peak = a.peak.max(peak);
                        continue;
                    }
                    let name = if key == "system" { "Sons système".to_string() } else { pretty(&key) };
                    apps.push(AppVolume { key, name, volume, muted, peak });
                }
                apps.sort_by(|a, b| (a.key == "system").cmp(&(b.key == "system")).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
                Ok(Mixer {
                    device: name,
                    volume: ep.GetMasterVolumeLevelScalar().unwrap_or(0.0),
                    muted: ep.GetMute().map(|b| b.as_bool()).unwrap_or(false),
                    peak: meter.and_then(|m| m.GetPeakValue().ok()).unwrap_or(0.0),
                    apps,
                    per_app: true,
                })
            }
        })();
        r.map_err(|e| e.to_string())
    }

    pub fn set(key: &str, volume: Option<f32>, muted: Option<bool>) -> Result<(), String> {
        let r = (|| -> windows::core::Result<()> {
            unsafe {
                let dev = device()?;
                if key == "master" {
                    let ep: IAudioEndpointVolume = dev.Activate(CLSCTX_ALL, None)?;
                    if let Some(v) = volume {
                        ep.SetMasterVolumeLevelScalar(v.clamp(0.0, 1.0), std::ptr::null())?;
                    }
                    if let Some(m) = muted {
                        ep.SetMute(m, std::ptr::null())?;
                    }
                    return Ok(());
                }
                for (k, c2) in sessions(&dev)? {
                    if k != key {
                        continue;
                    }
                    let vol = c2.cast::<ISimpleAudioVolume>()?;
                    if let Some(v) = volume {
                        vol.SetMasterVolume(v.clamp(0.0, 1.0), std::ptr::null())?;
                    }
                    if let Some(m) = muted {
                        vol.SetMute(m, std::ptr::null())?;
                    }
                }
                Ok(())
            }
        })();
        r.map_err(|e| e.to_string())
    }
}

// ------------------------------------------------------------------ Linux
#[cfg(all(unix, not(target_os = "macos")))]
mod imp {
    use super::{pretty, AppVolume, Mixer};
    use std::process::Command;

    fn pactl(args: &[&str]) -> Result<String, String> {
        let out = Command::new("pactl")
            .args(args)
            .output()
            .map_err(|_| "pactl introuvable : installe PulseAudio ou PipeWire (pipewire-pulse).".to_string())?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    }

    /// Premier pourcentage trouvé dans un texte comme « front-left: 32768 /  50% / … ».
    fn percent(text: &str) -> f32 {
        text.split('/')
            .filter_map(|p| p.trim().strip_suffix('%'))
            .find_map(|p| p.trim().parse::<f32>().ok())
            .map(|p| p / 100.0)
            .unwrap_or(0.0)
    }

    fn inputs() -> Result<Vec<(u64, String, String, f32, bool)>, String> {
        let json = pactl(&["-f", "json", "list", "sink-inputs"])?;
        let list: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for i in list.as_array().cloned().unwrap_or_default() {
            let id = i["index"].as_u64().unwrap_or(0);
            let props = &i["properties"];
            let bin = props["application.process.binary"].as_str().or(props["application.name"].as_str()).unwrap_or("app").to_string();
            let name = props["application.name"].as_str().map(|s| s.to_string()).unwrap_or_else(|| pretty(&bin));
            let vol = i["volume"]
                .as_object()
                .and_then(|o| o.values().next())
                .and_then(|c| c["value_percent"].as_str())
                .and_then(|p| p.trim_end_matches('%').parse::<f32>().ok())
                .map(|p| p / 100.0)
                .unwrap_or(1.0);
            let muted = i["mute"].as_bool().unwrap_or(false);
            out.push((id, bin.to_lowercase(), name, vol, muted));
        }
        Ok(out)
    }

    pub fn read() -> Result<Mixer, String> {
        let volume = percent(&pactl(&["get-sink-volume", "@DEFAULT_SINK@"])?);
        let muted = pactl(&["get-sink-mute", "@DEFAULT_SINK@"])?.contains("yes");
        let device = pactl(&["get-default-sink"]).map(|s| s.trim().to_string()).unwrap_or_else(|_| "Sortie audio".into());
        let mut apps: Vec<AppVolume> = Vec::new();
        for (_, key, name, volume, muted) in inputs().unwrap_or_default() {
            if apps.iter().any(|a| a.key == key) {
                continue;
            }
            apps.push(AppVolume { key, name, volume, muted, peak: 0.0 });
        }
        Ok(Mixer { device, volume, muted, peak: 0.0, apps, per_app: true })
    }

    pub fn set(key: &str, volume: Option<f32>, muted: Option<bool>) -> Result<(), String> {
        if key == "master" {
            if let Some(v) = volume {
                pactl(&["set-sink-volume", "@DEFAULT_SINK@", &format!("{}%", (v.clamp(0.0, 1.0) * 100.0).round())])?;
            }
            if let Some(m) = muted {
                pactl(&["set-sink-mute", "@DEFAULT_SINK@", if m { "1" } else { "0" }])?;
            }
            return Ok(());
        }
        for (id, k, ..) in inputs()? {
            if k != key {
                continue;
            }
            let id = id.to_string();
            if let Some(v) = volume {
                pactl(&["set-sink-input-volume", &id, &format!("{}%", (v.clamp(0.0, 1.0) * 100.0).round())])?;
            }
            if let Some(m) = muted {
                pactl(&["set-sink-input-mute", &id, if m { "1" } else { "0" }])?;
            }
        }
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn reads_percent() {
            assert_eq!(super::percent("Volume: front-left: 32768 /  50% / -18.06 dB,"), 0.5);
        }
    }
}

// ------------------------------------------------------------------ macOS
#[cfg(target_os = "macos")]
mod imp {
    use super::Mixer;
    use std::process::Command;

    fn osa(script: &str) -> Result<String, String> {
        let out = Command::new("osascript").args(["-e", script]).output().map_err(|e| e.to_string())?;
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }

    pub fn read() -> Result<Mixer, String> {
        let volume = osa("output volume of (get volume settings)")?.parse::<f32>().unwrap_or(0.0) / 100.0;
        let muted = osa("output muted of (get volume settings)")? == "true";
        Ok(Mixer { device: "Sortie audio".into(), volume, muted, peak: 0.0, apps: vec![], per_app: false })
    }

    pub fn set(key: &str, volume: Option<f32>, muted: Option<bool>) -> Result<(), String> {
        if key != "master" {
            return Err("macOS ne permet pas de régler le volume app par app.".into());
        }
        if let Some(v) = volume {
            osa(&format!("set volume output volume {}", (v.clamp(0.0, 1.0) * 100.0).round()))?;
        }
        if let Some(m) = muted {
            osa(&format!("set volume output muted {}", m))?;
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn audio_mixer() -> Result<Mixer, String> {
    tauri::async_runtime::spawn_blocking(imp::read).await.map_err(|e| e.to_string())?
}

/// `key` = « master » pour le volume général, sinon la clé d'une app.
#[tauri::command]
pub async fn audio_set(key: String, volume: Option<f32>, muted: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || imp::set(&key, volume, muted)).await.map_err(|e| e.to_string())?
}
