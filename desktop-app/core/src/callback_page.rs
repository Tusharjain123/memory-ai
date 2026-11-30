//! The page the browser shows after Google sign-in returns to the desktop app.
//! Self-contained (logo inlined) so it renders even though the loopback
//! listener answers only this one request.

use base64::Engine;

const LOGO: &[u8] = include_bytes!("../assets/reweave-logo.png");

pub enum Outcome {
    SignedIn,
    Failed,
    Waiting,
}

pub fn render(outcome: Outcome) -> String {
    let (tone, title, body) = match outcome {
        Outcome::SignedIn => ("ok", "You're signed in", "Head back to Reweave. You can close this tab."),
        Outcome::Failed => ("error", "Sign-in didn't finish", "It was cancelled or something went wrong. Go back to Reweave and try again."),
        Outcome::Waiting => ("wait", "Finishing sign-in…", "Keep this tab open for a moment."),
    };
    let logo = base64::engine::general_purpose::STANDARD.encode(LOGO);
    format!(
        r#"<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Reweave · {title}</title><link rel="icon" href="data:image/png;base64,{logo}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600&display=swap" rel="stylesheet">
<style>{STYLE}</style></head>
<body class="{tone}"><main>
<div class="brand"><img src="data:image/png;base64,{logo}" alt="" width="40" height="40"><span>Reweave</span></div>
<div class="mark" aria-hidden="true"></div>
<h1>{title}</h1><p>{body}</p>
</main></body></html>"#
    )
}

/// Shared with the backend's return pages (backend/src/common/branded-page.ts): keep in sync.
const STYLE: &str = r#":root{--bg:#F6F2E8;--card:#FBF8F1;--ink:#272822;--muted:#5C584E;--line:#E3DBC9;--brand:#9C3D2B;--ok:#5F6B2E;--okbg:#E7E8D2;--err:#C0281C;--errbg:#F5DDD6;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#1C1A17;--card:#25221E;--ink:#EFE9DC;--muted:#BAB2A3;--line:#34302A;--brand:#E5987C;--ok:#A3AD6A;--okbg:#2F3222;--err:#F0705F;--errbg:#3A2520}}
*{box-sizing:border-box}html,body{margin:0;height:100%}
body{background:var(--bg);color:var(--ink);font:15px/1.6 "IBM Plex Mono",ui-monospace,Menlo,monospace;display:grid;place-items:center;padding:24px;-webkit-font-smoothing:antialiased}
main{width:100%;max-width:440px;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:36px 32px 32px;text-align:center}
.brand{display:inline-flex;align-items:center;gap:10px;font-weight:600;font-size:18px;color:var(--brand);margin-bottom:28px}
.brand img{border-radius:10px;display:block}
.mark{width:52px;height:52px;border-radius:50%;margin:0 auto 18px;display:grid;place-items:center;background:var(--okbg)}
.mark::after{content:"";width:18px;height:10px;border-left:3px solid var(--ok);border-bottom:3px solid var(--ok);transform:translateY(-3px) rotate(-45deg)}
.error .mark{background:var(--errbg)}.error .mark::after{width:20px;height:3px;border:0;background:var(--err);transform:none;box-shadow:none}
.wait .mark{background:transparent;border:3px solid var(--line);border-top-color:var(--brand);animation:spin 1s linear infinite}.wait .mark::after{display:none}
@keyframes spin{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){.wait .mark{animation:none}}
h1{font-size:20px;line-height:1.3;margin:0 0 8px;font-weight:600}
p{margin:0;color:var(--muted)}
.button{display:inline-block;margin-top:22px;padding:12px 22px;border-radius:999px;background:var(--brand);color:var(--card);font-weight:600;text-decoration:none}"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_are_branded() {
        let ok = render(Outcome::SignedIn);
        assert!(ok.contains("Reweave") && ok.contains("You're signed in") && !ok.contains("Memory AI"));
        assert!(render(Outcome::Failed).contains("class=\"error\""));
    }
}
