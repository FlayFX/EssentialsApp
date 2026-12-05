//! Lecture en cours et commandes de lecture, sans compte ni clé : on passe par
//! les commandes média de Windows (celles des touches multimédia du clavier et
//! du panneau de volume). Spotify, YouTube dans un navigateur, Deezer… tout ce
//! qui s'y déclare est pilotable.
//!
//! Si Spotify n'est pas lancé, « lecture » le démarre puis reprend la musique
//! là où elle s'était arrêtée.

use serde::Serialize;

#[derive(Serialize, Clone, Default)]
pub struct NowPlaying {
    /// Application qui joue (« Spotify », « Chrome »…).
    app: String,
    title: String,
    artist: String,
    album: String,
    playing: bool,
    position_ms: u64,
    duration_ms: u64,
    /// Pochette en data URL (PNG / JPEG), vide si absente.
    cover: String,
    spotify: bool,
}

#[cfg(windows)]
mod imp {
    use super::NowPlaying;
    use base64::Engine;
    use std::sync::Mutex;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    use windows::Storage::Streams::DataReader;

    /// Dernière pochette lue (titre + artiste → image), pour ne pas la relire à chaque relevé.
    static COVER: Mutex<(String, String)> = Mutex::new((String::new(), String::new()));

    fn init() {
        unsafe {
            let _ = windows::Win32::System::WinRT::RoInitialize(windows::Win32::System::WinRT::RO_INIT_MULTITHREADED);
        }
    }

    fn manager() -> windows::core::Result<Manager> {
        Manager::RequestAsync()?.join()
    }

    /// Session Spotify en priorité, sinon celle que Windows considère comme active.
    fn session(spotify_only: bool) -> Option<Session> {
        let m = manager().ok()?;
        if let Ok(list) = m.GetSessions() {
            for i in 0..list.Size().unwrap_or(0) {
                if let Ok(s) = list.GetAt(i) {
                    let id = s.SourceAppUserModelId().map(|h| h.to_string()).unwrap_or_default();
                    if crate::tools::is_spotify_app(&id) {
                        return Some(s);
                    }
                }
            }
        }
        if spotify_only {
            None
        } else {
            m.GetCurrentSession().ok()
        }
    }

    fn app_name(id: &str) -> String {
        let l = id.to_lowercase();
        for (k, n) in [("spotifast", "Spotifast"), ("spotify", "Spotify"), ("chrome", "Chrome"), ("msedge", "Edge"), ("firefox", "Firefox"), ("opera", "Opera"), ("brave", "Brave"), ("deezer", "Deezer"), ("vlc", "VLC"), ("zune", "Lecteur multimédia"), ("music", "Musique")] {
            if l.contains(k) {
                return n.into();
            }
        }
        id.rsplit(['!', '\\']).next().unwrap_or(id).trim_end_matches(".exe").to_string()
    }

