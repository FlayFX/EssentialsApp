//! Lecteur Spotify intégré : la musique est jouée par l'app elle-même, sans
//! l'app Spotify. Même moteur que Spotifast (github.com/crmne/spotifast,
//! licence MIT) : librespot ouvre une session Spotify, joue l'audio et fait
//! de ce PC un appareil Spotify Connect nommé « EssentialsApp » (visible et
//! pilotable depuis le téléphone). La lecture demande un compte Premium.
//!
//! Connexion : une seule fois, dans le navigateur (OAuth, autorisation
//! « streaming »). librespot garde ensuite un identifiant réutilisable dans
//! le dossier de l'app : plus besoin de se reconnecter.
//!
//! L'interface reçoit l'état complet (titre, pochette, position, volume…)
//! par l'événement `spotify-engine`, et envoie ses ordres par
//! `spotify_engine_cmd`. La navigation (playlists, recherche) passe par
//! l'API Web, côté interface.

use serde::Serialize;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter};

/// Ce que l'interface affiche.
#[derive(Clone, Default, Serialize)]
pub struct EngineState {
    /// Session ouverte et appareil visible dans Spotify Connect.
    pub connected: bool,
    pub connecting: bool,
    /// Un identifiant est enregistré (connexion automatique possible).
    pub saved_login: bool,
    pub username: String,
    pub device_name: String,
    pub device_id: String,
    /// Ce PC joue (et non un autre appareil Spotify).
    pub active: bool,
    pub playing: bool,
    pub track: Option<TrackInfo>,
    pub position_ms: u32,
    /// Moment (ms depuis 1970) où `position_ms` était vrai.
    pub position_at: u64,
    /// 0 à 100.
    pub volume: u8,
    pub shuffle: bool,
    /// « off », « context » ou « track ».
    pub repeat: String,
    pub error: String,
    /// Le moteur existe sur cette plateforme (Windows pour l'instant).
    pub supported: bool,
}

#[derive(Clone, Default, Serialize)]
pub struct TrackInfo {
    pub uri: String,
    pub name: String,
    pub artists: Vec<String>,
    pub album: String,
    pub cover: String,
    pub duration_ms: u32,
}

fn state() -> &'static Mutex<EngineState> {
    static S: OnceLock<Mutex<EngineState>> = OnceLock::new();
    S.get_or_init(|| {
        Mutex::new(EngineState {
            volume: 60,
            repeat: "off".into(),
            supported: cfg!(windows),
            device_name: device_name(),
            ..Default::default()
        })
    })
}

fn app_handle() -> &'static OnceLock<AppHandle> {
    static A: OnceLock<AppHandle> = OnceLock::new();
    &A
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Modifie l'état et prévient l'interface.
fn update(f: impl FnOnce(&mut EngineState)) {
    let snapshot = {
        let mut s = state().lock().unwrap_or_else(|e| e.into_inner());
        f(&mut s);
        s.clone()
    };
    if let Some(app) = app_handle().get() {
        let _ = app.emit("spotify-engine", snapshot);
    }
}

