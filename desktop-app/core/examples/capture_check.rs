//! Manual hardware check: prints permissions, then records N seconds (default 5)
//! of microphone + meeting audio to a FLAC file and reports levels.
//!   cargo run -p recorder-core --example capture_check -- 10 /tmp/check.flac

use recorder_core::capture::platform_backend;
use recorder_core::recorder::Recorder;

fn main() -> anyhow::Result<()> {
    let mut args = std::env::args().skip(1);
    let seconds: u64 = args.next().and_then(|s| s.parse().ok()).unwrap_or(5);
    let path = std::path::PathBuf::from(args.next().unwrap_or_else(|| "capture-check.flac".into()));
    let backend = platform_backend();
    let permissions = backend.permissions();
    println!("platform={} permissions={permissions:?}", backend.platform());
    if !(permissions.microphone && permissions.system_audio) {
        println!("Missing permission; requesting (grant it in System Settings, then re-run)…");
        backend.request_permissions();
        println!("now: {:?}", backend.permissions());
        return Ok(());
    }
    let _ = std::fs::remove_file(&path);
    let recorder = Recorder::start(backend.as_ref(), path.clone())?;
    let mut peak_mic = 0f32;
    let mut peak_meeting = 0f32;
    for _ in 0..seconds * 4 {
        std::thread::sleep(std::time::Duration::from_millis(250));
        let stats = recorder.stats();
        peak_mic = peak_mic.max(stats.levels.microphone_peak);
        peak_meeting = peak_meeting.max(stats.levels.meeting_peak);
        if let Some(failure) = recorder.failure() {
            anyhow::bail!("capture failed: {failure}");
        }
    }
    let dropped = recorder.stats().dropped_chunks;
    let duration = recorder.stop()?;
    println!(
        "wrote {} ({} ms, {} bytes) peak mic={peak_mic:.3} meeting={peak_meeting:.3} dropped_chunks={dropped}",
        path.display(),
        duration,
        std::fs::metadata(&path)?.len()
    );
    Ok(())
}
