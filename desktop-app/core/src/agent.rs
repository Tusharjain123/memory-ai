//! Follows the backend's assignments for this computer: start scheduled
//! recordings, stop when asked (or when the meeting is long over), recover
//! recordings interrupted by a quit or crash, and deliver audio.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;

use crate::api::{Api, ApiError, Assignment, Command, DeviceInfo};
use crate::capture::CaptureBackend;
use crate::recorder::{Recorder, RecorderStats};
use crate::store::{LocalRecording, LocalState, Store};
use crate::upload::deliver;

/// Recordings keep going this long past the scheduled end before stopping themselves.
pub const OVERRUN_GRACE_SECS: i64 = 15 * 60;

#[derive(Debug, Clone, PartialEq)]
pub enum Action {
    Start {
        session_id: String,
        title: String,
    },
    Stop {
        session_id: String,
    },
    /// Finalise a recording the app was writing when it quit, then deliver it.
    Recover {
        session_id: String,
    },
    Deliver {
        session_id: String,
    },
    /// Nothing on this computer can satisfy the assignment.
    ReportLost {
        session_id: String,
        attempt: u32,
    },
}

/// What the agent is recording right now, if anything.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActiveRef {
    pub session_id: String,
    pub attempt: u32,
}

fn parse_secs(iso: &str) -> Option<i64> {
    // RFC 3339 "YYYY-MM-DDTHH:MM:SS(.fff)Z" from the backend; enough for scheduling.
    let date = iso.get(0..10)?;
    let time = iso.get(11..19)?;
    let mut ymd = date.split('-').map(str::parse::<i64>);
    let (y, m, d) = (ymd.next()?.ok()?, ymd.next()?.ok()?, ymd.next()?.ok()?);
    let mut hms = time.split(':').map(str::parse::<i64>);
    let (hh, mm, ss) = (hms.next()?.ok()?, hms.next()?.ok()?, hms.next()?.ok()?);
    // Days from civil (Howard Hinnant).
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(days * 86_400 + hh * 3_600 + mm * 60 + ss)
}

