//! Access tokens for the backend: the refresh token lives in the OS keychain,
//! the short-lived access token only in memory.

use recorder_core::api::{ApiError, TokenSource};
use recorder_core::auth::{self, AuthSession, Rejected};
use recorder_core::config::AppConfig;
use std::sync::Arc;
use tokio::sync::Mutex;

const SERVICE: &str = "ai.memory.recorder";
const ACCOUNT: &str = "supabase-refresh-token";

fn entry() -> keyring::Result<keyring::Entry> {
    keyring::Entry::new(SERVICE, ACCOUNT)
}

pub struct Tokens {
    config: AppConfig,
    session: Mutex<Option<AuthSession>>,
}

fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

impl Tokens {
    pub fn new(config: AppConfig) -> Self {
        Self {
            config,
            session: Mutex::new(None),
        }
    }

    pub async fn email(&self) -> Option<String> {
        self.session
            .lock()
            .await
            .as_ref()
            .and_then(|s| s.email.clone())
    }

    pub fn has_saved_sign_in(&self) -> bool {
        entry().and_then(|e| e.get_password()).is_ok()
    }

    pub async fn store(&self, session: AuthSession) -> anyhow::Result<()> {
        entry()?.set_password(&session.refresh_token)?;
        *self.session.lock().await = Some(session);
        Ok(())
    }

    pub async fn sign_out(&self) {
        *self.session.lock().await = None;
        if let Ok(entry) = entry() {
            let _ = entry.delete_credential();
        }
    }

    async fn current(&self) -> Result<String, ApiError> {
        let mut guard = self.session.lock().await;
        let refresh_token = match guard.as_ref() {
            Some(session) if !session.needs_refresh(now()) => {
                return Ok(session.access_token.clone())
            }
            Some(session) => session.refresh_token.clone(),
            None => entry()
                .and_then(|e| e.get_password())
                .map_err(|_| ApiError::Unauthorized)?,
        };
        match auth::refresh(&self.config, &refresh_token).await {
            Ok(mut fresh) => {
                // Supabase rotates refresh tokens; persist the new one.
                if let Ok(entry) = entry() {
                    let _ = entry.set_password(&fresh.refresh_token);
                }
                if fresh.email.is_none() {
                    fresh.email = guard.as_ref().and_then(|s| s.email.clone());
                }
                let token = fresh.access_token.clone();
                *guard = Some(fresh);
                Ok(token)
            }
            Err(error) if error.downcast_ref::<Rejected>().is_some() => {
                *guard = None;
                if let Ok(entry) = entry() {
                    let _ = entry.delete_credential();
                }
                Err(ApiError::Unauthorized)
            }
            Err(error) => Err(ApiError::Network(error.to_string())),
        }
    }
}

/// Cheap clone handle used by the HTTP client.
#[derive(Clone)]
pub struct SharedTokens(pub Arc<Tokens>);

impl TokenSource for SharedTokens {
    async fn access_token(&self) -> Result<String, ApiError> {
        self.0.current().await
    }
}