    fn cover_of(props: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties) -> Option<String> {
        let stream = props.Thumbnail().ok()?.OpenReadAsync().ok()?.join().ok()?;
        let size = stream.Size().ok()? as u32;
        if size == 0 || size > 8_000_000 {
            return None;
        }
        let reader = DataReader::CreateDataReader(&stream).ok()?;
        reader.LoadAsync(size).ok()?.join().ok()?;
        let mut buf = vec![0u8; size as usize];
        reader.ReadBytes(&mut buf).ok()?;
        let mime = if buf.starts_with(&[0x89, b'P', b'N', b'G']) { "image/png" } else { "image/jpeg" };
        Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&buf)))
    }

    pub fn now() -> Option<NowPlaying> {
        init();
        let s = session(false)?;
        let id = s.SourceAppUserModelId().map(|h| h.to_string()).unwrap_or_default();
        let props = s.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
        let title = props.Title().map(|h| h.to_string()).unwrap_or_default();
        let artist = props.Artist().map(|h| h.to_string()).unwrap_or_default();
        let key = format!("{title}\u{1}{artist}");
        let cover = {
            let cached = COVER.lock().ok().filter(|c| c.0 == key).map(|c| c.1.clone());
            match cached {
                Some(c) if !c.is_empty() => c,
                _ => {
                    let c = cover_of(&props).unwrap_or_default();
                    if let Ok(mut g) = COVER.lock() {
                        *g = (key, c.clone());
                    }
                    c
                }
            }
        };
        let playing = s.GetPlaybackInfo().and_then(|p| p.PlaybackStatus()).map(|st| st == Status::Playing).unwrap_or(false);
        let (pos, end) = s
            .GetTimelineProperties()
            .map(|t| (t.Position().map(|d| d.Duration).unwrap_or(0), t.EndTime().map(|d| d.Duration).unwrap_or(0)))
            .unwrap_or((0, 0));
        Some(NowPlaying {
            spotify: crate::tools::is_spotify_app(&id),
            app: app_name(&id),
            title,
            artist,
            album: props.AlbumTitle().map(|h| h.to_string()).unwrap_or_default(),
            playing,
            // Durées Windows en unités de 100 ns.
            position_ms: (pos.max(0) / 10_000) as u64,
            duration_ms: (end.max(0) / 10_000) as u64,
            cover,
        })
    }

    fn act(s: &Session, action: &str) -> bool {
        let op = match action {
            "play" => s.TryPlayAsync(),
            "pause" => s.TryPauseAsync(),
            "next" => s.TrySkipNextAsync(),
            "prev" => s.TrySkipPreviousAsync(),
            _ => s.TryTogglePlayPauseAsync(),
        };
        op.and_then(|o| o.join()).unwrap_or(false)
    }

    /// Touche multimédia « Lecture/Pause » (reprend la dernière musique de Spotify au démarrage).
    fn media_key() {
        use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYEVENTF_KEYUP, VK_MEDIA_PLAY_PAUSE};
        unsafe {
            keybd_event(VK_MEDIA_PLAY_PAUSE.0 as u8, 0, Default::default(), 0);
            keybd_event(VK_MEDIA_PLAY_PAUSE.0 as u8, 0, KEYEVENTF_KEYUP, 0);
        }
    }

    pub fn control(action: &str, spotify: bool) -> Result<(), String> {
        init();
        if let Some(s) = session(spotify) {
            return if act(&s, action) { Ok(()) } else { Err("Le lecteur n'a pas répondu.".into()) };
        }
        if !matches!(action, "play" | "toggle") {
            return Err("Rien ne joue pour le moment.".into());
        }
        // Spotify fermé : on le lance, puis on reprend la lecture dès qu'il est prêt.
        crate::tools::spotify_start()?;
        for i in 0..40 {
            std::thread::sleep(std::time::Duration::from_millis(400));
            if let Some(s) = session(true) {
                std::thread::sleep(std::time::Duration::from_millis(600));
                if act(&s, "play") {
                    return Ok(());
                }
            }
            // Spotify n'annonce sa session qu'une fois la lecture lancée : la touche média la déclenche.
            if i == 12 || i == 25 {
                media_key();
            }
        }
        Err("Spotify s'est ouvert mais n'a pas lancé la lecture : appuie sur lecture dans Spotify.".into())
    }
}

/// Ce qui joue en ce moment (Spotify en priorité), sans compte.
#[tauri::command]
pub async fn media_now() -> Option<NowPlaying> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(imp::now).await.ok().flatten()
    }
    #[cfg(not(windows))]
    None
}

/// Lecture / pause / suivant / précédent. `spotify` : viser Spotify (le lancer s'il est fermé).
#[tauri::command]
pub async fn media_control(action: String, spotify: Option<bool>) -> Result<(), String> {
    #[cfg(windows)]
    {
        let sp = spotify.unwrap_or(true);
        tauri::async_runtime::spawn_blocking(move || imp::control(&action, sp)).await.map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (action, spotify);
        Err("Disponible sur Windows.".into())
    }
}

/// Pour les setups : lance Spotify et reprend la musique en cours (sans choisir de playlist).
pub fn resume_spotify() -> Result<(), String> {
    #[cfg(windows)]
    {
        imp::control("play", true)
    }
    #[cfg(not(windows))]
    Err("Disponible sur Windows.".into())
}
