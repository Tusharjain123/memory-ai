#!/usr/bin/env bash
# Builds a distributable Reweave.dmg for macOS (Apple Silicon + Intel) against
# the production API. Shell settings (MEMORY_SUPABASE_*) come from desktop-app/.env
# and are compiled in. Signed with REWEAVE_SIGN_IDENTITY (default: the first
# "Developer ID Application" identity, else "Apple Development").
#
# Without a Developer ID certificate + notarization, other Macs block the first
# launch: testers right-click Reweave → Open once. Notarization is added later.
# Usage: scripts/build-release-mac.sh [api-url]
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
  [ -n "${!name:-}" ] || { echo "$name is missing (set it in desktop-app/.env)." >&2; exit 1; }
done

identity="${REWEAVE_SIGN_IDENTITY:-$(security find-identity -v -p codesigning | awk -F'"' '/Developer ID Application/ {print $2; exit}')}"
identity="${identity:-$(security find-identity -v -p codesigning | awk -F'"' '/Apple Development/ {print $2; exit}')}"
[ -n "$identity" ] || { echo "No code-signing identity found." >&2; exit 1; }

version="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' src-tauri/tauri.conf.json | head -1)"
target=universal-apple-darwin

bash scripts/build-ui.sh

# The app screens must carry the cloud settings too, or the app runs signed-out "on this device".
grep -qlF "$EXPO_PUBLIC_SUPABASE_URL" dist/_expo/static/js/web/*.js || { echo "App screens are missing EXPO_PUBLIC_SUPABASE_URL." >&2; exit 1; }
CI=true npx -y @tauri-apps/cli@2 build --target "$target" --bundles app --config '{"build":{"beforeBuildCommand":""}}'

app="target/$target/release/bundle/macos/Reweave.app"
codesign --force --deep --options runtime --timestamp=none \
  --entitlements src-tauri/Entitlements.plist \
  --identifier ai.memory.recorder \
  --sign "$identity" "$app"
codesign --verify --deep --strict "$app"
grep -qaF "$MEMORY_SUPABASE_URL" "$app/Contents/MacOS/Reweave" || { echo "Built app is missing MEMORY_SUPABASE_URL." >&2; exit 1; }

out="$here/dist-release"
mkdir -p "$out"
dmg="$out/Reweave_${version}_universal.dmg"
staging="$(mktemp -d)"
cp -R "$app" "$staging/"
ln -s /Applications "$staging/Applications"
rm -f "$dmg"
hdiutil create -volname "Reweave" -srcfolder "$staging" -ov -format UDZO "$dmg" >/dev/null
rm -rf "$staging"
codesign --force --sign "$identity" --timestamp=none "$dmg"

echo "Built $dmg"
echo "  signed by: $identity"
echo "  API: $MEMORY_API_URL"
lipo -archs "$app/Contents/MacOS/Reweave"
