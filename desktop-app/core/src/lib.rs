//! Reweave desktop recorder core: backend client, sign-in, audio pipeline,
//! local recordings, resumable upload and the agent that follows the backend's
//! assignments. Platform capture lives behind [`capture::CaptureBackend`].

pub mod agent;
pub mod api;
pub mod audio;
pub mod auth;
pub mod callback_page;
pub mod capture;
pub mod config;
pub mod recorder;
pub mod store;
pub mod upload;
