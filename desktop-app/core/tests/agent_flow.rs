use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use recorder_core::agent::{plan, Action, ActiveRef, Agent};
use recorder_core::api::*;
use recorder_core::capture::{AudioSink, CaptureBackend, CaptureError, CaptureHandle, Source};
use recorder_core::store::{LocalRecording, LocalState, Store};

const SESSION: &str = "11111111-1111-4111-8111-111111111111";
const DEVICE: &str = "macbook-0001";

fn view(state: &str, attempt: u32, dispatch_at: &str, end_at: &str) -> SessionView {
    SessionView {
        id: SESSION.into(),
        method: "desktop".into(),
        title: "Weekly sync".into(),
        start_at: dispatch_at.into(),
        end_at: Some(end_at.into()),
        video: false,
        device_id: Some(DEVICE.into()),
        capture: Capture {
            state: state.into(),
            error: None,
            attempt,
            dispatch_at: dispatch_at.into(),
        },
        processing: Processing {
            state: "not_started".into(),
            job_id: None,
            progress: None,
            error: None,
        },
        delivery: None,
        deliver_to_device_id: None,
    }
}

fn assignment(command: Command, attempt: u32) -> Assignment {
    Assignment {
        session: view(
            "scheduled",
            attempt,
            "2026-11-11T10:00:00.000Z",
            "2026-11-11T11:00:00.000Z",
        ),
        command,
    }
}

const NOW: i64 = 1_794_391_200; // 2026-11-11T10:00:00Z

fn local(state: LocalState, attempt: u32) -> HashMap<String, LocalRecording> {
    HashMap::from([(
        SESSION.to_owned(),
        LocalRecording {
            session_id: SESSION.into(),
            attempt,
            title: "Weekly sync".into(),
            state,
            duration_ms: 1_000,
            upload: None,
            error: None,
            updated_at: 0,
        },
    )])
}

#[test]
fn plans_from_assignments() {
    let active = ActiveRef {
        session_id: SESSION.into(),
        attempt: 1,
    };
    assert_eq!(
        plan(
            &[assignment(Command::StartAt, 0)],
            None,
            &HashMap::new(),
            NOW - 1
        ),
        vec![],
        "not due yet"
    );
    assert_eq!(
        plan(
            &[assignment(Command::StartAt, 0)],
            None,
            &HashMap::new(),
            NOW
        ),
        vec![Action::Start {
            session_id: SESSION.into(),
            title: "Weekly sync".into()
        }]
    );
    let other = ActiveRef {
        session_id: "x".into(),
        attempt: 1,
    };
    assert_eq!(
        plan(
            &[assignment(Command::StartAt, 0)],
            Some(&other),
            &HashMap::new(),
            NOW
        ),
        vec![],
        "one at a time"
    );
    assert_eq!(
        plan(
            &[assignment(Command::Record, 1)],
            Some(&active),
            &HashMap::new(),
            NOW
        ),
        vec![]
    );
    assert_eq!(
        plan(
            &[assignment(Command::Record, 1)],
            Some(&active),
            &HashMap::new(),
            NOW + 3_600 + 15 * 60 + 1
        ),
        vec![Action::Stop {
            session_id: SESSION.into()
        }],
        "stops itself once the meeting is long over"
    );
    assert_eq!(
        plan(
            &[assignment(Command::Stop, 1)],
            Some(&active),
            &HashMap::new(),
            NOW
        ),
        vec![Action::Stop {
            session_id: SESSION.into()
        }]
    );
    assert_eq!(
        plan(
            &[assignment(Command::Record, 1)],
            None,
            &local(LocalState::Recording, 1),
            NOW
        ),
        vec![Action::Recover {
            session_id: SESSION.into()
        }],
        "app restarted mid-recording"
    );
    assert_eq!(
        plan(
            &[assignment(Command::Record, 2)],
            None,
            &local(LocalState::Recording, 1),
            NOW
        ),
        vec![Action::ReportLost {
            session_id: SESSION.into(),
            attempt: 2
        }],
        "an old attempt's file is not this attempt's audio"
    );
    assert_eq!(
        plan(
            &[assignment(Command::Upload, 1)],
            None,
            &local(LocalState::Delivered, 1),
            NOW
        ),
        vec![Action::Deliver {
            session_id: SESSION.into()
        }],
        "re-upload after a processing retry"
    );
}

#[derive(Default)]
struct FakeApi {
    assignments: Mutex<Vec<Assignment>>,
    calls: Mutex<Vec<String>>,
    parts: Mutex<Vec<(u64, u64, usize)>>,
    fail_parts_after: Mutex<Option<u64>>,
    stale_complete: AtomicBool,
}

