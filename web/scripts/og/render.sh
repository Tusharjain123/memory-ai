#!/usr/bin/env bash
# Renders public/og/use-cases/<slug>.png for every use case.
# Needs the site running locally (npm run build && PORT=8787 npm start),
# the agent-browser CLI, and ffmpeg.
#   bash scripts/og/render.sh [base-url]
set -euo pipefail
cd "$(dirname "$0")/../.."
BASE="${1:-http://localhost:8787}"
OUT="public/og/use-cases"
TMP="$(mktemp -d)"
mkdir -p "$OUT"
COMPOSE="$(cat scripts/og/compose.js)"
SLUGS=$(grep -oE '^    slug: "[a-z0-9-]+"' lib/use-cases.ts | sed -E 's/.*"(.*)"/\1/')

ab() { agent-browser --session og-render "$@"; }
ab set viewport 1200 630 2 >/dev/null
ab set media dark reduced-motion >/dev/null
for slug in $SLUGS; do
  ab open "$BASE/use-cases/$slug" >/dev/null
  ab eval "document.fonts.ready.then(() => 1)" >/dev/null
  ab eval "$COMPOSE" >/dev/null
  ab wait 300 >/dev/null
  ab screenshot "$TMP/$slug.png" >/dev/null
  # Shot at 2x, downscaled for crisp text at the size platforms show.
  ffmpeg -v error -y -i "$TMP/$slug.png" -vf "scale=1200:630:flags=lanczos" "$OUT/$slug.png"
  echo "✓ $OUT/$slug.png"
done
ab close >/dev/null
rm -rf "$TMP"
