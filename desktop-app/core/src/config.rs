use serde::{Deserialize, Serialize};

/// Where the recorder talks to. Baked in at build time, overridable at run time
/// (env vars) for local development.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppConfig {
    pub api_base: String,
    pub supabase_url: String,
    pub supabase_publishable_key: String,
}

impl AppConfig {
    pub fn from_env() -> anyhow::Result<Self> {
        let pick = |runtime: &str, built: Option<&'static str>| {
            std::env::var(runtime)
                .ok()
                .or_else(|| built.map(str::to_owned))
                .map(|value| value.trim().trim_end_matches('/').to_owned())
                .filter(|value| !value.is_empty())
        };
        let api_base = pick("MEMORY_API_URL", option_env!("MEMORY_API_URL"))
            .ok_or_else(|| anyhow::anyhow!("MEMORY_API_URL is not configured"))?;
        let supabase_url = pick("MEMORY_SUPABASE_URL", option_env!("MEMORY_SUPABASE_URL"))
            .ok_or_else(|| anyhow::anyhow!("MEMORY_SUPABASE_URL is not configured"))?;
        let supabase_publishable_key = pick(
            "MEMORY_SUPABASE_PUBLISHABLE_KEY",
            option_env!("MEMORY_SUPABASE_PUBLISHABLE_KEY"),
        )
        .ok_or_else(|| anyhow::anyhow!("MEMORY_SUPABASE_PUBLISHABLE_KEY is not configured"))?;
        for url in [&api_base, &supabase_url] {
            let parsed = url::Url::parse(url)?;
            let local = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1"));
            if parsed.scheme() != "https" && !local {
                anyhow::bail!("{url} must use https");
            }
        }
        Ok(Self {
            api_base,
            supabase_url,
            supabase_publishable_key,
        })
    }
}
