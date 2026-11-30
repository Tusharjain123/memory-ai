import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Reweave-branded page for browser hand-offs (Google consent, payment return).
 * Styles match the desktop sign-in page (desktop-app/core/src/callback_page.rs); keep in sync.
 */
const STYLE = `:root{--bg:#F6F2E8;--card:#FBF8F1;--ink:#272822;--muted:#5C584E;--line:#E3DBC9;--brand:#9C3D2B;--ok:#5F6B2E;--okbg:#E7E8D2;--err:#C0281C;--errbg:#F5DDD6;color-scheme:light dark}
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
.button{display:inline-block;margin-top:22px;padding:12px 22px;border-radius:999px;background:var(--brand);color:var(--card);font-weight:600;text-decoration:none}`;

let logoData: string | null | undefined;
function logo(): string | null {
  if (logoData === undefined) {
    try {
      logoData = `data:image/png;base64,${readFileSync(join(process.cwd(), "assets/reweave-logo.png")).toString("base64")}`;
    } catch {
      logoData = null; // Page still renders with the wordmark only.
    }
  }
  return logoData;
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function brandedPage(options: {
  tone: "ok" | "error";
  title: string;
  body: string;
  /** Optional button (and automatic redirect) back into the app. */
  action?: { label: string; href: string; redirect?: boolean };
}): string {
  const icon = logo();
  const title = escapeHtml(options.title);
  const action = options.action
    ? `<a class="button" href="${escapeHtml(options.action.href)}">${escapeHtml(options.action.label)}</a>`
    : "";
  const redirect = options.action?.redirect
    ? `<script>location.replace(${JSON.stringify(options.action.href).replace(/</g, "\\u003c")})</script>`
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Reweave · ${title}</title>${icon ? `<link rel="icon" href="${icon}">` : ""}
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600&display=swap" rel="stylesheet">
<style>${STYLE}</style></head>
<body class="${options.tone}"><main>
<div class="brand">${icon ? `<img src="${icon}" alt="" width="40" height="40">` : ""}<span>Reweave</span></div>
<div class="mark" aria-hidden="true"></div>
<h1>${title}</h1><p>${escapeHtml(options.body)}</p>${action}
</main>${redirect}</body></html>`;
}
