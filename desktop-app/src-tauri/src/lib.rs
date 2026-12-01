//! Tauri shell: wires the recorder core to a small control window. Closing the
//! window keeps the recorder running (scheduled recordings still start);
//! quitting finalises any live recording so it is delivered on next launch.

mod db;
mod tokens;

use std::path::PathBuf;
use std::sync::Arc;

use recorder_core::agent::{Agent, AgentStatus};
use recorder_core::api::{ApiError, HttpApi, Meeting, Permissions, TokenSource};
use recorder_core::capture::{platform_backend, CaptureBackend};
use recorder_core::config::AppConfig;
use recorder_core::store::Store;
use serde::Serialize;
use db::{Databases, RunResult};
use serde_json::Value as Json;
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tokens::{SharedTokens, Tokens};

type Client = HttpApi<SharedTokens>;

struct Ready {
    tokens: Arc<Tokens>,
    api: Arc<Client>,
    agent: Arc<Agent<Client>>,
    device_id: String,
}

struct AppState {
    ready: Result<Ready, String>,
    db: Result<Databases, String>,
    capture: Arc<dyn CaptureBackend>,
    shutdown: tokio::sync::watch::Sender<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    setup_error: Option<String>,
    signed_in: bool,
    email: Option<String>,
    platform: &'static str,
    capture_supported: bool,
    permissions: Permissions,
    device_id: Option<String>,
    agent: Option<AgentStatus>,
}

fn ready(state: &AppState) -> Result<&Ready, String> {
    state.ready.as_ref().map_err(Clone::clone)
}

#[tauri::command]
async fn get_status(state: tauri::State<'_, AppState>) -> Result<Status, String> {
    // Linux records through PulseAudio/PipeWire (recorder_core::capture::linux).
    let capture_supported = matches!(state.capture.platform(), "macos" | "linux");
    let mut status = Status {
        setup_error: None,
        signed_in: false,
        email: None,
        platform: state.capture.platform(),
        capture_supported,
        permissions: state.capture.permissions(),
        device_id: None,
        agent: None,
    };
    match &state.ready {
        Err(error) => status.setup_error = Some(error.clone()),
        Ok(ready) => {
            let agent = ready.agent.status();
            status.signed_in = ready.tokens.has_saved_sign_in() && agent.signed_in
                || ready.tokens.email().await.is_some();
            status.email = ready.tokens.email().await;
            status.device_id = Some(ready.device_id.clone());
            status.agent = Some(agent);
        }
    }
    Ok(status)
}

#[tauri::command]
async fn sign_in(state: tauri::State<'_, AppState>) -> Result<(), String> {
    let ready = ready(&state)?;
    let config = AppConfig::from_env().map_err(|e| e.to_string())?;
    let session = recorder_core::auth::sign_in(&config, open_url)
        .await
        .map_err(|e| e.to_string())?;
    ready
        .tokens
        .store(session)
        .await
        .map_err(|e| e.to_string())?;
    ready.agent.tick().await;
    Ok(())
}

#[tauri::command]
async fn sign_out(state: tauri::State<'_, AppState>) -> Result<(), String> {
    ready(&state)?.tokens.sign_out().await;
    Ok(())
}

