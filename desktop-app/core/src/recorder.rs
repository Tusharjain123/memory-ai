//! One live recording: capture callbacks → bounded queue → mixer → FLAC file.
//! Capture threads never block on disk; if the writer falls behind, the
//! overflow is counted and reported instead of growing memory.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TrySendError};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

use crate::audio::flac::FlacWriter;
use crate::audio::mix::{Levels, Mixer, Source};
use crate::audio::OUTPUT_RATE;
use crate::capture::{AudioSink, CaptureBackend, CaptureError, CaptureHandle};

const QUEUE_CHUNKS: usize = 512;

enum Message {
    Audio(Source, u32, usize, Vec<f32>),
    Stop,
}

#[derive(Debug, Default, Clone, Copy, PartialEq)]
pub struct RecorderStats {
    pub duration_ms: u64,
    pub levels: Levels,
    pub dropped_chunks: u64,
    pub paused: bool,
}

pub struct Recorder {
    capture: Option<Box<dyn CaptureHandle>>,
    tx: SyncSender<Message>,
    writer: Option<JoinHandle<anyhow::Result<u64>>>,
    stats: Arc<Mutex<RecorderStats>>,
    dropped: Arc<AtomicU64>,
    writer_error: Arc<Mutex<Option<String>>>,
    /// While set, captured audio is dropped: the file skips that time.
    paused: Arc<AtomicBool>,
}

impl Recorder {
    pub fn start(backend: &dyn CaptureBackend, audio_path: PathBuf) -> Result<Self, CaptureError> {
        let writer = FlacWriter::create(&audio_path, OUTPUT_RATE)
            .map_err(|error| CaptureError::Failed(error.to_string()))?;
        let (tx, rx) = mpsc::sync_channel::<Message>(QUEUE_CHUNKS);
        let stats = Arc::new(Mutex::new(RecorderStats::default()));
        let dropped = Arc::new(AtomicU64::new(0));
        let writer_error = Arc::new(Mutex::new(None));
        let paused = Arc::new(AtomicBool::new(false));

        let writer_thread = {
            let stats = stats.clone();
            let writer_error = writer_error.clone();
            std::thread::Builder::new()
                .name("memory-writer".into())
                .spawn(move || {
                    let result = write_loop(rx, writer, &stats);
                    if let Err(error) = &result {
                        *writer_error.lock().expect("writer error lock") = Some(error.to_string());
                    }
                    result
                })
                .map_err(|error| CaptureError::Failed(error.to_string()))?
        };

        let sink: AudioSink = {
            let tx = tx.clone();
            let dropped = dropped.clone();
            let paused = paused.clone();
            Arc::new(move |source, rate, channels, samples: &[f32]| {
                if paused.load(Ordering::Relaxed) {
                    return;
                }
                match tx.try_send(Message::Audio(source, rate, channels, samples.to_vec())) {
                    Ok(()) | Err(TrySendError::Disconnected(_)) => {}
                    Err(TrySendError::Full(_)) => {
                        dropped.fetch_add(1, Ordering::Relaxed);
                    }
                }
            })
        };

        match backend.start(sink) {
            Ok(capture) => Ok(Self {
                capture: Some(capture),
                tx,
                writer: Some(writer_thread),
                stats,
                dropped,
                writer_error,
                paused,
            }),
            Err(error) => {
                let _ = tx.send(Message::Stop);
                let _ = writer_thread.join();
                let _ = std::fs::remove_file(&audio_path);
                Err(error)
            }
        }
    }

    pub fn stats(&self) -> RecorderStats {
        let mut stats = *self.stats.lock().expect("stats lock");
        stats.dropped_chunks = self.dropped.load(Ordering::Relaxed);
        stats.paused = self.is_paused();
        if stats.paused {
            // Nothing is being captured: show quiet meters, not the last level heard.
            stats.levels = Levels::default();
        }
        stats
    }

    /// Pause or resume capture. Paused audio is never written, so the
    /// recording (and its duration) simply skips that stretch.
    pub fn set_paused(&self, paused: bool) {
        self.paused.store(paused, Ordering::Relaxed);
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::Relaxed)
    }

    /// Why the recording can't continue (stream died, disk full…), if it can't.
    pub fn failure(&self) -> Option<String> {
        self.capture
            .as_ref()
            .and_then(|capture| capture.failure())
            .or_else(|| self.writer_error.lock().expect("writer error lock").clone())
    }

    /// Stops capture and finalises the file; returns its duration in ms.
    pub fn stop(mut self) -> anyhow::Result<u64> {
        if let Some(capture) = self.capture.take() {
            capture.stop();
        }
        let _ = self.tx.send(Message::Stop);
        self.writer
            .take()
            .expect("writer thread")
            .join()
            .map_err(|_| anyhow::anyhow!("writer thread panicked"))?
    }
}

fn write_loop(
    rx: Receiver<Message>,
    mut writer: FlacWriter,
    stats: &Mutex<RecorderStats>,
) -> anyhow::Result<u64> {
    let mut mixer = Mixer::new();
    let mut mixed = Vec::with_capacity(OUTPUT_RATE as usize);
    while let Ok(message) = rx.recv() {
        match message {
            Message::Audio(source, rate, channels, samples) => {
                mixer.push(source, rate, channels, &samples);
                mixer.pull(&mut mixed);
                if !mixed.is_empty() {
                    writer.write(&mixed)?;
                    mixed.clear();
                    let mut current = stats.lock().expect("stats lock");
                    current.duration_ms = writer.duration_ms();
                    let levels = mixer.take_levels();
                    current.levels.microphone_peak = levels.microphone_peak;
                    current.levels.meeting_peak = levels.meeting_peak;
                }
            }
            Message::Stop => break,
        }
    }
    mixer.flush(&mut mixed);
    writer.write(&mixed)?;
    writer.finish()
}
