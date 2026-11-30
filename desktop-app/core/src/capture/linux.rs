//! Linux capture through the PulseAudio API, which PipeWire also serves
//! (pipewire-pulse), so it covers current Ubuntu/Fedora and older PulseAudio
//! desktops alike:
//! - microphone: the default input (`@DEFAULT_SOURCE@`);
//! - meeting audio: the monitor of the default output (`@DEFAULT_MONITOR@`),
//!   i.e. everything the computer plays, the same scope as on macOS.
//! Linux has no per-app permission prompt for audio; "permission" here means a
//! sound server we can record from.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

use libpulse_binding::def::BufferAttr;
use libpulse_binding::sample::{Format, Spec};
use libpulse_binding::stream::Direction;
use libpulse_simple_binding::Simple;

use super::{AudioSink, CaptureBackend, CaptureError, CaptureHandle, Permissions, Source};

const RATE: u32 = 48_000;
/// 20 ms reads keep latency low and let stop() return quickly.
const CHUNK_FRAMES: usize = (RATE as usize) / 50;
const MICROPHONE: &str = "@DEFAULT_SOURCE@";
const MEETING: &str = "@DEFAULT_MONITOR@";

pub struct LinuxCapture;

/// Opens a recording stream on `device` (PulseAudio or PipeWire's Pulse server).
fn open(device: &str, name: &str, channels: u8) -> Result<Simple, String> {
    let spec = Spec { format: Format::F32le, channels, rate: RATE };
    if !spec.is_valid() {
        return Err("invalid sample spec".into());
    }
    let chunk_bytes = (CHUNK_FRAMES * usize::from(channels) * 4) as u32;
    let attr = BufferAttr {
        maxlength: u32::MAX,
        tlength: u32::MAX,
        prebuf: u32::MAX,
        minreq: u32::MAX,
        fragsize: chunk_bytes,
    };
    Simple::new(None, "Reweave", Direction::Record, Some(device), name, &spec, None, Some(&attr))
        .map_err(|error| error.to_string().unwrap_or_else(|| "sound server unavailable".into()))
}

/// True when the sound server answers and has a default input.
fn sound_server_available() -> bool {
    open(MICROPHONE, "permission check", 1).is_ok()
}

impl CaptureBackend for LinuxCapture {
    fn platform(&self) -> &'static str {
        "linux"
    }

    fn permissions(&self) -> Permissions {
        let available = sound_server_available();
        Permissions {
            microphone: available,
            system_audio: available,
            // Not needed for audio-only capture on Linux.
            screen: available,
        }
    }

    fn request_permissions(&self) {}

    fn start(&self, sink: AudioSink) -> Result<Box<dyn CaptureHandle>, CaptureError> {
        let failure = Arc::new(Mutex::new(None::<String>));
        let stopping = Arc::new(AtomicBool::new(false));
        let (ready_tx, ready_rx) = mpsc::channel::<Result<(), CaptureError>>();
        let mut threads = Vec::new();
        for (source, device, channels) in [(Source::Microphone, MICROPHONE, 1u8), (Source::Meeting, MEETING, 2u8)] {
            let sink = sink.clone();
            let failure = failure.clone();
            let stopping = stopping.clone();
            let ready_tx = ready_tx.clone();
            let thread = std::thread::Builder::new()
                .name(format!("memory-capture-{}", if matches!(source, Source::Microphone) { "mic" } else { "meeting" }))
                .spawn(move || record(source, device, channels, sink, failure, stopping, ready_tx))
                .map_err(|error| CaptureError::Failed(error.to_string()))?;
            threads.push(thread);
        }
        drop(ready_tx);

        let handle = LinuxHandle { failure, stopping, threads };
        for _ in 0..2 {
            match ready_rx.recv() {
                Ok(Ok(())) => {}
                Ok(Err(error)) => {
                    Box::new(handle).stop();
                    return Err(error);
                }
                Err(_) => {
                    Box::new(handle).stop();
                    return Err(CaptureError::Failed("capture thread exited".into()));
                }
            }
        }
        Ok(Box::new(handle))
    }
}

/// One stream's loop: open, report ready, then read 20 ms chunks until stopped.
fn record(
    source: Source,
    device: &str,
    channels: u8,
    sink: AudioSink,
    failure: Arc<Mutex<Option<String>>>,
    stopping: Arc<AtomicBool>,
    ready: mpsc::Sender<Result<(), CaptureError>>,
) {
    let label = if matches!(source, Source::Microphone) { "microphone" } else { "system audio" };
    let stream = match open(device, label, channels) {
        Ok(stream) => {
            let _ = ready.send(Ok(()));
            stream
        }
        Err(error) => {
            let reason = if matches!(source, Source::Microphone) && error.contains("No such entity") {
                CaptureError::NoMicrophone
            } else {
                CaptureError::Failed(format!("{label}: {error}"))
            };
            let _ = ready.send(Err(reason));
            return;
        }
    };
    let mut bytes = vec![0u8; CHUNK_FRAMES * usize::from(channels) * 4];
    let mut samples = vec![0f32; CHUNK_FRAMES * usize::from(channels)];
    while !stopping.load(Ordering::Relaxed) {
        if let Err(error) = stream.read(&mut bytes) {
            if !stopping.load(Ordering::Relaxed) {
                let message = error.to_string().unwrap_or_else(|| "read failed".into());
                *failure.lock().expect("failure lock") = Some(format!("{label}: {message}"));
            }
            return;
        }
        decode_f32le(&bytes, &mut samples);
        sink(source, RATE, usize::from(channels), &samples);
    }
}

/// Little-endian f32 bytes → samples (`out` holds bytes.len() / 4 values).
fn decode_f32le(bytes: &[u8], out: &mut [f32]) {
    for (sample, raw) in out.iter_mut().zip(bytes.chunks_exact(4)) {
        *sample = f32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]);
    }
}

struct LinuxHandle {
    failure: Arc<Mutex<Option<String>>>,
    stopping: Arc<AtomicBool>,
    threads: Vec<JoinHandle<()>>,
}

impl CaptureHandle for LinuxHandle {
    fn failure(&self) -> Option<String> {
        self.failure.lock().expect("failure lock").clone()
    }

    fn stop(mut self: Box<Self>) {
        self.stopping.store(true, Ordering::Relaxed);
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::decode_f32le;

    #[test]
    fn decodes_little_endian_floats() {
        let values = [0.0f32, 0.5, -1.0, 0.25];
        let bytes: Vec<u8> = values.iter().flat_map(|v| v.to_le_bytes()).collect();
        let mut out = [9.0f32; 4];
        decode_f32le(&bytes, &mut out);
        assert_eq!(out, values);
    }
}