#[tauri::command]
async fn request_permissions(state: tauri::State<'_, AppState>) -> Result<Permissions, String> {
    let capture = state.capture.clone();
    tauri::async_runtime::spawn_blocking(move || {
        capture.request_permissions();
        capture.permissions()
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_privacy_settings(kind: String) -> Result<(), String> {
    let anchor = match kind.as_str() {
        "microphone" => "Privacy_Microphone",
        _ => "Privacy_ScreenCapture",
    };
    open_url(&format!(
        "x-apple.systempreferences:com.apple.preference.security?{anchor}"
    ))
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn upcoming_meetings(state: tauri::State<'_, AppState>) -> Result<Vec<Meeting>, String> {
    let ready = ready(&state)?;
    let now = std::time::SystemTime::now();
    let from = iso(now - std::time::Duration::from_secs(2 * 3600));
    let to = iso(now + std::time::Duration::from_secs(24 * 3600));
    ready
        .api
        .meetings(&from, &to)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn record_meeting(state: tauri::State<'_, AppState>, event_id: String) -> Result<(), String> {
    let ready = ready(&state)?;
    let key = uuid::Uuid::new_v4().to_string();
    ready
        .api
        .start_desktop(&event_id, &ready.device_id, &key)
        .await
        .map_err(|e| e.to_string())?;
    ready.agent.tick().await; // start right away instead of at the next poll
    Ok(())
}

/// The most recent recording made on or for this computer (its own recordings and
/// bots it sent), so the window can show what happened after Stop.
#[tauri::command]
async fn last_recording(
    state: tauri::State<'_, AppState>,
) -> Result<Option<recorder_core::api::SessionView>, String> {
    let ready = ready(&state)?;
    let sessions = ready.api.sessions().await.map_err(|e| e.to_string())?;
    Ok(sessions
        .into_iter()
        .find(|s| {
            let mine = Some(ready.device_id.as_str());
            s.deliver_to_device_id.as_deref() == mine
                || (s.method == "desktop" && s.device_id.as_deref() == mine)
        }))
}

#[tauri::command]
async fn record_link(state: tauri::State<'_, AppState>, meeting_url: String) -> Result<(), String> {
    let ready = ready(&state)?;
    let key = uuid::Uuid::new_v4().to_string();
    ready
        .api
        .start_desktop_link(meeting_url.trim(), &ready.device_id, &key)
        .await
        .map_err(|e| e.to_string())?;
    ready.agent.tick().await;
    Ok(())
}

/// "Record now": this computer records with no meeting attached, until stopped.
#[tauri::command]
async fn record_now(state: tauri::State<'_, AppState>, title: Option<String>) -> Result<(), String> {
    let ready = ready(&state)?;
    let key = uuid::Uuid::new_v4().to_string();
    ready
        .api
        .start_desktop_now(title.as_deref(), &ready.device_id, &key)
        .await
        .map_err(|e| e.to_string())?;
    ready.agent.tick().await; // start right away instead of at the next poll
    Ok(())
}

#[tauri::command]
async fn send_bot(state: tauri::State<'_, AppState>, meeting_url: String) -> Result<(), String> {
    let ready = ready(&state)?;
    let key = uuid::Uuid::new_v4().to_string();
    ready
        .api
        .start_bot_link(meeting_url.trim(), &ready.device_id, &key)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Account {
    access_token: String,
    email: Option<String>,
}

/// The signed-in account for the app screens. The desktop shell owns the
/// session (one refresh-token owner); screens ask for a fresh access token.
#[tauri::command]
async fn account(state: tauri::State<'_, AppState>) -> Result<Option<Account>, String> {
    let ready = ready(&state)?;
    match SharedTokens(ready.tokens.clone()).access_token().await {
        Ok(access_token) => Ok(Some(Account {
            access_token,
            email: ready.tokens.email().await,
        })),
        Err(ApiError::Unauthorized) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

fn databases(state: &AppState) -> Result<Databases, String> {
    state.db.clone()
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn db_open(state: tauri::State<'_, AppState>, name: String) -> Result<(), String> {
    let db = databases(&state)?;
    blocking(move || db.open(&name)).await
}

#[tauri::command]
async fn db_exec(state: tauri::State<'_, AppState>, sql: String) -> Result<(), String> {
    let db = databases(&state)?;
    blocking(move || db.exec(&sql)).await
}

#[tauri::command]
async fn db_run(state: tauri::State<'_, AppState>, sql: String, params: Vec<Json>) -> Result<RunResult, String> {
    let db = databases(&state)?;
    blocking(move || db.run(&sql, &params)).await
}

#[tauri::command]
async fn db_all(
    state: tauri::State<'_, AppState>,
    sql: String,
    params: Vec<Json>,
    limit: Option<usize>,
) -> Result<Vec<Json>, String> {
    let db = databases(&state)?;
    blocking(move || db.all(&sql, &params, limit)).await
}

#[tauri::command]
async fn kv_get(state: tauri::State<'_, AppState>, key: String) -> Result<Option<String>, String> {
    let db = databases(&state)?;
    blocking(move || db.kv_get(&key)).await
}

#[tauri::command]
async fn kv_set(state: tauri::State<'_, AppState>, key: String, value: String) -> Result<(), String> {
    let db = databases(&state)?;
    blocking(move || db.kv_set(&key, &value)).await
}

#[tauri::command]
async fn kv_delete(state: tauri::State<'_, AppState>, key: String) -> Result<(), String> {
    let db = databases(&state)?;
    blocking(move || db.kv_delete(&key)).await
}

const STRIP_WIDTH: f64 = 360.0;
const STRIP_HEIGHT: f64 = 124.0;

/// The floating recording strip: small, always on top, on every Space.
fn show_strip(app: &tauri::AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("recorder") {
        return window.show();
    }
    let strip = WebviewWindowBuilder::new(app, "recorder", WebviewUrl::App("recorder/index.html".into()))
        .title("Reweave Recorder")
        .inner_size(STRIP_WIDTH, STRIP_HEIGHT)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .focused(false)
        .build()?;
    // Top-right corner of the screen it opens on, clear of the menu bar.
    if let Ok(Some(monitor)) = strip.current_monitor() {
        let scale = monitor.scale_factor();
        let size = monitor.size().to_logical::<f64>(scale);
        let origin = monitor.position().to_logical::<f64>(scale);
        let _ = strip.set_position(tauri::LogicalPosition::new(origin.x + size.width - STRIP_WIDTH - 16.0, origin.y + 40.0));
    }
    Ok(())
}

fn hide_strip(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("recorder") {
        let _ = window.close();
    }
}

/// Shows the strip while recording (kept for the app's "show recorder" action).
#[tauri::command]
fn open_recorder(app: tauri::AppHandle, state: tauri::State<'_, AppState>) -> Result<(), String> {
    let recording = ready(&state)?.agent.status().recording.is_some();
    if recording {
        show_strip(&app).map_err(|e| e.to_string())
    } else {
        show_main(&app, Some("/record"));
        Ok(())
    }
}

/// Brings the main window forward, optionally on a route of the app.
fn show_main(app: &tauri::AppHandle, route: Option<&str>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        if let Some(route) = route {
            let route = serde_json::to_string(route).unwrap_or_else(|_| "\"/\"".into());
            let _ = window.eval(format!("window.__memoryNavigate && window.__memoryNavigate({route})"));
        }
    }
}

#[tauri::command]
fn show_main_window(app: tauri::AppHandle, route: Option<String>) {
    show_main(&app, route.as_deref());
}

struct TrayParts {
    tray: tauri::tray::TrayIcon,
    stop: tauri::menu::MenuItem<tauri::Wry>,
    pause: tauri::menu::MenuItem<tauri::Wry>,
    record: tauri::menu::MenuItem<tauri::Wry>,
}

const TRAY_IDLE: &[u8] = include_bytes!("../icons/tray-template.png");
const TRAY_RECORDING: &[u8] = include_bytes!("../icons/tray-recording.png");

/// Menu-bar icon: the Reweave R; a red dot joins it while recording.
fn build_tray(app: &tauri::AppHandle) -> tauri::Result<TrayParts> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem};
    use tauri::tray::TrayIconBuilder;
    let open = MenuItemBuilder::with_id("open", "Open Reweave").build(app)?;
    let search = MenuItemBuilder::with_id("search", "Search…")
        .accelerator("CommandOrControl+Shift+Space")
        .build(app)?;
    let record = MenuItemBuilder::with_id("record", "Record…")
        .accelerator("CommandOrControl+Alt+R")
        .build(app)?;
    let pause = MenuItemBuilder::with_id("pause", "Pause recording").enabled(false).build(app)?;
    let stop = MenuItemBuilder::with_id("stop", "Stop recording").enabled(false).build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "Quit Reweave").build(app)?;
    let menu = MenuBuilder::new(app)
        .items(&[&open, &search, &record, &pause, &stop])
        .item(&PredefinedMenuItem::separator(app)?)
        .item(&quit)
        .build()?;
    let tray = TrayIconBuilder::with_id("memory")
        .icon(tauri::image::Image::from_bytes(TRAY_IDLE)?)
        .icon_as_template(true)
        .tooltip("Reweave")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app, None),
            "search" => on_global_shortcut(app, "quickSearch"),
            "record" => show_main(app, Some("/record")),
            "pause" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(state) = app.try_state::<AppState>() {
                        if let Ok(ready) = &state.ready {
                            // The menu item toggles: pause when recording, resume when paused.
                            let paused = ready.agent.status().recording.is_some_and(|r| r.paused);
                            ready.agent.set_paused(!paused).await;
                        }
                    }
                });
            }
            "stop" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(state) = app.try_state::<AppState>() {
                        if let Ok(ready) = &state.ready {
                            let _ = ready.agent.stop_now().await;
                        }
                    }
                });
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(TrayParts { tray, stop, pause, record })
}

