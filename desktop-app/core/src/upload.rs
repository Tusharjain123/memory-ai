//! Resumable upload of a finished recording through the backend's chunked
//! upload API, then `desktop/complete`. Progress is persisted after every part.

use crate::api::{read_part, Api, ApiError, SessionView};
use crate::store::{LocalRecording, LocalState, Store, UploadProgress};

#[derive(Debug, thiserror::Error)]
pub enum UploadError {
    #[error("{0}")]
    Api(#[from] ApiError),
    #[error("recording file: {0}")]
    Io(#[from] std::io::Error),
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Uploads (or resumes) and completes. On success the recording is Delivered;
/// when the backend no longer wants this attempt it is Abandoned (audio kept).
pub async fn deliver<A: Api>(
    api: &A,
    store: &Store,
    device_id: &str,
    mut recording: LocalRecording,
) -> Result<SessionView, UploadError> {
    let path = store.audio_path(&recording.session_id);
    let total_bytes = std::fs::metadata(&path)?.len();

    let mut progress = match recording.upload.clone() {
        Some(progress) if progress.total_bytes == total_bytes => progress,
        _ => {
            let init = api.upload_init(total_bytes, recording.duration_ms).await?;
            let progress = UploadProgress {
                upload_id: init.upload_id,
                part_size: init.part_size_bytes.max(1),
                next_part: 0,
                next_offset: 0,
                total_bytes,
            };
            recording.upload = Some(progress.clone());
            recording.updated_at = now_secs();
            store.save(&recording)?;
            progress
        }
    };

    while progress.next_offset < total_bytes {
        let len = progress.part_size.min(total_bytes - progress.next_offset);
        let bytes = read_part(&path, progress.next_offset, len).await?;
        if let Err(error) = api
            .upload_part(
                &progress.upload_id,
                progress.next_part,
                progress.next_offset,
                bytes,
            )
            .await
        {
            if matches!(
                error,
                ApiError::Rejected {
                    status: 400 | 404,
                    ..
                }
            ) {
                // The server dropped the upload session (expired); start over next time.
                recording.upload = None;
                store.save(&recording)?;
            }
            return Err(error.into());
        }
        progress.next_part += 1;
        progress.next_offset += len;
        recording.upload = Some(progress.clone());
        recording.updated_at = now_secs();
        store.save(&recording)?;
    }

    match api
        .complete(
            &recording.session_id,
            device_id,
            recording.attempt,
            &progress.upload_id,
        )
        .await
    {
        Ok(view) => {
            recording.state = LocalState::Delivered;
            recording.upload = None;
            recording.error = None;
            recording.updated_at = now_secs();
            store.save(&recording)?;
            Ok(view)
        }
        Err(ApiError::Stale(message)) => {
            recording.state = LocalState::Abandoned;
            recording.error = Some(message.clone());
            recording.updated_at = now_secs();
            store.save(&recording)?;
            Err(ApiError::Stale(message).into())
        }
        Err(error) => {
            if matches!(error, ApiError::Rejected { status: 400, .. }) {
                recording.upload = None; // assembled upload was rejected; re-send next time
                store.save(&recording)?;
            }
            Err(error.into())
        }
    }
}
