//! Supabase sign-in for the desktop app: Google OAuth in the system browser
//! with PKCE, returning to a one-shot loopback listener on 127.0.0.1.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use crate::config::AppConfig;

/// Supabase refused the grant (expired/revoked refresh token, bad code): sign in again.
#[derive(Debug, thiserror::Error)]
#[error("Sign-in was rejected ({0})")]
pub struct Rejected(pub u16);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AuthSession {
    pub access_token: String,
    pub refresh_token: String,
    /// Unix seconds.
    pub expires_at: u64,
    pub email: Option<String>,
}

impl AuthSession {
    /// Refresh a minute early so requests never carry an expiring token.
    pub fn needs_refresh(&self, now: u64) -> bool {
        now + 60 >= self.expires_at
    }
}

pub struct Pkce {
    pub verifier: String,
    pub challenge: String,
}

pub fn pkce() -> Pkce {
    let mut bytes = [0u8; 48];
    rand::thread_rng().fill_bytes(&mut bytes);
    let verifier = URL_SAFE_NO_PAD.encode(bytes);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    Pkce {
        verifier,
        challenge,
    }
}

pub fn authorize_url(config: &AppConfig, redirect_to: &str, challenge: &str) -> String {
    let mut url = url::Url::parse(&format!("{}/auth/v1/authorize", config.supabase_url))
        .expect("valid supabase url");
    url.query_pairs_mut()
        .append_pair("provider", "google")
        .append_pair("redirect_to", redirect_to)
        .append_pair("code_challenge", challenge)
        .append_pair("code_challenge_method", "s256");
    url.into()
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: String,
    expires_in: Option<u64>,
    expires_at: Option<u64>,
    user: Option<TokenUser>,
}

#[derive(Deserialize)]
struct TokenUser {
    email: Option<String>,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

async fn token_request(
    config: &AppConfig,
    grant: &str,
    body: serde_json::Value,
) -> anyhow::Result<AuthSession> {
    let response = reqwest::Client::new()
        .post(format!(
            "{}/auth/v1/token?grant_type={grant}",
            config.supabase_url
        ))
        .header("apikey", &config.supabase_publishable_key)
        .json(&body)
        .timeout(Duration::from_secs(30))
        .send()
        .await?;
    if !response.status().is_success() {
        return Err(Rejected(response.status().as_u16()).into());
    }
    let token: TokenResponse = response.json().await?;
    let expires_at = token
        .expires_at
        .unwrap_or_else(|| now_secs() + token.expires_in.unwrap_or(3600));
    Ok(AuthSession {
        access_token: token.access_token,
        refresh_token: token.refresh_token,
        expires_at,
        email: token.user.and_then(|user| user.email),
    })
}

pub async fn refresh(config: &AppConfig, refresh_token: &str) -> anyhow::Result<AuthSession> {
    token_request(
        config,
        "refresh_token",
        serde_json::json!({ "refresh_token": refresh_token }),
    )
    .await
}

/// Full browser sign-in. `open` launches the system browser with the URL.
pub async fn sign_in(
    config: &AppConfig,
    open: impl FnOnce(&str) -> anyhow::Result<()>,
) -> anyhow::Result<AuthSession> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let redirect_to = format!("http://127.0.0.1:{port}/callback");
    let pkce = pkce();
    open(&authorize_url(config, &redirect_to, &pkce.challenge))?;
    let code = tokio::time::timeout(Duration::from_secs(300), wait_for_code(&listener))
        .await
        .map_err(|_| anyhow::anyhow!("Sign-in timed out"))??;
    token_request(
        config,
        "pkce",
        serde_json::json!({ "auth_code": code, "code_verifier": pkce.verifier }),
    )
    .await
}

/// Accepts loopback requests until one carries `?code=` (or an OAuth error).
async fn wait_for_code(listener: &TcpListener) -> anyhow::Result<String> {
    loop {
        let (mut socket, _) = listener.accept().await?;
        let mut buffer = vec![0u8; 8192];
        let read = socket.read(&mut buffer).await.unwrap_or(0);
        let request = String::from_utf8_lossy(&buffer[..read]);
        let outcome = parse_callback(&request);
        let body = crate::callback_page::render(match &outcome {
            Some(Ok(_)) => crate::callback_page::Outcome::SignedIn,
            Some(Err(_)) => crate::callback_page::Outcome::Failed,
            None => crate::callback_page::Outcome::Waiting,
        });
        let _ = socket
            .write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes())
            .await;
        match outcome {
            Some(Ok(code)) => return Ok(code),
            Some(Err(reason)) => anyhow::bail!("Sign-in failed: {reason}"),
            None => continue,
        }
    }
}

/// Parses "GET /callback?code=…" from a raw request line. Pure; tested.
pub fn parse_callback(request: &str) -> Option<Result<String, String>> {
    let target = request.lines().next()?.split_whitespace().nth(1)?;
    let url = url::Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    if url.path() != "/callback" {
        return None;
    }
    let mut code = None;
    let mut error = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "code" => code = Some(value.into_owned()),
            "error_description" | "error" => error = error.or(Some(value.into_owned())),
            _ => {}
        }
    }
    match (code, error) {
        (Some(code), _) if !code.is_empty() => Some(Ok(code)),
        (_, Some(error)) => Some(Err(error)),
        _ => Some(Err("missing code".into())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_is_s256_of_verifier() {
        let pair = pkce();
        assert_eq!(
            pair.challenge,
            URL_SAFE_NO_PAD.encode(Sha256::digest(pair.verifier.as_bytes()))
        );
        assert!(pair.verifier.len() >= 43);
    }

    #[test]
    fn parses_loopback_callbacks() {
        assert_eq!(
            parse_callback("GET /callback?code=abc HTTP/1.1\r\n"),
            Some(Ok("abc".into()))
        );
        assert_eq!(
            parse_callback("GET /callback?error=access_denied&error_description=denied HTTP/1.1"),
            Some(Err("access_denied".into()))
        );
        assert_eq!(parse_callback("GET /favicon.ico HTTP/1.1"), None);
    }

    #[test]
    fn builds_authorize_url() {
        let config = AppConfig {
            api_base: "https://api.example".into(),
            supabase_url: "https://p.supabase.co".into(),
            supabase_publishable_key: "pk".into(),
        };
        let url = authorize_url(&config, "http://127.0.0.1:5000/callback", "chal");
        assert!(url.starts_with("https://p.supabase.co/auth/v1/authorize?provider=google"));
        assert!(url.contains("redirect_to=http%3A%2F%2F127.0.0.1%3A5000%2Fcallback"));
        assert!(url.contains("code_challenge_method=s256"));
    }

    #[test]
    fn refreshes_a_minute_early() {
        let session = AuthSession {
            access_token: "a".into(),
            refresh_token: "r".into(),
            expires_at: 1_000,
            email: None,
        };
        assert!(!session.needs_refresh(900));
        assert!(session.needs_refresh(950));
    }
}