/// Keeps the menu-bar icon and the strip in step with the recorder.
fn watch_recording(app: tauri::AppHandle, agent: Arc<Agent<Client>>, tray: Option<TrayParts>) {
    tauri::async_runtime::spawn(async move {
        let mut was_recording = false;
        let mut was_paused = false;
        loop {
            let recording = agent.status().recording;
            let now = recording.is_some();
            let paused = recording.as_ref().is_some_and(|r| r.paused);
            // Menu-bar icon and menu follow recording and paused (paused looks idle: nothing is captured).
            if (now, paused) != (was_recording, was_paused) {
                if let Some(parts) = &tray {
                    let capturing = now && !paused;
                    let icon = if capturing { TRAY_RECORDING } else { TRAY_IDLE };
                    if let Ok(image) = tauri::image::Image::from_bytes(icon) {
                        let _ = parts.tray.set_icon(Some(image));
                        let _ = parts.tray.set_icon_as_template(!capturing);
                    }
                    let tooltip = if paused { "Reweave · Paused" } else if now { "Reweave · Recording" } else { "Reweave" };
                    let _ = parts.tray.set_tooltip(Some(tooltip));
                    let _ = parts.stop.set_enabled(now);
                    let _ = parts.pause.set_enabled(now);
                    let _ = parts.pause.set_text(if paused { "Resume recording" } else { "Pause recording" });
                    let _ = parts.record.set_enabled(!now);
                }
                was_paused = paused;
            }
            if now != was_recording {
                was_recording = now;
                let handle = app.clone();
                let _ = app.run_on_main_thread(move || {
                    if now {
                        let _ = show_strip(&handle);
                    } else {
                        hide_strip(&handle);
                    }
                });
            }
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        }
    });
}

