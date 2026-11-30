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

#[derive(Serialize, Clone, Debug)]
pub struct Output {
    id: String,
    name: String,
    default: bool,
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
#[allow(non_snake_case)]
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

    /// Interface non documentée de Windows pour changer la sortie par défaut
    /// (la même qu'utilisent EarTrumpet et SoundSwitch).
    #[windows::core::interface("f8679f50-850a-41cf-9c72-430f290290c8")]
    unsafe trait IPolicyConfig: windows::core::IUnknown {
        fn GetMixFormat(&self, id: windows::core::PCWSTR, f: *mut *mut core::ffi::c_void) -> windows::core::HRESULT;
        fn GetDeviceFormat(&self, id: windows::core::PCWSTR, d: i32, f: *mut *mut core::ffi::c_void) -> windows::core::HRESULT;
        fn ResetDeviceFormat(&self, id: windows::core::PCWSTR) -> windows::core::HRESULT;
        fn SetDeviceFormat(&self, id: windows::core::PCWSTR, a: *mut core::ffi::c_void, b: *mut core::ffi::c_void) -> windows::core::HRESULT;
        fn GetProcessingPeriod(&self, id: windows::core::PCWSTR, d: i32, a: *mut i64, b: *mut i64) -> windows::core::HRESULT;
        fn SetProcessingPeriod(&self, id: windows::core::PCWSTR, a: *mut i64) -> windows::core::HRESULT;
        fn GetShareMode(&self, id: windows::core::PCWSTR, m: *mut core::ffi::c_void) -> windows::core::HRESULT;
        fn SetShareMode(&self, id: windows::core::PCWSTR, m: *mut core::ffi::c_void) -> windows::core::HRESULT;
        fn GetPropertyValue(&self, id: windows::core::PCWSTR, k: *const core::ffi::c_void, v: *mut core::ffi::c_void) -> windows::core::HRESULT;
        fn SetPropertyValue(&self, id: windows::core::PCWSTR, k: *const core::ffi::c_void, v: *mut core::ffi::c_void) -> windows::core::HRESULT;
        fn SetDefaultEndpoint(&self, id: windows::core::PCWSTR, role: windows::Win32::Media::Audio::ERole) -> windows::core::HRESULT;
        fn SetEndpointVisibility(&self, id: windows::core::PCWSTR, visible: i32) -> windows::core::HRESULT;
    }
    const CPOLICY_CONFIG_CLIENT: windows::core::GUID = windows::core::GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

    fn device_id(dev: &IMMDevice) -> windows::core::Result<String> {
        unsafe {
            let p = dev.GetId()?;
            let s = p.to_string().unwrap_or_default();
            windows::Win32::System::Com::CoTaskMemFree(Some(p.0 as *const core::ffi::c_void));
            Ok(s)
        }
    }

