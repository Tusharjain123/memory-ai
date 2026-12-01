#!/usr/bin/env bash
# Builds the dev Reweave.app end to end: app screens, the Tauri shell, then the
# stable dev signature. The shell reads MEMORY_API_URL / MEMORY_SUPABASE_URL /
# MEMORY_SUPABASE_PUBLISHABLE_KEY at compile time (core/src/config.rs), so they
# come from desktop-app/.env; a build without them starts "not configured" and
# can't sign in. Usage: scripts/build-app.sh [api-url]  (default: production API)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi
export MEMORY_API_URL="${1:-https://api.tryreweave.app}"
export EXPO_PUBLIC_API_URL="$MEMORY_API_URL"
export EXPO_NO_DOTENV=1
# The app screens need the cloud settings from mobile-app/.env (Supabase, Google
# sign-in), but never its local API address: load only these names.
# Usage metrics (PostHog) and crash reports (Sentry) are optional; without them
# the desktop app simply sends neither.
for name in EXPO_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID EXPO_PUBLIC_POSTHOG_KEY EXPO_PUBLIC_POSTHOG_HOST EXPO_PUBLIC_SENTRY_DSN; do
  value="$( (grep -E "^$name=" ../mobile-app/.env 2>/dev/null || true) | tail -1 | cut -d= -f2- | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//')"
  if [ -n "$value" ]; then export "$name=$value"; fi
done
for name in EXPO_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID; do
  [ -n "${!name:-}" ] || { echo "$name is missing (set it in mobile-app/.env); the app couldn't sign in." >&2; exit 1; }
done

for name in MEMORY_SUPABASE_URL MEMORY_SUPABASE_PUBLISHABLE_KEY; do
  if [ -z "${!name:-}" ]; then
    echo "$name is missing (set it in desktop-app/.env); refusing to build an app that can't sign in." >&2
    exit 1
  fi
done

bash scripts/build-ui.sh

# The app screens must carry the cloud settings too, or the app runs signed-out "on this device".
grep -qlF "$EXPO_PUBLIC_SUPABASE_URL" dist/_expo/static/js/web/*.js || { echo "App screens are missing EXPO_PUBLIC_SUPABASE_URL." >&2; exit 1; }
CI=true npx -y @tauri-apps/cli@2 build --debug --bundles app --config '{"build":{"beforeBuildCommand":""}}'
bash scripts/sign-dev.sh

binary="target/debug/bundle/macos/Reweave.app/Contents/MacOS/Reweave"
# grep the binary directly (a strings | grep -q pipe trips pipefail when grep exits early).
if ! grep -qaF "$MEMORY_SUPABASE_URL" "$binary"; then
  echo "Built app doesn't contain MEMORY_SUPABASE_URL; it won't be able to sign in." >&2
  exit 1
fi
echo "Built $here/target/debug/bundle/macos/Reweave.app against $MEMORY_API_URL"
