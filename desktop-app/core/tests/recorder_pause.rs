//! Pause/resume: paused audio is never written, so the file skips that time.
use std::sync::{Arc, Mutex};

use recorder_core::api::Permissions;
use recorder_core::audio::mix::Source;
use recorder_core::audio::OUTPUT_RATE;
use recorder_core::capture::{AudioSink, CaptureBackend, CaptureError, CaptureHandle};
use recorder_core::recorder::Recorder;

/// Captures nothing on its own; the test feeds audio through the sink it was given.
#[derive(Default)]
struct FakeBackend {
    sink: Mutex<Option<AudioSink>>,
}

struct FakeHandle;

impl CaptureHandle for FakeHandle {
    fn failure(&self) -> Option<String> {
        None
    }
    fn stop(self: Box<Self>) {}
}

impl CaptureBackend for FakeBackend {
    fn platform(&self) -> &'static str {
        "macos"
    }
    fn permissions(&self) -> Permissions {
        Permissions { microphone: true, system_audio: true, screen: true }
    }
    fn request_permissions(&self) {}
    fn start(&self, sink: AudioSink) -> Result<Box<dyn CaptureHandle>, CaptureError> {
        *self.sink.lock().unwrap() = Some(sink);
        Ok(Box::new(FakeHandle))
    }
}

/// Feeds `seconds` of a quiet tone from both the microphone and the call, in 100 ms chunks.
fn feed(sink: &AudioSink, seconds: usize) {
    let chunk: Vec<f32> = (0..OUTPUT_RATE as usize / 10).map(|i| (i as f32 * 0.05).sin() * 0.2).collect();
    for _ in 0..seconds * 10 {
        sink(Source::Microphone, OUTPUT_RATE, 1, &chunk);
        sink(Source::Meeting, OUTPUT_RATE, 1, &chunk);
        // Let the writer keep up so nothing is dropped for being full.
        std::thread::sleep(std::time::Duration::from_millis(2));
    }
}

#[test]
fn paused_audio_is_skipped_and_resume_continues() {
    let dir = tempfile::tempdir().unwrap();
    let backend = Arc::new(FakeBackend::default());
    let recorder = Recorder::start(backend.as_ref(), dir.path().join("pause.flac")).unwrap();
    let sink = backend.sink.lock().unwrap().clone().unwrap();

    feed(&sink, 1);
    recorder.set_paused(true);
    assert!(recorder.is_paused());
    assert!(recorder.stats().paused);
    assert_eq!(recorder.stats().levels.microphone_peak, 0.0, "paused meters read quiet");
    feed(&sink, 2); // dropped
    recorder.set_paused(false);
    assert!(!recorder.stats().paused);
    feed(&sink, 1);

    // Stop still finalises the file and reports its length.
    let duration_ms = recorder.stop().unwrap();
    assert!(
        (1_700..=2_300).contains(&duration_ms),
        "expected about 2 s recorded (1 s + 1 s, the 2 s pause skipped), got {duration_ms} ms"
    );
}