impl FakeApi {
    fn log(&self, call: impl Into<String>) {
        self.calls.lock().unwrap().push(call.into());
    }
    fn calls(&self) -> Vec<String> {
        self.calls.lock().unwrap().clone()
    }
}

impl Api for FakeApi {
    async fn heartbeat(&self, _device_id: &str, info: &DeviceInfo) -> Result<(), ApiError> {
        assert_eq!(info.platform, "fake");
        Ok(())
    }
    async fn assignments(&self, _device_id: &str) -> Result<Vec<Assignment>, ApiError> {
        Ok(self.assignments.lock().unwrap().clone())
    }
    async fn claim(&self, session_id: &str, _device_id: &str) -> Result<SessionView, ApiError> {
        self.log(format!("claim {session_id}"));
        let mut assignments = self.assignments.lock().unwrap();
        let entry = assignments
            .iter_mut()
            .find(|a| a.session.id == session_id)
            .unwrap();
        entry.session.capture.attempt += 1;
        entry.session.capture.state = "connecting".into();
        entry.command = Command::Record;
        Ok(entry.session.clone())
    }
    async fn report(
        &self,
        _s: &str,
        _d: &str,
        attempt: u32,
        state: &str,
        error: Option<&str>,
    ) -> Result<SessionView, ApiError> {
        self.log(format!(
            "report {state} attempt={attempt} error={}",
            error.unwrap_or("-")
        ));
        Ok(self.assignments.lock().unwrap()[0].session.clone())
    }
    async fn upload_init(
        &self,
        total_bytes: u64,
        duration_ms: u64,
    ) -> Result<UploadInit, ApiError> {
        self.log(format!(
            "init bytes>0={} duration>0={}",
            total_bytes > 0,
            duration_ms > 0
        ));
        Ok(UploadInit {
            upload_id: "22222222-2222-4222-8222-222222222222".into(),
            part_size_bytes: 1_000,
        })
    }
    async fn upload_part(
        &self,
        _u: &str,
        index: u64,
        offset: u64,
        bytes: Vec<u8>,
    ) -> Result<(), ApiError> {
        if self
            .fail_parts_after
            .lock()
            .unwrap()
            .is_some_and(|limit| index >= limit)
        {
            *self.fail_parts_after.lock().unwrap() = None;
            return Err(ApiError::Network("connection reset".into()));
        }
        self.parts
            .lock()
            .unwrap()
            .push((index, offset, bytes.len()));
        Ok(())
    }
    async fn complete(
        &self,
        session_id: &str,
        _d: &str,
        attempt: u32,
        _u: &str,
    ) -> Result<SessionView, ApiError> {
        self.log(format!("complete attempt={attempt}"));
        if self.stale_complete.load(Ordering::Relaxed) {
            return Err(ApiError::Stale("replaced".into()));
        }
        let mut assignments = self.assignments.lock().unwrap();
        assignments.retain(|a| a.session.id != session_id);
        Ok(view("captured", attempt, "", ""))
    }
}

/// Emits 100 ms of tone from both sources every 10 ms of wall time.
struct FakeCapture {
    fail_start: bool,
}

struct FakeHandle {
    running: Arc<AtomicBool>,
    thread: Option<std::thread::JoinHandle<()>>,
}

impl CaptureHandle for FakeHandle {
    fn failure(&self) -> Option<String> {
        None
    }
    fn stop(mut self: Box<Self>) {
        self.running.store(false, Ordering::Relaxed);
        self.thread.take().unwrap().join().unwrap();
    }
}

impl CaptureBackend for FakeCapture {
    fn platform(&self) -> &'static str {
        "fake"
    }
    fn permissions(&self) -> Permissions {
        Permissions {
            microphone: true,
            system_audio: true,
            screen: false,
        }
    }
    fn request_permissions(&self) {}
    fn start(&self, sink: AudioSink) -> Result<Box<dyn CaptureHandle>, CaptureError> {
        if self.fail_start {
            return Err(CaptureError::PermissionDenied("Microphone"));
        }
        let running = Arc::new(AtomicBool::new(true));
        let flag = running.clone();
        let thread = std::thread::spawn(move || {
            let mut phase = 0f32;
            while flag.load(Ordering::Relaxed) {
                let tone: Vec<f32> = (0..4_800)
                    .map(|_| {
                        phase += 440.0 * std::f32::consts::TAU / 48_000.0;
                        phase.sin() * 0.3
                    })
                    .collect();
                sink(Source::Microphone, 48_000, 1, &tone);
                sink(Source::Meeting, 48_000, 1, &tone);
                std::thread::sleep(Duration::from_millis(10));
            }
        });
        Ok(Box::new(FakeHandle {
            running,
            thread: Some(thread),
        }))
    }
}