/// Opens a top-up checkout page in the system browser (the desktop has no
/// in-app browser tab). Only https pages, so the web app can't launch anything else.
/// Saves an exported file (e.g. a conversation as Markdown) to ~/Downloads and
/// shows it in Finder; the desktop has no share sheet. The name is reduced to a
/// plain file name so the web app can't write anywhere else.
#[tauri::command]
fn save_export(name: String, contents: String) -> Result<String, String> {
    let file_name = std::path::Path::new(&name)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.starts_with('.') && !n.is_empty())
        .ok_or("Invalid file name")?
        .to_string();
    let home = std::env::var_os("HOME").ok_or("No home folder")?;
    let dir = PathBuf::from(home).join("Downloads");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let (stem, ext) = file_name.rsplit_once('.').unwrap_or((file_name.as_str(), ""));
    let mut path = dir.join(&file_name);
    let mut n = 2;
    while path.exists() {
        path = dir.join(if ext.is_empty() { format!("{stem} {n}") } else { format!("{stem} {n}.{ext}") });
        n += 1;
    }
    std::fs::write(&path, contents).map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg("-R").arg(&path).spawn();
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn open_checkout(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Checkout links must use https".into());
    }
    open_url(&url).map_err(|e| e.to_string())
}

#[tauri::command]
async fn stop_recording(state: tauri::State<'_, AppState>) -> Result<(), String> {
    ready(&state)?.agent.stop_now().await
}

/// Pause or resume the live recording (strip, Record screen, menu bar).
#[tauri::command]
async fn pause_recording(state: tauri::State<'_, AppState>) -> Result<(), String> {
    ready(&state)?.agent.set_paused(true).await;
    Ok(())
}

#[tauri::command]
async fn resume_recording(state: tauri::State<'_, AppState>) -> Result<(), String> {
    ready(&state)?.agent.set_paused(false).await;
    Ok(())
}

