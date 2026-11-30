#!/usr/bin/env bash
# Builds the desktop window contents: the Memory AI app screens (Expo web export
# of mobile-app) plus the meeting recorder panel under recorder/.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
out="$here/dist"
rm -rf "$out"
# --clear: values like EXPO_PUBLIC_* are inlined at build time; a warm cache can keep stale ones.
(cd "$here/../mobile-app" && CI=1 npx expo export --platform web --clear --output-dir "$out")
mkdir -p "$out/recorder/fonts"
cp "$here"/ui/* "$out/recorder/"
# Same type as the desktop app: IBM Plex Mono (bundled, no CDN).
cp "$here"/../mobile-app/public/fonts/reweave/ibm-plex-mono-latin-{400,500,600}-normal.woff2 "$out/recorder/fonts/"
# Same logo as the website.
cp "$here"/../web/public/icon-192.png "$out/recorder/reweave-logo.png"
