#!/usr/bin/env bash
# Re-signs the dev Reweave.app with a stable identity, so macOS keeps the
# Microphone and Screen & System Audio permissions across rebuilds (ad-hoc
# signatures change every build and macOS then treats it as a new app).
# Usage: scripts/sign-dev.sh [path/to/Reweave.app]   (defaults to the debug bundle)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
app="${1:-$here/target/debug/bundle/macos/Reweave.app}"
identity="${REWEAVE_SIGN_IDENTITY:-$(security find-identity -v -p codesigning | awk -F'"' '/Apple Development/ {print $2; exit}')}"
if [ -z "$identity" ]; then
  echo "No Apple Development signing identity found; leaving the ad-hoc signature." >&2
  exit 1
fi
codesign --force --deep --options runtime \
  --entitlements "$here/src-tauri/Entitlements.plist" \
  --identifier ai.memory.recorder \
  --sign "$identity" "$app"
codesign -dv "$app" 2>&1 | grep -E "^Identifier|^TeamIdentifier|^Authority=Apple Development"
