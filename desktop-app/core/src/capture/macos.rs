//! macOS capture: ScreenCaptureKit for the meeting's audio (everything the Mac
//! plays, excluding this app) and CoreAudio (via cpal) for the microphone.
//! Requires macOS 13+ and the Screen & System Audio Recording + Microphone grants.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use screencapturekit::prelude::*;

use super::{AudioSink, CaptureBackend, CaptureError, CaptureHandle, Permissions, Source};

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
}

#[link(name = "AVFoundation", kind = "framework")]
extern "C" {}

/// AVAuthorizationStatus for audio capture: 3 = authorized.
fn microphone_authorized() -> bool {
    use objc2::msg_send;
    use objc2::runtime::AnyClass;
    use objc2_foundation::NSString;
    let Some(class) = AnyClass::get(c"AVCaptureDevice") else {
        return false;
    };
    let media_type = NSString::from_str("soun"); // AVMediaTypeAudio
    let status: isize = unsafe { msg_send![class, authorizationStatusForMediaType: &*media_type] };
    status == 3
}

pub struct MacCapture;

impl CaptureBackend for MacCapture {
    fn platform(&self) -> &'static str {
        "macos"
    }

    fn permissions(&self) -> Permissions {
        let screen = unsafe { CGPreflightScreenCaptureAccess() };
        Permissions {
            microphone: microphone_authorized(),
            system_audio: screen,
            screen,
        }
    }

    fn request_permissions(&self) {
        unsafe {
            CGRequestScreenCaptureAccess();
        }
        // Opening the input device is what shows the microphone prompt.
        if let Some(device) = cpal::default_host().default_input_device() {
            if let Ok(config) = device.default_input_config() {
                let stream =
                    device.build_input_stream(&config.into(), |_: &[f32], _| {}, |_| {}, None);
                if let Ok(stream) = stream {
                    let _ = stream.play();
                    std::thread::sleep(std::time::Duration::from_millis(300));
                }
            }
        }
    }

    fn start(&self, sink: AudioSink) -> Result<Box<dyn CaptureHandle>, CaptureError> {
        let permissions = self.permissions();
        if !permissions.system_audio {
            return Err(CaptureError::PermissionDenied(
                "Screen & System Audio Recording",
            ));
        }
        if !permissions.microphone {
            return Err(CaptureError::PermissionDenied("Microphone"));
        }
        let failure = Arc::new(Mutex::new(None::<String>));
        let stopping = Arc::new(AtomicBool::new(false));
        let (ready_tx, ready_rx) = mpsc::channel::<Result<(), CaptureError>>();
        let (stop_tx, stop_rx) = mpsc::channel::<()>();

        // cpal streams aren't Send on every platform; one thread owns both streams.
        let thread_failure = failure.clone();
        let thread_stopping = stopping.clone();
        let thread = std::thread::Builder::new()
            .name("memory-capture".into())
            .spawn(move || {
                let streams = open_streams(sink, thread_failure, thread_stopping);
                match streams {
                    Ok((mic, meeting)) => {
                        let _ = ready_tx.send(Ok(()));
                        let _ = stop_rx.recv();
                        let _ = meeting.stop_capture();
                        drop(mic);
                    }
                    Err(error) => {
                        let _ = ready_tx.send(Err(error));
                    }
                }
            })
            .map_err(|error| CaptureError::Failed(error.to_string()))?;

        match ready_rx.recv() {
            Ok(Ok(())) => Ok(Box::new(MacHandle {
                failure,
                stopping,
                stop_tx,
                thread: Some(thread),
            })),
            Ok(Err(error)) => {
                let _ = thread.join();
                Err(error)
            }
            Err(_) => Err(CaptureError::Failed("capture thread exited".into())),
        }
    }
}

fn open_streams(
    sink: AudioSink,
    failure: Arc<Mutex<Option<String>>>,
    stopping: Arc<AtomicBool>,
) -> Result<(cpal::Stream, SCStream), CaptureError> {
    let mic = open_microphone(sink.clone(), failure.clone(), stopping)?;
    let meeting = open_meeting_audio(sink)?;
    Ok((mic, meeting))
}