fn agent(api: Arc<FakeApi>, store: Arc<Store>, fail_start: bool) -> Agent<FakeApi> {
    Agent::new(
        api,
        Arc::new(FakeCapture { fail_start }),
        store,
        DEVICE.into(),
        "MacBook".into(),
        Some("0.1.0".into()),
    )
}

fn due_assignment() -> Assignment {
    Assignment {
        session: view(
            "scheduled",
            0,
            "2020-01-01T00:00:00.000Z",
            "2999-01-01T00:00:00.000Z",
        ),
        command: Command::StartAt,
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn records_stops_and_delivers_a_session() {
    let temp = tempfile::tempdir().unwrap();
    let store = Arc::new(Store::new(temp.path()).unwrap());
    let api = Arc::new(FakeApi::default());
    api.assignments.lock().unwrap().push(due_assignment());
    let agent = agent(api.clone(), store.clone(), false);

    agent.tick().await;
    assert_eq!(
        api.calls(),
        vec![
            format!("claim {SESSION}"),
            "report recording attempt=1 error=-".to_owned()
        ]
    );
    tokio::time::sleep(Duration::from_millis(400)).await;
    let status = agent.status();
    let recording = status.recording.expect("recording");
    assert!(recording.duration_ms > 0);
    assert!(recording.microphone_level > 0.0);

    // Stop from the phone: the backend now says "stop".
    api.assignments.lock().unwrap()[0].command = Command::Stop;
    // First upload attempt drops the connection after one part; progress is kept.
    *api.fail_parts_after.lock().unwrap() = Some(1);
    agent.tick().await;
    let saved = store.load(SESSION).unwrap();
    assert_eq!(saved.state, LocalState::Finished);
    assert_eq!(saved.upload.as_ref().map(|u| u.next_part), Some(1));

    // The backend still says stop (nothing delivered yet); resume and complete.
    agent.tick().await;
    let parts = api.parts.lock().unwrap().clone();
    assert_eq!(parts[0], (0, 0, 1_000));
    assert_eq!(parts[1].0, 1, "resumed at part 1, not from scratch");
    let total: usize = parts.iter().map(|p| p.2).sum();
    assert_eq!(
        total as u64,
        std::fs::metadata(store.audio_path(SESSION)).unwrap().len()
    );
    assert_eq!(store.load(SESSION).unwrap().state, LocalState::Delivered);
    assert!(api.calls().contains(&"complete attempt=1".to_owned()));
    assert_eq!(
        api.calls().iter().filter(|c| c.starts_with("init")).count(),
        1
    );

    let decoded = claxon::FlacReader::open(store.audio_path(SESSION))
        .unwrap()
        .samples()
        .count();
    assert!(decoded > 1_600, "decoded {decoded} samples");
}

#[tokio::test(flavor = "multi_thread")]
async fn reports_capture_failure_instead_of_falling_back() {
    let temp = tempfile::tempdir().unwrap();
    let store = Arc::new(Store::new(temp.path()).unwrap());
    let api = Arc::new(FakeApi::default());
    api.assignments.lock().unwrap().push(due_assignment());
    agent(api.clone(), store.clone(), true).tick().await;
    assert_eq!(
        api.calls(),
        vec![
            format!("claim {SESSION}"),
            "report failed attempt=1 error=Microphone permission is missing".to_owned()
        ]
    );
    assert!(!store.audio_path(SESSION).exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn recovers_a_recording_interrupted_by_a_quit() {
    let temp = tempfile::tempdir().unwrap();
    let store = Arc::new(Store::new(temp.path()).unwrap());
    let api = Arc::new(FakeApi::default());
    api.assignments.lock().unwrap().push(due_assignment());
    {
        let first = agent(api.clone(), store.clone(), false);
        first.tick().await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        // App "crashes": the agent is dropped without stopping.
    }
    assert_eq!(store.load(SESSION).unwrap().state, LocalState::Recording);

    let restarted = agent(api.clone(), store.clone(), false);
    restarted.tick().await;
    let recovered = store.load(SESSION).unwrap();
    assert_eq!(recovered.state, LocalState::Delivered);
    assert!(api.calls().contains(&"complete attempt=1".to_owned()));
}

#[tokio::test(flavor = "multi_thread")]
async fn keeps_audio_when_the_backend_rejects_a_stale_attempt() {
    let temp = tempfile::tempdir().unwrap();
    let store = Arc::new(Store::new(temp.path()).unwrap());
    let api = Arc::new(FakeApi::default());
    api.assignments.lock().unwrap().push(due_assignment());
    api.stale_complete.store(true, Ordering::Relaxed);
    let agent = agent(api.clone(), store.clone(), false);
    agent.tick().await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    agent.stop_now().await.unwrap();
    let saved = store.load(SESSION).unwrap();
    assert_eq!(saved.state, LocalState::Abandoned);
    assert!(store.audio_path(SESSION).exists());
}