    pub fn outputs() -> Result<Vec<super::Output>, String> {
        let r = (|| -> windows::core::Result<Vec<super::Output>> {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
                let default = en.GetDefaultAudioEndpoint(eRender, eConsole).ok().and_then(|d| device_id(&d).ok()).unwrap_or_default();
                let list = en.EnumAudioEndpoints(eRender, windows::Win32::Media::Audio::DEVICE_STATE_ACTIVE)?;
                let mut out = Vec::new();
                for i in 0..list.GetCount()? {
                    let Ok(dev) = list.Item(i) else { continue };
                    let Ok(id) = device_id(&dev) else { continue };
                    let name = dev
                        .OpenPropertyStore(STGM_READ)
                        .and_then(|s| s.GetValue(&PKEY_Device_FriendlyName))
                        .map(|v| v.to_string())
                        .unwrap_or_else(|_| "Sortie audio".into());
                    out.push(super::Output { default: id == default, id, name });
                }
                Ok(out)
            }
        })();
        r.map_err(|e| e.to_string())
    }

    pub fn set_output(id: &str) -> Result<(), String> {
        let r = (|| -> windows::core::Result<()> {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let pc: IPolicyConfig = CoCreateInstance(&CPOLICY_CONFIG_CLIENT, None, CLSCTX_ALL)?;
                let wide: Vec<u16> = id.encode_utf16().chain(std::iter::once(0)).collect();
                let pid = windows::core::PCWSTR(wide.as_ptr());
                for role in [eConsole, windows::Win32::Media::Audio::eMultimedia, windows::Win32::Media::Audio::eCommunications] {
                    pc.SetDefaultEndpoint(pid, role).ok()?;
                }
                Ok(())
            }
        })();
        r.map_err(|e| e.to_string())
    }

    // --- Sortie audio d'une seule app (Paramètres Windows > Son > Volume
    // des applications et préférences de périphérique). Interface interne de
    // Windows 10 1803+ ; l'identifiant a changé avec Windows 11 (build 21390).
    #[windows::core::interface("ab3d4648-e242-459f-b02f-541c70306324")]
    unsafe trait IAudioPolicyConfigFactory: windows::core::IUnknown {}
    #[windows::core::interface("2a59116d-6c4f-45e0-a74f-707e3fef9258")]
    unsafe trait IAudioPolicyConfigFactoryDownlevel: windows::core::IUnknown {}

    /// Identifiants (PID) de tous les processus portant ce nom d'exécutable.
    fn pids_of(exe: &str) -> Vec<u32> {
        use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
        let mut out = Vec::new();
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap.is_null() || snap as isize == -1 {
                return out;
            }
            let mut e: PROCESSENTRY32W = std::mem::zeroed();
            e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut ok = Process32FirstW(snap, &mut e);
            while ok != 0 {
                let len = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
                if String::from_utf16_lossy(&e.szExeFile[..len]).eq_ignore_ascii_case(exe) {
                    out.push(e.th32ProcessID);
                }
                ok = Process32NextW(snap, &mut e);
            }
            windows_sys::Win32::Foundation::CloseHandle(snap);
        }
        out
    }

    /// Envoie le son de `exe` vers la sortie `device_id` (None = sortie par défaut).
    pub fn set_app_output(exe: &str, device_id: Option<&str>) -> Result<usize, String> {
        use windows::core::HSTRING;
        use windows::Win32::System::WinRT::RoGetActivationFactory;
        let exe = if exe.to_lowercase().ends_with(".exe") { exe.to_string() } else { format!("{exe}.exe") };
        let pids = pids_of(&exe);
        if pids.is_empty() {
            return Err(format!("{exe} n'est pas lancé."));
        }
        let class = HSTRING::from("Windows.Media.Internal.AudioPolicyConfig");
        let raw = unsafe {
            match RoGetActivationFactory::<IAudioPolicyConfigFactory>(&class) {
                Ok(f) => { let p = f.as_raw(); std::mem::forget(f); p }
                Err(_) => {
                    let f = RoGetActivationFactory::<IAudioPolicyConfigFactoryDownlevel>(&class).map_err(|e| format!("Fonction indisponible sur cette version de Windows : {e}"))?;
                    let p = f.as_raw();
                    std::mem::forget(f);
                    p
                }
            }
        };
        // Format attendu : \\?\SWD#MMDEVAPI#{id}#{e6327cad-dcec-4949-ae8a-991e976a79d2}
        let target = device_id.map(|id| HSTRING::from(format!("\\\\?\\SWD#MMDEVAPI#{id}#{{e6327cad-dcec-4949-ae8a-991e976a79d2}}"))).unwrap_or_default();
        // SetPersistedDefaultAudioEndpoint : 26e méthode de la table (6 de IInspectable + 19 avant elle).
        type SetPersisted = unsafe extern "system" fn(*mut core::ffi::c_void, u32, i32, i32, *mut core::ffi::c_void) -> windows::core::HRESULT;
        let result = unsafe {
            let vtbl = *(raw as *const *const usize);
            let f: SetPersisted = std::mem::transmute(*vtbl.add(25));
            let h: *mut core::ffi::c_void = std::mem::transmute_copy(&target);
            let mut err = None;
            for pid in &pids {
                for role in [0i32, 1i32] {
                    // 0 = eRender ; rôles 0 (console) et 1 (multimédia).
                    let hr = f(raw, *pid, 0, role, h);
                    if hr.is_err() {
                        err = Some(hr);
                    }
                }
            }
            // Libère la fabrique (Release = 3e méthode).
            let release: unsafe extern "system" fn(*mut core::ffi::c_void) -> u32 = std::mem::transmute(*vtbl.add(2));
            release(raw);
            err
        };
        match result {
            Some(hr) => Err(format!("Windows a refusé le changement de sortie ({hr:?}).")),
            None => Ok(pids.len()),
        }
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

    pub fn outputs() -> Result<Vec<super::Output>, String> {
        let default = pactl(&["get-default-sink"]).map(|s| s.trim().to_string()).unwrap_or_default();
        let json = pactl(&["-f", "json", "list", "sinks"])?;
        let list: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
        Ok(list
            .as_array()
            .cloned()
            .unwrap_or_default()
            .iter()
            .filter_map(|s| {
                let id = s["name"].as_str()?.to_string();
                let name = s["description"].as_str().unwrap_or(&id).to_string();
                Some(super::Output { default: id == default, id, name })
            })
            .collect())
    }

    /// Envoie les flux d'une app vers une sortie (None = sortie par défaut).
    pub fn set_app_output(exe: &str, device_id: Option<&str>) -> Result<usize, String> {
        let key = exe.to_lowercase().trim_end_matches(".exe").to_string();
        let sink = match device_id {
            Some(d) => d.to_string(),
            None => pactl(&["get-default-sink"])?.trim().to_string(),
        };
        let mut n = 0;
        for (id, k, ..) in inputs()? {
            if k.trim_end_matches(".exe") == key {
                pactl(&["move-sink-input", &id.to_string(), &sink])?;
                n += 1;
            }
        }
        if n == 0 {
            return Err(format!("{exe} ne joue pas de son pour l'instant."));
        }
        Ok(n)
    }

    pub fn set_output(id: &str) -> Result<(), String> {
        pactl(&["set-default-sink", id])?;
        // Les sons déjà en cours passent aussi sur la nouvelle sortie.
        for (input, ..) in inputs().unwrap_or_default() {
            let _ = pactl(&["move-sink-input", &input.to_string(), id]);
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

    /// Sorties via l'outil « SwitchAudioSource » (brew install switchaudio-osx), s'il est installé.
    pub fn outputs() -> Result<Vec<super::Output>, String> {
        let list = Command::new("SwitchAudioSource").args(["-a", "-t", "output"]).output()
            .map_err(|_| "Installe SwitchAudioSource (brew install switchaudio-osx) pour changer de sortie.".to_string())?;
        let cur = Command::new("SwitchAudioSource").args(["-c", "-t", "output"]).output().map_err(|e| e.to_string())?;
        let cur = String::from_utf8_lossy(&cur.stdout).trim().to_string();
        Ok(String::from_utf8_lossy(&list.stdout)
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .map(|n| super::Output { default: n == cur, id: n.clone(), name: n })
            .collect())
    }

    pub fn set_app_output(_exe: &str, _device_id: Option<&str>) -> Result<usize, String> {
        Err("macOS ne permet pas de choisir la sortie d'une seule app.".into())
    }

    pub fn set_output(id: &str) -> Result<(), String> {
        Command::new("SwitchAudioSource").args(["-t", "output", "-s", id]).output().map(|_| ()).map_err(|e| e.to_string())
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

/// Les sorties audio (casque, enceintes…), avec celle utilisée par défaut.
#[tauri::command]
pub async fn audio_outputs() -> Result<Vec<Output>, String> {
    tauri::async_runtime::spawn_blocking(imp::outputs).await.map_err(|e| e.to_string())?
}

/// Choisit la sortie par défaut de l'ordinateur.
#[tauri::command]
pub async fn audio_set_output(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || imp::set_output(&id)).await.map_err(|e| e.to_string())?
}

/// Sortie audio d'une seule app (ex. Spotify dans le casque, le jeu dans
/// les enceintes). `device_id` vide = revenir à la sortie par défaut.
#[tauri::command]
pub async fn audio_set_app_output(process: String, device_id: Option<String>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || imp::set_app_output(&process, device_id.as_deref().filter(|d| !d.is_empty())))
        .await
        .map_err(|e| e.to_string())?
}

/// Pour les setups : règle le volume d'une app dès qu'elle fait du son
/// (on réessaie pendant `wait` secondes, le temps qu'elle démarre).
pub fn set_app_volume_waiting(key: &str, volume: f32, wait: u64) -> Result<(), String> {
    let key = key.to_lowercase();
    let key = if key.ends_with(".exe") || key == "master" || cfg!(not(windows)) { key } else { format!("{key}.exe") };
    let until = std::time::Instant::now() + std::time::Duration::from_secs(wait);
    loop {
        if key == "master" {
            return imp::set("master", Some(volume), None);
        }
        let found = imp::read().map(|m| m.apps.iter().any(|a| a.key == key)).unwrap_or(false);
        if found {
            return imp::set(&key, Some(volume), None);
        }
        if std::time::Instant::now() >= until {
            return Err(format!("{key} ne joue pas de son : volume non réglé."));
        }
        std::thread::sleep(std::time::Duration::from_millis(700));
    }
}

/// Pour les setups : choisit la sortie dont le nom contient `name` (« casque », « Realtek »…).
pub fn set_output_by_name(name: &str) -> Result<(), String> {
    let n = name.to_lowercase();
    let list = imp::outputs()?;
    let out = list
        .iter()
        .find(|o| o.name.to_lowercase() == n || o.id == name)
        .or_else(|| list.iter().find(|o| o.name.to_lowercase().contains(&n)))
        .ok_or_else(|| format!("Sortie audio « {name} » introuvable."))?;
    imp::set_output(&out.id)
}

/// `key` = « master » pour le volume général, sinon la clé d'une app.
#[tauri::command]
pub async fn audio_set(key: String, volume: Option<f32>, muted: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || imp::set(&key, volume, muted)).await.map_err(|e| e.to_string())?
}