fn device_name() -> String {
    let host = std::env::var("COMPUTERNAME").unwrap_or_default();
    if host.is_empty() {
        "EssentialsApp".into()
    } else {
        format!("EssentialsApp ({host})")
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
fn cache_dir() -> Option<std::path::PathBuf> {
    dirs::data_dir().map(|d| d.join("EssentialsApp").join("spotify"))
}

#[cfg(windows)]
mod engine {
    use super::*;
    use librespot_connect::{ConnectConfig, LoadRequest, LoadRequestOptions, PlayingTrack, Spirc};
    use librespot_core::{
        authentication::Credentials,
        cache::Cache,
        config::{DeviceType, SessionConfig},
        session::Session,
    };
    use librespot_metadata::audio::UniqueFields;
    use librespot_playback::{
        audio_backend,
        config::{AudioFormat, Bitrate, PlayerConfig},
        mixer::{self, Mixer, MixerConfig},
        player::{Player, PlayerEvent},
    };
    use std::sync::Arc;

    pub struct Engine {
        pub spirc: Spirc,
        /// Gardé en vie avec la session (le volume logiciel en dépend).
        #[allow(dead_code)]
        pub mixer: Arc<dyn Mixer>,
        pub session: Session,
    }

    pub fn engine() -> &'static Mutex<Option<Engine>> {
        static E: OnceLock<Mutex<Option<Engine>>> = OnceLock::new();
        E.get_or_init(|| Mutex::new(None))
    }

    /// Identifiant Spotify de l'app de bureau officielle : celui avec lequel
    /// librespot (et Spotifast) ouvrent la session de lecture.
    const PLAYBACK_CLIENT_ID: &str = "65b708073fc0480ea92a077233ca87bd";
    const PLAYBACK_REDIRECT: &str = "http://127.0.0.1:8898/login";

    fn open_cache() -> Result<Cache, String> {
        let dir = cache_dir().ok_or("Dossier de l'app introuvable")?;
        let audio = dir.join("audio");
        Cache::new(Some(&dir), Some(&dir), Some(&audio), Some(1_000_000_000)).map_err(|e| e.to_string())
    }

    pub fn has_saved_login() -> bool {
        open_cache().ok().and_then(|c| c.credentials()).is_some()
    }

    /// Connexion dans le navigateur (une seule fois).
    pub async fn browser_login() -> Result<Credentials, String> {
        let client = librespot_oauth::OAuthClientBuilder::new(PLAYBACK_CLIENT_ID, PLAYBACK_REDIRECT, vec!["streaming"])
            .open_in_browser()
            .with_custom_message("<html><body style=\"font-family:sans-serif;text-align:center;padding:60px\"><h2>Spotify est connecté à EssentialsApp</h2><p>Tu peux fermer cette page et revenir dans l'app.</p></body></html>")
            .build()
            .map_err(|e| e.to_string())?;
        let token = client.get_access_token_async().await.map_err(|e| format!("Connexion à Spotify impossible : {e}"))?;
        Ok(Credentials::with_access_token(token.access_token))
    }

    pub async fn start(credentials: Credentials) -> Result<(), String> {
        if engine().lock().map(|e| e.is_some()).unwrap_or(false) {
            return Ok(());
        }
        update(|s| {
            s.connecting = true;
            s.error.clear();
        });
        let result = start_inner(credentials).await;
        if let Err(e) = &result {
            let msg = e.clone();
            update(|s| {
                s.connecting = false;
                s.connected = false;
                s.error = msg;
            });
        }
        result
    }

    async fn start_inner(credentials: Credentials) -> Result<(), String> {
        let cache = open_cache()?;
        let name = device_name();
        let device_id = {
            // Identifiant stable : Spotify reconnaît ce PC d'un démarrage à l'autre.
            use std::hash::{Hash, Hasher};
            let mut h = std::collections::hash_map::DefaultHasher::new();
            name.hash(&mut h);
            format!("{:016x}{:016x}", h.finish(), h.finish().rotate_left(17))
        };
        let session_config = SessionConfig { device_id: device_id.clone(), autoplay: Some(true), ..SessionConfig::default() };
        let session = Session::new(session_config, Some(cache));

        let mixer = mixer::find(Some("softvol")).ok_or("Mixeur audio introuvable")?(MixerConfig::default())
            .map_err(|e| e.to_string())?;
        let initial = state().lock().map(|s| s.volume).unwrap_or(60);
        let volume_u16 = (initial as u32 * u16::MAX as u32 / 100) as u16;
        mixer.set_volume(volume_u16);

        let backend = audio_backend::find(None).ok_or("Sortie audio introuvable")?;
        let player_config = PlayerConfig {
            bitrate: Bitrate::Bitrate320,
            gapless: true,
            normalisation: true,
            position_update_interval: Some(std::time::Duration::from_secs(1)),
            ..PlayerConfig::default()
        };
        let player = Player::new(player_config, session.clone(), mixer.get_soft_volume(), move || backend(None, AudioFormat::default()));
        let events = player.get_player_event_channel();

        let connect_config = ConnectConfig {
            name: name.clone(),
            device_type: DeviceType::Computer,
            initial_volume: volume_u16,
            ..ConnectConfig::default()
        };
        let (spirc, task) = Spirc::new(connect_config, session.clone(), credentials, Arc::clone(&player), Arc::clone(&mixer))
            .await
            .map_err(|e| {
                let m = e.to_string();
                if m.to_lowercase().contains("premium") {
                    "La lecture dans l'app demande un compte Spotify Premium.".to_string()
                } else {
                    format!("Connexion à Spotify impossible : {m}")
                }
            })?;
        tauri::async_runtime::spawn(async move {
            task.await;
            if let Ok(mut e) = engine().lock() {
                *e = None;
            }
            update(|s| {
                s.connected = false;
                s.active = false;
                s.playing = false;
            });
        });
        tauri::async_runtime::spawn(run_events(events));

        let username = session.username();
        if let Ok(mut e) = engine().lock() {
            *e = Some(Engine { spirc, mixer, session });
        }
        update(|s| {
            s.connecting = false;
            s.connected = true;
            s.saved_login = true;
            s.username = username;
            s.device_name = name;
            s.device_id = device_id;
        });
        Ok(())
    }

    async fn run_events(mut events: librespot_playback::player::PlayerEventChannel) {
        while let Some(ev) = events.recv().await {
            match ev {
                PlayerEvent::TrackChanged { audio_item } => {
                    let (artists, album) = match &audio_item.unique_fields {
                        UniqueFields::Track { artists, album, .. } => (artists.iter().map(|a| a.name.clone()).collect(), album.clone()),
                        UniqueFields::Episode { show_name, .. } => (vec![show_name.clone()], String::new()),
                        UniqueFields::Local { artists, album, .. } => (artists.clone().into_iter().collect(), album.clone().unwrap_or_default()),
                    };
                    let cover = audio_item
                        .covers
                        .iter()
                        .max_by_key(|c| c.width)
                        .map(|c| c.url.clone())
                        .unwrap_or_default();
                    let track = TrackInfo {
                        uri: audio_item.uri.clone(),
                        name: audio_item.name.clone(),
                        artists,
                        album,
                        cover,
                        duration_ms: audio_item.duration_ms,
                    };
                    update(|s| s.track = Some(track));
                }
                PlayerEvent::Playing { position_ms, .. } => update(|s| {
                    s.playing = true;
                    s.active = true;
                    s.position_ms = position_ms;
                    s.position_at = now_ms();
                }),
                PlayerEvent::Paused { position_ms, .. } => update(|s| {
                    s.playing = false;
                    s.active = true;
                    s.position_ms = position_ms;
                    s.position_at = now_ms();
                }),
                PlayerEvent::Stopped { .. } => update(|s| {
                    s.playing = false;
                }),
                PlayerEvent::PositionCorrection { position_ms, .. }
                | PlayerEvent::PositionChanged { position_ms, .. }
                | PlayerEvent::Seeked { position_ms, .. } => update(|s| {
                    s.position_ms = position_ms;
                    s.position_at = now_ms();
                }),
                PlayerEvent::VolumeChanged { volume } => update(|s| s.volume = ((volume as u32 * 100 + 32767) / 65535) as u8),
                PlayerEvent::ShuffleChanged { shuffle } => update(|s| s.shuffle = shuffle),
                PlayerEvent::RepeatChanged { context, track } => update(|s| {
                    s.repeat = if track { "track" } else if context { "context" } else { "off" }.into();
                }),
                PlayerEvent::SessionDisconnected { .. } => update(|s| s.active = false),
                PlayerEvent::Unavailable { .. } => update(|s| s.error = "Ce titre n'est pas disponible.".into()),
                _ => {}
            }
        }
    }

    /// Ordres de l'interface.
    pub fn command(cmd: &str, value: &serde_json::Value) -> Result<(), String> {
        let guard = engine().lock().map_err(|_| "Moteur occupé".to_string())?;
        let e = guard.as_ref().ok_or("Spotify n'est pas connecté dans l'app.")?;
        let r = |res: Result<(), librespot_core::Error>| res.map_err(|x| x.to_string());
        match cmd {
            "toggle" => r(e.spirc.play_pause()),
            "play" => r(e.spirc.play()),
            "pause" => r(e.spirc.pause()),
            "next" => r(e.spirc.next()),
            "prev" => r(e.spirc.prev()),
            "seek" => r(e.spirc.set_position_ms(value.as_u64().unwrap_or(0) as u32)),
            "volume" => {
                let v = value.as_u64().unwrap_or(50).min(100) as u32;
                let raw = (v * u16::MAX as u32 / 100) as u16;
                update(|s| s.volume = v as u8);
                r(e.spirc.set_volume(raw))
            }
            "shuffle" => r(e.spirc.shuffle(value.as_bool().unwrap_or(false))),
            "repeat" => {
                let mode = value.as_str().unwrap_or("off");
                r(e.spirc.repeat(mode == "context")).and_then(|_| r(e.spirc.repeat_track(mode == "track")))
            }
            // Joue ce PC (transfert depuis le téléphone ou un autre appareil).
            "here" => r(e.spirc.activate()).or_else(|_| r(e.spirc.transfer(None))),
            "load" => {
                // { context: "spotify:playlist:…", track?: "spotify:track:…", index?: n, uris?: [...] }
                let opts = |track: Option<PlayingTrack>| LoadRequestOptions {
                    start_playing: true,
                    seek_to: 0,
                    context_options: None,
                    playing_track: track,
                };
                let track = value
                    .get("track")
                    .and_then(|t| t.as_str())
                    .map(|t| PlayingTrack::Uri(t.to_string()))
                    .or_else(|| value.get("index").and_then(|i| i.as_u64()).map(|i| PlayingTrack::Index(i as u32)));
                let req = if let Some(ctx) = value.get("context").and_then(|c| c.as_str()) {
                    LoadRequest::from_context_uri(ctx.to_string(), opts(track))
                } else {
                    let uris: Vec<String> = value
                        .get("uris")
                        .and_then(|u| u.as_array())
                        .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                        .unwrap_or_default();
                    if uris.is_empty() {
                        return Err("Rien à jouer".into());
                    }
                    LoadRequest::from_tracks(uris, opts(track))
                };
                r(e.spirc.load(req))
            }
            _ => Err("Commande inconnue".into()),
        }
    }

    pub fn stop(forget: bool) {
        if let Ok(mut e) = engine().lock() {
            if let Some(en) = e.take() {
                let _ = en.spirc.shutdown();
                en.session.shutdown();
            }
        }
        if forget {
            if let Some(dir) = cache_dir() {
                let _ = std::fs::remove_file(dir.join("credentials.json"));
            }
        }
        update(|s| {
            s.connected = false;
            s.active = false;
            s.playing = false;
            if forget {
                s.saved_login = false;
                s.username.clear();
            }
        });
    }
}

/// État actuel du lecteur intégré.
#[tauri::command]
pub async fn spotify_engine_state(app: AppHandle) -> EngineState {
    let _ = app_handle().set(app);
    #[cfg(windows)]
    {
        let saved = tauri::async_runtime::spawn_blocking(engine::has_saved_login).await.unwrap_or(false);
        if let Ok(mut s) = state().lock() {
            s.saved_login = saved || s.connected;
        }
    }
    state().lock().map(|s| s.clone()).unwrap_or_default()
}

/// Ouvre la session : avec l'identifiant enregistré, sinon dans le navigateur.
#[tauri::command]
pub async fn spotify_engine_connect(app: AppHandle, fresh: Option<bool>) -> Result<EngineState, String> {
    let _ = app_handle().set(app);
    #[cfg(windows)]
    {
        use librespot_core::cache::Cache;
        let saved = if fresh.unwrap_or(false) {
            None
        } else {
            cache_dir()
                .and_then(|d| Cache::new(Some(d), None, None, None).ok())
                .and_then(|c| c.credentials())
        };
        let creds = match saved {
            Some(c) => c,
            None => engine::browser_login().await?,
        };
        engine::start(creds).await?;
        Ok(state().lock().map(|s| s.clone()).unwrap_or_default())
    }
    #[cfg(not(windows))]
    {
        let _ = fresh;
        Err("Le lecteur intégré est disponible sur Windows.".into())
    }
}

/// Lecture, pause, titre suivant, volume, lancer une playlist…
#[tauri::command]
pub async fn spotify_engine_cmd(cmd: String, value: Option<serde_json::Value>) -> Result<(), String> {
    #[cfg(windows)]
    {
        let v = value.unwrap_or(serde_json::Value::Null);
        tauri::async_runtime::spawn_blocking(move || engine::command(&cmd, &v))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (cmd, value);
        Err("Le lecteur intégré est disponible sur Windows.".into())
    }
}

/// Ferme la session (et oublie la connexion si `forget`).
#[tauri::command]
pub async fn spotify_engine_stop(forget: Option<bool>) -> Result<(), String> {
    #[cfg(windows)]
    {
        let f = forget.unwrap_or(false);
        tauri::async_runtime::spawn_blocking(move || engine::stop(f)).await.map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = forget;
        Ok(())
    }
}