fn open_url(url: &str) -> anyhow::Result<()> {
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(not(target_os = "macos"))]
    let program = "xdg-open";
    std::process::Command::new(program).arg(url).spawn()?;
    Ok(())
}

/// RFC 3339 UTC timestamp without pulling in a date crate.
fn iso(time: std::time::SystemTime) -> String {
    let secs = time
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let (days, rem) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    // Civil from days (Howard Hinnant).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

fn device_name() -> String {
    #[cfg(target_os = "macos")]
    if let Ok(output) = std::process::Command::new("scutil")
        .args(["--get", "ComputerName"])
        .output()
    {
        let name = String::from_utf8_lossy(&output.stdout).trim().to_owned();
        if !name.is_empty() {
            return name.chars().take(100).collect();
        }
    }
    std::env::var("HOSTNAME").unwrap_or_else(|_| "This computer".into())
}

/// Stable per-install id the backend uses to address this computer.
fn device_id(dir: &std::path::Path) -> std::io::Result<String> {
    let path = dir.join("device-id");
    if let Ok(existing) = std::fs::read_to_string(&path) {
        let existing = existing.trim().to_owned();
        if existing.len() >= 8 {
            return Ok(existing);
        }
    }
    let id = format!("desktop-{}", uuid::Uuid::new_v4().simple());
    std::fs::write(&path, &id)?;
    Ok(id)
}

fn build_ready(data_dir: PathBuf) -> Result<Ready, String> {
    let config = AppConfig::from_env().map_err(|e| format!("Recorder isn't configured: {e}"))?;
    std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    let device_id = device_id(&data_dir).map_err(|e| e.to_string())?;
    let store = Arc::new(Store::new(data_dir.join("recordings")).map_err(|e| e.to_string())?);
    let tokens = Arc::new(Tokens::new(config.clone()));
    let api = Arc::new(HttpApi::new(
        config.api_base.clone(),
        SharedTokens(tokens.clone()),
    ));
    let agent = Arc::new(Agent::new(
        api.clone(),
        platform_backend(),
        store,
        device_id.clone(),
        device_name(),
        Some(env!("CARGO_PKG_VERSION").to_owned()),
    ));
    Ok(Ready {
        tokens,
        api,
        agent,
        device_id,
    })
}

/// System-wide shortcuts (work while Reweave is in the background). Ids match
/// the web app's shortcut list so the shortcuts sheet can show their status.
const GLOBAL_SHORTCUTS: [(&str, &str); 2] = [
    ("quickSearch", "CommandOrControl+Shift+Space"),
    ("recordToggle", "CommandOrControl+Alt+KeyR"),
];

/// Which system-wide shortcuts were registered (false = another app owns the keys).
#[derive(Default)]
struct GlobalShortcutState(std::sync::Mutex<Vec<GlobalShortcutStatus>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GlobalShortcutStatus {
    id: &'static str,
    registered: bool,
}

fn register_global_shortcuts(app: &tauri::AppHandle) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
    let mut statuses = Vec::new();
    for (id, accelerator) in GLOBAL_SHORTCUTS {
        let registered = match accelerator.parse::<Shortcut>() {
            Ok(shortcut) => app
                .global_shortcut()
                .on_shortcut(shortcut, move |app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        on_global_shortcut(app, id);
                    }
                })
                .map_err(|error| tracing::warn!("global shortcut {accelerator} unavailable: {error}"))
                .is_ok(),
            Err(error) => {
                tracing::warn!("global shortcut {accelerator} invalid: {error}");
                false
            }
        };
        statuses.push(GlobalShortcutStatus { id, registered });
    }
    if let Some(state) = app.try_state::<GlobalShortcutState>() {
        *state.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = statuses;
    }
}

fn on_global_shortcut(app: &tauri::AppHandle, id: &str) {
    match id {
        "quickSearch" => {
            show_main(app, None);
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.eval("window.__memoryOpenPalette && window.__memoryOpenPalette()");
            }
        }
        "recordToggle" => {
            let recording = app
                .try_state::<AppState>()
                .and_then(|state| state.ready.as_ref().ok().map(|ready| ready.agent.status().recording.is_some()))
                .unwrap_or(false);
            if recording {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(state) = app.try_state::<AppState>() {
                        if let Ok(ready) = &state.ready {
                            let _ = ready.agent.stop_now().await;
                        }
                    }
                });
            } else {
                show_main(app, Some("/record"));
            }
        }
        _ => {}
    }
}

