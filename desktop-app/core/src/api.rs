//! Typed client for the backend's /v1/recording API (see backend/src/contracts.ts).

use serde::{Deserialize, Serialize};
use std::future::Future;
use std::path::Path;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct Permissions {
    pub microphone: bool,
    #[serde(rename = "systemAudio")]
    pub system_audio: bool,
    pub screen: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Capture {
    pub state: String,
    pub error: Option<String>,
    pub attempt: u32,
    pub dispatch_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Processing {
    pub state: String,
    pub job_id: Option<String>,
    pub progress: Option<f64>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionView {
    pub id: String,
    pub method: String,
    pub title: String,
    pub start_at: String,
    pub end_at: Option<String>,
    pub video: bool,
    pub device_id: Option<String>,
    pub capture: Capture,
    pub processing: Processing,
    /// Whether a phone has saved the result yet. Optional so older backends still parse.
    #[serde(default)]
    pub delivery: Option<Delivery>,
    /// The device that should save the result; None means any device.
    #[serde(default)]
    pub deliver_to_device_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Delivery {
    pub state: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Command {
    StartAt,
    Record,
    Stop,
    Upload,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Assignment {
    pub session: SessionView,
    pub command: Command,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Meeting {
    pub event_id: String,
    pub title: String,
    pub start: String,
    pub end: String,
    pub meet_code: Option<String>,
    /// Join link for the event's Google Meet or Teams call (missing from older servers).
    #[serde(default)]
    pub meeting_url: Option<String>,
    #[serde(default)]
    pub meeting_platform: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub name: String,
    pub platform: &'static str,
    pub app_version: Option<String>,
    pub permissions: Permissions,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadInit {
    pub upload_id: String,
    pub part_size_bytes: u64,
}

/// Errors the agent reacts to differently.
#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("signed out")]
    Unauthorized,
    /// The backend says this attempt was replaced, stopped or claimed elsewhere.
    #[error("stale attempt: {0}")]
    Stale(String),
    #[error("{status}: {message}")]
    Rejected {
        status: u16,
        code: Option<String>,
        message: String,
    },
    #[error("network: {0}")]
    Network(String),
}

impl ApiError {
    /// Worth retrying later without changing anything.
    pub fn is_transient(&self) -> bool {
        match self {
            ApiError::Network(_) => true,
            ApiError::Rejected { status, .. } => *status >= 500 || *status == 429,
            _ => false,
        }
    }
}

/// Backend operations the agent needs; implemented over HTTP and by test fakes.
pub trait Api: Send + Sync {
    fn heartbeat(
        &self,
        device_id: &str,
        info: &DeviceInfo,
    ) -> impl Future<Output = Result<(), ApiError>> + Send;
    fn assignments(
        &self,
        device_id: &str,
    ) -> impl Future<Output = Result<Vec<Assignment>, ApiError>> + Send;
    fn claim(
        &self,
        session_id: &str,
        device_id: &str,
    ) -> impl Future<Output = Result<SessionView, ApiError>> + Send;
    fn report(
        &self,
        session_id: &str,
        device_id: &str,
        attempt: u32,
        state: &str,
        error: Option<&str>,
    ) -> impl Future<Output = Result<SessionView, ApiError>> + Send;
    fn upload_init(
        &self,
        total_bytes: u64,
        duration_ms: u64,
    ) -> impl Future<Output = Result<UploadInit, ApiError>> + Send;
    fn upload_part(
        &self,
        upload_id: &str,
        part_index: u64,
        offset: u64,
        bytes: Vec<u8>,
    ) -> impl Future<Output = Result<(), ApiError>> + Send;
    fn complete(
        &self,
        session_id: &str,
        device_id: &str,
        attempt: u32,
        upload_id: &str,
    ) -> impl Future<Output = Result<SessionView, ApiError>> + Send;
}

/// Supplies a fresh access token (refreshing as needed).
pub trait TokenSource: Send + Sync {
    fn access_token(&self) -> impl Future<Output = Result<String, ApiError>> + Send;
}

pub struct HttpApi<T: TokenSource> {
    base: String,
    http: reqwest::Client,
    tokens: T,
}

#[derive(Deserialize)]
struct ErrorBody {
    code: Option<String>,
    message: Option<serde_json::Value>,
}

impl<T: TokenSource> HttpApi<T> {
    pub fn new(base: impl Into<String>, tokens: T) -> Self {
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(60))
            .user_agent(concat!("MemoryAI-Recorder/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("reqwest client");
        Self {
            base: base.into(),
            http,
            tokens,
        }
    }

    pub fn tokens(&self) -> &T {
        &self.tokens
    }

    async fn send<R: serde::de::DeserializeOwned>(
        &self,
        request: reqwest::RequestBuilder,
    ) -> Result<R, ApiError> {
        let token = self.tokens.access_token().await?;
        let response = request
            .bearer_auth(token)
            .send()
            .await
            .map_err(|error| ApiError::Network(error.to_string()))?;
        let status = response.status().as_u16();
        if response.status().is_success() {
            let text = response
                .text()
                .await
                .map_err(|error| ApiError::Network(error.to_string()))?;
            let text = if text.is_empty() { "null" } else { &text };
            return serde_json::from_str(text)
                .map_err(|error| ApiError::Network(format!("bad response: {error}")));
        }
        let body: ErrorBody = response.json().await.unwrap_or(ErrorBody {
            code: None,
            message: None,
        });
        let message = match body.message {
            Some(serde_json::Value::String(text)) => text,
            Some(other) => other.to_string(),
            None => format!("HTTP {status}"),
        };
        if status == 401 {
            return Err(ApiError::Unauthorized);
        }
        if body.code.as_deref() == Some("stale_attempt") {
            return Err(ApiError::Stale(message));
        }
        Err(ApiError::Rejected {
            status,
            code: body.code,
            message,
        })
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base, path)
    }

    pub async fn meetings(&self, from: &str, to: &str) -> Result<Vec<Meeting>, ApiError> {
        self.send(
            self.http
                .get(self.url("/v1/me/google/meetings"))
                .query(&[("from", from), ("to", to)]),
        )
        .await
    }

    pub async fn sessions(&self) -> Result<Vec<SessionView>, ApiError> {
        self.send(self.http.get(self.url("/v1/recording/sessions?limit=20")))
            .await
    }

    pub async fn start_desktop(
        &self,
        event_id: &str,
        device_id: &str,
        idempotency_key: &str,
    ) -> Result<SessionView, ApiError> {
        let meeting = serde_json::json!({ "kind": "calendar", "eventId": event_id });
        self.start_desktop_for(meeting, device_id, idempotency_key).await
    }

    /// "Record now" with no meeting (an in-person chat, a call in another app).
    /// Runs until stopped; each call is a new recording.
    pub async fn start_desktop_now(
        &self,
        title: Option<&str>,
        device_id: &str,
        idempotency_key: &str,
    ) -> Result<SessionView, ApiError> {
        let mut meeting = serde_json::json!({ "kind": "adhoc" });
        if let Some(title) = title.map(str::trim).filter(|t| !t.is_empty()) {
            meeting["title"] = serde_json::Value::from(title);
        }
        self.start_desktop_for(meeting, device_id, idempotency_key).await
    }

    /// A meeting that isn't on the calendar: the backend resolves the Meet link itself.
    pub async fn start_desktop_link(
        &self,
        meeting_url: &str,
        device_id: &str,
        idempotency_key: &str,
    ) -> Result<SessionView, ApiError> {
        let meeting = serde_json::json!({ "kind": "manual", "meetingUrl": meeting_url });
        self.start_desktop_for(meeting, device_id, idempotency_key).await
    }

    /// Sends the meeting bot instead of recording here: for meetings you won't be in.
    /// Sends a bot; the finished recording is delivered back to `requesting_device_id`.
    pub async fn start_bot_link(
        &self,
        meeting_url: &str,
        requesting_device_id: &str,
        idempotency_key: &str,
    ) -> Result<SessionView, ApiError> {
        self.send(
            self.http
                .post(self.url("/v1/recording/sessions"))
                .json(&serde_json::json!({
                    "meeting": { "kind": "manual", "meetingUrl": meeting_url },
                    "method": "bot",
                    "video": false,
                    "deviceId": null,
                    "requestingDeviceId": requesting_device_id,
                    "idempotencyKey": idempotency_key,
                })),
        )
        .await
    }

    async fn start_desktop_for(
        &self,
        meeting: serde_json::Value,
        device_id: &str,
        idempotency_key: &str,
    ) -> Result<SessionView, ApiError> {
        self.send(
            self.http
                .post(self.url("/v1/recording/sessions"))
                .json(&serde_json::json!({
                    "meeting": meeting,
                    "method": "desktop",
                    "video": false,
                    "deviceId": device_id,
                    "idempotencyKey": idempotency_key,
                })),
        )
        .await
    }

    pub async fn stop(&self, session_id: &str) -> Result<SessionView, ApiError> {
        self.send(
            self.http
                .post(self.url(&format!("/v1/recording/sessions/{session_id}/stop"))),
        )
        .await
    }
}

impl<T: TokenSource> Api for HttpApi<T> {
    async fn heartbeat(&self, device_id: &str, info: &DeviceInfo) -> Result<(), ApiError> {
        let _: serde_json::Value = self
            .send(
                self.http
                    .put(self.url(&format!("/v1/recording/devices/{device_id}")))
                    .json(info),
            )
            .await?;
        Ok(())
    }

    async fn assignments(&self, device_id: &str) -> Result<Vec<Assignment>, ApiError> {
        self.send(
            self.http
                .get(self.url(&format!("/v1/recording/devices/{device_id}/assignments"))),
        )
        .await
    }

    async fn claim(&self, session_id: &str, device_id: &str) -> Result<SessionView, ApiError> {
        self.send(
            self.http
                .post(self.url(&format!(
                    "/v1/recording/sessions/{session_id}/desktop/claim"
                )))
                .json(&serde_json::json!({ "deviceId": device_id })),
        )
        .await
    }

    async fn report(
        &self,
        session_id: &str,
        device_id: &str,
        attempt: u32,
        state: &str,
        error: Option<&str>,
    ) -> Result<SessionView, ApiError> {
        self.send(
            self.http
                .post(self.url(&format!("/v1/recording/sessions/{session_id}/desktop/report")))
                .json(&serde_json::json!({ "deviceId": device_id, "attempt": attempt, "state": state, "error": error })),
        )
        .await
    }

    async fn upload_init(
        &self,
        total_bytes: u64,
        duration_ms: u64,
    ) -> Result<UploadInit, ApiError> {
        self.send(
            self.http
                .post(self.url("/v1/conversations/process/upload/init"))
                .json(&serde_json::json!({
                    "filename": "meeting.flac",
                    "mimetype": "audio/flac",
                    "totalBytes": total_bytes,
                    "durationMs": duration_ms,
                })),
        )
        .await
    }

    async fn upload_part(
        &self,
        upload_id: &str,
        part_index: u64,
        offset: u64,
        bytes: Vec<u8>,
    ) -> Result<(), ApiError> {
        let form = reqwest::multipart::Form::new()
            .text("uploadId", upload_id.to_owned())
            .text("partIndex", part_index.to_string())
            .text("offset", offset.to_string())
            .part(
                "file",
                reqwest::multipart::Part::bytes(bytes)
                    .file_name("part")
                    .mime_str("application/octet-stream")
                    .expect("mime"),
            );
        let _: serde_json::Value = self
            .send(
                self.http
                    .post(self.url("/v1/conversations/process/upload/part"))
                    .multipart(form),
            )
            .await?;
        Ok(())
    }

    async fn complete(
        &self,
        session_id: &str,
        device_id: &str,
        attempt: u32,
        upload_id: &str,
    ) -> Result<SessionView, ApiError> {
        self.send(
            self.http
                .post(self.url(&format!("/v1/recording/sessions/{session_id}/desktop/complete")))
                .json(&serde_json::json!({ "deviceId": device_id, "attempt": attempt, "uploadId": upload_id })),
        )
        .await
    }
}

/// Reads one upload part from disk without holding the whole recording in memory.
pub async fn read_part(path: &Path, offset: u64, len: u64) -> std::io::Result<Vec<u8>> {
    use tokio::io::{AsyncReadExt, AsyncSeekExt};
    let mut file = tokio::fs::File::open(path).await?;
    file.seek(std::io::SeekFrom::Start(offset)).await?;
    let mut buffer = Vec::with_capacity(len as usize);
    file.take(len).read_to_end(&mut buffer).await?;
    Ok(buffer)
}
