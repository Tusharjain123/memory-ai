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
for name in MEMORY_SUPABASE_URL MEMORY_SUPABASE_PUBLISHABLE_KEY; do
  [ -n "${!name:-}" ] || { echo "$name is missing (set it in desktop-app/.env)." >&2; exit 1; }
done

identity="${REWEAVE_SIGN_IDENTITY:-$(security find-identity -v -p codesigning | awk -F'"' '/Developer ID Application/ {print $2; exit}')}"
identity="${identity:-$(security find-identity -v -p codesigning | awk -F'"' '/Apple Development/ {print $2; exit}')}"
[ -n "$identity" ] || { echo "No code-signing identity found." >&2; exit 1; }

version="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' src-tauri/tauri.conf.json | head -1)"
target=universal-apple-darwin

bash scripts/build-ui.sh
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
