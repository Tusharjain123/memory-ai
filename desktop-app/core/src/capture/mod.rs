//! Platform capture boundary. Each OS supplies a backend that delivers the
//! microphone and the meeting's audio (what the computer plays) as f32 chunks.

use std::sync::Arc;

pub use crate::api::Permissions;
pub use crate::audio::mix::Source;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "linux")]
mod linux;

/// Called from capture threads with interleaved f32 samples.
pub type AudioSink = Arc<dyn Fn(Source, u32, usize, &[f32]) + Send + Sync>;

#[derive(Debug, thiserror::Error)]
pub enum CaptureError {
    #[error("{0} permission is missing")]
    PermissionDenied(&'static str),
    #[error("no microphone found")]
    NoMicrophone,
    #[error("recording on this computer isn't supported on {0} yet")]
    Unsupported(&'static str),
    #[error("capture failed: {0}")]
    Failed(String),
}

pub trait CaptureHandle: Send {
    /// Some(reason) once a stream has died (device unplugged, permission revoked…).
    fn failure(&self) -> Option<String>;
    fn stop(self: Box<Self>);
}

pub trait CaptureBackend: Send + Sync {
    /// Matches the backend's device `platform` values.
    fn platform(&self) -> &'static str;
    fn permissions(&self) -> Permissions;
    /// Triggers the OS permission prompts where the OS allows it.
    fn request_permissions(&self);
    fn start(&self, sink: AudioSink) -> Result<Box<dyn CaptureHandle>, CaptureError>;
}

/// The backend for the OS this build runs on.
pub fn platform_backend() -> Arc<dyn CaptureBackend> {
    #[cfg(target_os = "macos")]
    {
        Arc::new(macos::MacCapture)
    }
    #[cfg(target_os = "linux")]
    {
        Arc::new(linux::LinuxCapture)
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    {
        Arc::new(Unsupported("windows"))
    }
}

/// For platforms without a capture implementation yet (Windows).
pub struct Unsupported(pub &'static str);

impl CaptureBackend for Unsupported {
    fn platform(&self) -> &'static str {
        self.0
    }
    fn permissions(&self) -> Permissions {
        Permissions {
            microphone: false,
            system_audio: false,
            screen: false,
        }
    }
    fn request_permissions(&self) {}
    fn start(&self, _sink: AudioSink) -> Result<Box<dyn CaptureHandle>, CaptureError> {
        Err(CaptureError::Unsupported(self.0))
    }
}