fn open_microphone(
    sink: AudioSink,
    failure: Arc<Mutex<Option<String>>>,
    stopping: Arc<AtomicBool>,
) -> Result<cpal::Stream, CaptureError> {
    let device = cpal::default_host()
        .default_input_device()
        .ok_or(CaptureError::NoMicrophone)?;
    let supported = device
        .default_input_config()
        .map_err(|error| CaptureError::Failed(error.to_string()))?;
    let rate = supported.sample_rate().0;
    let channels = usize::from(supported.channels());
    let config: cpal::StreamConfig = supported.config();
    let on_error = move |error: cpal::StreamError| {
        if !stopping.load(Ordering::Relaxed) {
            *failure.lock().expect("failure lock") = Some(format!("microphone: {error}"));
        }
    };
    let stream = match supported.sample_format() {
        cpal::SampleFormat::F32 => device.build_input_stream(
            &config,
            move |data: &[f32], _| sink(Source::Microphone, rate, channels, data),
            on_error,
            None,
        ),
        cpal::SampleFormat::I16 => device.build_input_stream(
            &config,
            move |data: &[i16], _| {
                let converted: Vec<f32> = data.iter().map(|s| f32::from(*s) / 32768.0).collect();
                sink(Source::Microphone, rate, channels, &converted);
            },
            on_error,
            None,
        ),
        other => {
            return Err(CaptureError::Failed(format!(
                "unsupported microphone format {other:?}"
            )))
        }
    }
    .map_err(|error| CaptureError::Failed(error.to_string()))?;
    stream
        .play()
        .map_err(|error| CaptureError::Failed(error.to_string()))?;
    Ok(stream)
}

struct MeetingAudio {
    sink: AudioSink,
}

impl SCStreamOutputTrait for MeetingAudio {
    fn did_output_sample_buffer(&self, sample: CMSampleBuffer, output_type: SCStreamOutputType) {
        if !matches!(output_type, SCStreamOutputType::Audio) {
            return;
        }
        if let Some((rate, channels, interleaved)) = sample_to_interleaved(&sample) {
            (self.sink)(Source::Meeting, rate, channels, &interleaved);
        }
    }
}

/// ScreenCaptureKit delivers 32-bit float audio, usually one buffer per channel.
fn sample_to_interleaved(sample: &CMSampleBuffer) -> Option<(u32, usize, Vec<f32>)> {
    let format = sample.format_description()?;
    if !format.audio_is_float() || format.audio_bits_per_channel() != Some(32) {
        return None;
    }
    let rate = format.audio_sample_rate()? as u32;
    let channels = format.audio_channel_count()? as usize;
    let list = sample.audio_buffer_list().ok()?;
    let buffers: Vec<Vec<f32>> = (&list)
        .into_iter()
        .map(|buffer| bytes_to_f32(buffer.data()))
        .collect();
    if channels == 0 || buffers.is_empty() {
        return None;
    }
    if buffers.len() == 1 {
        return Some((
            rate,
            channels,
            buffers.into_iter().next().unwrap_or_default(),
        ));
    }
    // Non-interleaved: one buffer per channel.
    let frames = buffers.iter().map(Vec::len).min().unwrap_or(0);
    let mut interleaved = Vec::with_capacity(frames * buffers.len());
    for frame in 0..frames {
        for buffer in &buffers {
            interleaved.push(buffer[frame]);
        }
    }
    Some((rate, buffers.len(), interleaved))
}

fn bytes_to_f32(bytes: &[u8]) -> Vec<f32> {
    bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| f32::from_ne_bytes(*b))
        .collect()
}

fn open_meeting_audio(sink: AudioSink) -> Result<SCStream, CaptureError> {
    let failed = |error: SCError| CaptureError::Failed(format!("system audio: {error}"));
    let content = SCShareableContent::get().map_err(failed)?;
    let display = content
        .displays()
        .into_iter()
        .next()
        .ok_or_else(|| CaptureError::Failed("no display to attach audio capture to".into()))?;
    let filter = SCContentFilter::create()
        .with_display(&display)
        .with_excluding_windows(&[])
        .build()
        .map_err(failed)?;
    // Audio only: keep the mandatory video stream as small and slow as possible.
    let config = SCStreamConfiguration::new()
        .with_width(2)
        .with_height(2)
        .with_minimum_frame_interval(&CMTime::new(1, 1))
        .with_captures_audio(true)
        .with_excludes_current_process_audio(true)
        .with_sample_rate(48_000)
        .with_channel_count(2);
    let mut stream = SCStream::new(&filter, &config).map_err(failed)?;
    stream
        .add_output_handler(MeetingAudio { sink }, SCStreamOutputType::Audio)
        .map_err(failed)?;
    stream.start_capture().map_err(failed)?;
    Ok(stream)
}

struct MacHandle {
    failure: Arc<Mutex<Option<String>>>,
    stopping: Arc<AtomicBool>,
    stop_tx: mpsc::Sender<()>,
    thread: Option<JoinHandle<()>>,
}

impl CaptureHandle for MacHandle {
    fn failure(&self) -> Option<String> {
        self.failure.lock().expect("failure lock").clone()
    }

    fn stop(mut self: Box<Self>) {
        self.stopping.store(true, Ordering::Relaxed);
        let _ = self.stop_tx.send(());
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}