#[tauri::command]
fn global_shortcuts(state: tauri::State<'_, GlobalShortcutState>) -> Vec<GlobalShortcutStatus> {
    state.0.lock().map(|list| list.clone()).unwrap_or_default()
}

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // System notifications for promise reminders and "memory ready" updates.
        .plugin(tauri_plugin_notification::init())
        .manage(GlobalShortcutState::default())
        .setup(|app| {
            register_global_shortcuts(app.handle());
            let data_dir = app.path().app_data_dir()?;
            let (shutdown, shutdown_rx) = tokio::sync::watch::channel(false);
            let db = std::fs::create_dir_all(&data_dir)
                .map_err(|e| e.to_string())
                .and_then(|_| Databases::new(&data_dir));
            let ready = build_ready(data_dir);
            if let Ok(ready) = &ready {
                tauri::async_runtime::spawn(ready.agent.clone().run(shutdown_rx));
                let tray = build_tray(app.handle())
                    .map_err(|error| tracing::warn!("menu-bar icon unavailable: {error}"))
                    .ok();
                watch_recording(app.handle().clone(), ready.agent.clone(), tray);
                // Debug builds only: MEMORY_START_ROUTE opens a screen at launch (for checks).
                #[cfg(debug_assertions)]
                if let Ok(route) = std::env::var("MEMORY_START_ROUTE") {
                    let handle = app.handle().clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(std::time::Duration::from_secs(8)).await;
                        let _ = handle.clone().run_on_main_thread(move || show_main(&handle, Some(&route)));
                    });
                }
            }
            // Debug builds only: MEMORY_DEVTOOLS=1 opens the web inspector for the app window.
            #[cfg(debug_assertions)]
            if std::env::var("MEMORY_DEVTOOLS").as_deref() == Ok("1") {
                if let Some(window) = app.get_webview_window("main") {
                    window.open_devtools();
                }
            }
            app.manage(AppState {
                ready,
                db,
                capture: platform_backend(),
                shutdown,
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window hides it; the recorder keeps running in the background.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                // Hiding a full-screen window on macOS leaves its Space behind as a
                // black screen. Leave full screen first, then hide once the exit
                // animation has finished.
                if window.is_fullscreen().unwrap_or(false) {
                    let _ = window.set_fullscreen(false);
                    let window = window.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_millis(900));
                        let _ = window.hide();
                    });
                } else {
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_status,
            sign_in,
            sign_out,
            request_permissions,
            open_privacy_settings,
            upcoming_meetings,
            record_meeting,
            record_link,
            record_now,
            last_recording,
            send_bot,
            stop_recording,
            pause_recording,
            resume_recording,
            open_checkout,
            save_export,
            global_shortcuts,
            account,
            db_open,
            db_exec,
            db_run,
            db_all,
            kv_get,
            kv_set,
            kv_delete,
            open_recorder,
            show_main_window
        ])
        .build(tauri::generate_context!())
        .expect("error while building the recorder app");

    app.run(|handle, event| match event {
        RunEvent::ExitRequested { .. } => {
            if let Some(state) = handle.try_state::<AppState>() {
                let _ = state.shutdown.send(true);
                if let Ok(ready) = &state.ready {
                    ready.agent.shutdown(); // finalise the file; it uploads on next launch
                }
            }
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            if let Some(window) = handle.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_iso_timestamps() {
        let at = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_794_391_200);
        assert_eq!(iso(at), "2026-11-11T10:00:00Z");
        assert_eq!(iso(std::time::UNIX_EPOCH), "1970-01-01T00:00:00Z");
    }

    #[test]
    fn keeps_a_stable_device_id() {
        let dir = std::env::temp_dir().join(format!("memory-device-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let first = device_id(&dir).unwrap();
        assert_eq!(device_id(&dir).unwrap(), first);
        assert!(first.len() >= 8 && first.len() <= 100);
        assert!(first.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