/// Pure decision step; `now` is Unix seconds.
pub fn plan(
    assignments: &[Assignment],
    active: Option<&ActiveRef>,
    local: &HashMap<String, LocalRecording>,
    now: i64,
) -> Vec<Action> {
    let mut actions = Vec::new();
    let mut will_record = active.is_some();
    let mut ordered: Vec<&Assignment> = assignments.iter().collect();
    ordered.sort_by(|a, b| {
        a.session
            .capture
            .dispatch_at
            .cmp(&b.session.capture.dispatch_at)
    });

    for assignment in ordered {
        let session = &assignment.session;
        let attempt = session.capture.attempt;
        let is_active = active.is_some_and(|a| a.session_id == session.id);
        let mine = local
            .get(&session.id)
            .filter(|recording| recording.attempt == attempt);
        let overrun = session
            .end_at
            .as_deref()
            .and_then(parse_secs)
            .is_some_and(|end| now > end + OVERRUN_GRACE_SECS);

        match (assignment.command, is_active) {
            (Command::StartAt, _) => {
                let due = parse_secs(&session.capture.dispatch_at).is_some_and(|at| at <= now);
                if due && !will_record && !overrun {
                    will_record = true;
                    actions.push(Action::Start {
                        session_id: session.id.clone(),
                        title: session.title.clone(),
                    });
                }
            }
            (Command::Record, true) => {
                if overrun {
                    actions.push(Action::Stop {
                        session_id: session.id.clone(),
                    });
                }
            }
            (Command::Stop, true) => actions.push(Action::Stop {
                session_id: session.id.clone(),
            }),
            // The backend thinks this computer is recording, but it isn't (quit, crash, reboot).
            (Command::Record | Command::Stop, false) => match mine.map(|r| r.state) {
                Some(LocalState::Recording) => actions.push(Action::Recover {
                    session_id: session.id.clone(),
                }),
                Some(LocalState::Finished) => actions.push(Action::Deliver {
                    session_id: session.id.clone(),
                }),
                Some(_) => {}
                None => actions.push(Action::ReportLost {
                    session_id: session.id.clone(),
                    attempt,
                }),
            },
            // Re-upload after a processing retry, or a finished file awaiting delivery.
            (Command::Upload, _) => {
                if mine.is_some_and(|r| {
                    matches!(r.state, LocalState::Finished | LocalState::Delivered)
                }) {
                    actions.push(Action::Deliver {
                        session_id: session.id.clone(),
                    });
                }
            }
        }
    }
    actions
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStatus {
    pub signed_in: bool,
    pub online: bool,
    pub recording: Option<RecordingStatus>,
    pub last_error: Option<String>,
    pub pending_uploads: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStatus {
    pub session_id: String,
    pub title: String,
    pub duration_ms: u64,
    pub microphone_level: f32,
    pub meeting_level: f32,
    pub dropped_chunks: u64,
    /// Capture is on hold; nothing is being written until resumed.
    pub paused: bool,
}

struct Active {
    reference: ActiveRef,
    title: String,
    recorder: Recorder,
}

pub struct Agent<A: Api> {
    api: Arc<A>,
    capture: Arc<dyn CaptureBackend>,
    store: Arc<Store>,
    device_id: String,
    device_name: String,
    app_version: Option<String>,
    active: Mutex<Option<Active>>,
    status: Arc<Mutex<AgentStatus>>,
    /// Serialises ticks and UI actions so two passes never act on the same plan.
    work: tokio::sync::Mutex<()>,
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

impl<A: Api + 'static> Agent<A> {
    pub fn new(
        api: Arc<A>,
        capture: Arc<dyn CaptureBackend>,
        store: Arc<Store>,
        device_id: String,
        device_name: String,
        app_version: Option<String>,
    ) -> Self {
        Self {
            api,
            capture,
            store,
            device_id,
            device_name,
            app_version,
            active: Mutex::new(None),
            status: Arc::new(Mutex::new(AgentStatus::default())),
            work: tokio::sync::Mutex::new(()),
        }
    }

    pub fn status(&self) -> AgentStatus {
        let mut status = self.status.lock().expect("status").clone();
        if let Some(active) = self.active.lock().expect("active").as_ref() {
            let RecorderStats {
                duration_ms,
                levels,
                dropped_chunks,
                paused,
            } = active.recorder.stats();
            status.recording = Some(RecordingStatus {
                session_id: active.reference.session_id.clone(),
                title: active.title.clone(),
                duration_ms,
                microphone_level: levels.microphone_peak,
                meeting_level: levels.meeting_peak,
                dropped_chunks,
                paused,
            });
        }
        status
    }

    fn set_error(&self, error: Option<String>) {
        self.status.lock().expect("status").last_error = error;
    }

    /// One poll: heartbeat, fetch assignments, act. Returns how soon to poll again.
    pub async fn tick(&self) -> Duration {
        let _work = self.work.lock().await;
        let info = DeviceInfo {
            name: self.device_name.clone(),
            platform: self.capture.platform(),
            app_version: self.app_version.clone(),
            permissions: self.capture.permissions(),
        };
        let result = async {
            self.api.heartbeat(&self.device_id, &info).await?;
            self.api.assignments(&self.device_id).await
        }
        .await;
        let assignments = match result {
            Ok(assignments) => {
                let mut status = self.status.lock().expect("status");
                status.online = true;
                status.signed_in = true;
                assignments
            }
            Err(error) => {
                {
                    let mut status = self.status.lock().expect("status");
                    status.online = !matches!(error, ApiError::Network(_));
                    status.signed_in = !matches!(error, ApiError::Unauthorized);
                    status.last_error =
                        (!matches!(error, ApiError::Unauthorized)).then(|| error.to_string());
                }
                // Keep recording through outages; only delivery waits.
                self.check_active_health().await;
                return Duration::from_secs(10);
            }
        };

        self.check_active_health().await;
        let active_ref = self
            .active
            .lock()
            .expect("active")
            .as_ref()
            .map(|a| a.reference.clone());
        let local: HashMap<String, LocalRecording> = self
            .store
            .all()
            .into_iter()
            .map(|r| (r.session_id.clone(), r))
            .collect();
        let actions = plan(&assignments, active_ref.as_ref(), &local, now_secs());
        for action in actions {
            if let Err(error) = self.execute(action).await {
                self.set_error(Some(error));
            }
        }
        self.status.lock().expect("status").pending_uploads = self
            .store
            .all()
            .iter()
            .filter(|r| matches!(r.state, LocalState::Finished))
            .count();
        if self.active.lock().expect("active").is_some() {
            Duration::from_secs(5)
        } else {
            Duration::from_secs(15)
        }
    }

    async fn execute(&self, action: Action) -> Result<(), String> {
        match action {
            Action::Start { session_id, title } => self.start(&session_id, &title).await,
            Action::Stop { session_id } => {
                self.finish_active(&session_id)?;
                self.deliver(&session_id).await
            }
            Action::Recover { session_id } => {
                if let Some(mut recording) = self.store.load(&session_id) {
                    // The file is valid up to the last flushed frame; deliver what exists.
                    recording.state = LocalState::Finished;
                    recording.error =
                        Some("Recording was interrupted; delivering what was captured".into());
                    self.store.save(&recording).map_err(|e| e.to_string())?;
                }
                self.deliver(&session_id).await
            }
            Action::Deliver { session_id } => self.deliver(&session_id).await,
            Action::ReportLost {
                session_id,
                attempt,
            } => self
                .api
                .report(
                    &session_id,
                    &self.device_id,
                    attempt,
                    "failed",
                    Some("recording_lost"),
                )
                .await
                .map(|_| ())
                .or_else(ignore_stale),
        }
    }

    async fn start(&self, session_id: &str, title: &str) -> Result<(), String> {
        let claimed = match self.api.claim(session_id, &self.device_id).await {
            Ok(view) => view,
            Err(ApiError::Stale(_)) => return Ok(()), // someone else handled it
            Err(error) => return Err(error.to_string()),
        };
        let attempt = claimed.capture.attempt;
        self.store.prepare(session_id).map_err(|e| e.to_string())?;
        let audio = self.store.audio_path(session_id);
        let _ = std::fs::remove_file(&audio); // a previous attempt's file is superseded
        let capture = self.capture.clone();
        let started = tokio::task::spawn_blocking(move || Recorder::start(capture.as_ref(), audio))
            .await
            .map_err(|e| e.to_string())?;
        match started {
            Ok(recorder) => {
                self.store
                    .save(&LocalRecording {
                        session_id: session_id.into(),
                        attempt,
                        title: title.into(),
                        state: LocalState::Recording,
                        duration_ms: 0,
                        upload: None,
                        error: None,
                        updated_at: now_secs() as u64,
                    })
                    .map_err(|e| e.to_string())?;
                *self.active.lock().expect("active") = Some(Active {
                    reference: ActiveRef {
                        session_id: session_id.into(),
                        attempt,
                    },
                    title: title.into(),
                    recorder,
                });
                self.set_error(None);
                self.api
                    .report(session_id, &self.device_id, attempt, "recording", None)
                    .await
                    .map(|_| ())
                    .or_else(ignore_stale)
            }
            Err(error) => {
                // Tell the backend honestly; the user can pick another method.
                let reason = error.to_string();
                let _ = self
                    .api
                    .report(
                        session_id,
                        &self.device_id,
                        attempt,
                        "failed",
                        Some(&reason),
                    )
                    .await;
                Err(reason)
            }
        }
    }

    /// Stops the live recorder for `session_id` (if it is the live one) and marks the file final.
    fn finish_active(&self, session_id: &str) -> Result<(), String> {
        let active = {
            let mut guard = self.active.lock().expect("active");
            if guard
                .as_ref()
                .is_some_and(|a| a.reference.session_id == session_id)
            {
                guard.take()
            } else {
                None
            }
        };
        let Some(active) = active else { return Ok(()) };
        let result = active.recorder.stop();
        let mut recording = self
            .store
            .load(session_id)
            .ok_or("recording manifest missing")?;
        recording.state = LocalState::Finished;
        match result {
            Ok(duration_ms) => recording.duration_ms = duration_ms,
            Err(error) => recording.error = Some(format!("Finishing the file failed: {error}")),
        }
        recording.updated_at = now_secs() as u64;
        self.store.save(&recording).map_err(|e| e.to_string())
    }

    /// A dead stream (device unplugged, permission revoked) ends the recording
    /// early; the captured part is kept and delivered rather than lost.
    async fn check_active_health(&self) {
        let failed = self
            .active
            .lock()
            .expect("active")
            .as_ref()
            .and_then(|active| {
                active
                    .recorder
                    .failure()
                    .map(|reason| (active.reference.session_id.clone(), reason))
            });
        if let Some((session_id, reason)) = failed {
            self.set_error(Some(format!("Recording stopped early: {reason}")));
            if self.finish_active(&session_id).is_ok() {
                let _ = self.deliver(&session_id).await;
            }
        }
    }

    async fn deliver(&self, session_id: &str) -> Result<(), String> {
        let Some(recording) = self.store.load(session_id) else {
            return Ok(());
        };
        if recording.state == LocalState::Recording || recording.state == LocalState::Abandoned {
            return Ok(());
        }
        match deliver(self.api.as_ref(), &self.store, &self.device_id, recording).await {
            Ok(_) => Ok(()),
            Err(crate::upload::UploadError::Api(ApiError::Stale(_))) => Ok(()),
            Err(error) => Err(format!("Upload will retry: {error}")),
        }
    }

    /// Pause or resume the live recording from this computer's UI. A paused
    /// recording still ends normally (Stop, or the meeting's scheduled end).
    /// Returns whether anything is recording.
    pub async fn set_paused(&self, paused: bool) -> bool {
        let _work = self.work.lock().await;
        match self.active.lock().expect("active").as_ref() {
            Some(active) => {
                active.recorder.set_paused(paused);
                true
            }
            None => false,
        }
    }

    /// Stop the live recording from this computer's UI.
    pub async fn stop_now(&self) -> Result<(), String> {
        let _work = self.work.lock().await;
        let session_id = self
            .active
            .lock()
            .expect("active")
            .as_ref()
            .map(|a| a.reference.session_id.clone());
        let Some(session_id) = session_id else {
            return Ok(());
        };
        self.finish_active(&session_id)?;
        self.deliver(&session_id).await
    }

    /// Runs until `shutdown` resolves; a live recording is finalised on the way out.
    pub async fn run(self: Arc<Self>, mut shutdown: tokio::sync::watch::Receiver<bool>) {
        let _ = self.store.prune(now_secs() as u64);
        loop {
            let wait = self.tick().await;
            tokio::select! {
                _ = tokio::time::sleep(wait) => {}
                _ = shutdown.changed() => break,
            }
        }
        self.shutdown();
    }

    /// Finalises a live recording so its audio survives quitting; it is
    /// delivered on the next launch.
    pub fn shutdown(&self) {
        let live = self
            .active
            .lock()
            .expect("active")
            .as_ref()
            .map(|a| a.reference.session_id.clone());
        if let Some(session_id) = live {
            let _ = self.finish_active(&session_id);
        }
    }
}

fn ignore_stale(error: ApiError) -> Result<(), String> {
    match error {
        ApiError::Stale(_) => Ok(()),
        other => Err(other.to_string()),
    }
}
