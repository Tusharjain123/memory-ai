#!/usr/bin/env bash
# Publishes the built desktop apps in dist-release/ as a GitHub Release, with
# fixed asset names so the website's .../releases/latest/download/<name> links
# (web/lib/downloads.ts) always serve the newest version.
# Build first: scripts/build-release-mac.sh and scripts/build-release-linux.sh.
# Usage: scripts/publish-release.sh
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here"

version="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' src-tauri/tauri.conf.json | head -1)"
src="dist-release"
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT

copy() {
  [ -f "$src/$1" ] || { echo "Missing $src/$1; build it first." >&2; exit 1; }
  cp "$src/$1" "$staging/$2"
}
copy "Reweave_${version}_universal.dmg" Reweave-mac-universal.dmg
copy "Reweave_${version}_amd64.deb" Reweave-linux-amd64.deb
copy "Reweave_${version}_amd64.AppImage" Reweave-linux-amd64.AppImage
(cd "$staging" && shasum -a 256 Reweave-* > SHA256SUMS.txt)

tag="desktop-v$version"
# Create and push the tag over git first (gh needs the "workflow" token scope to make it):
#   git tag "$tag" origin/main && git push origin "$tag"
notes="Reweave desktop $version for macOS (universal, macOS 13+) and Linux (amd64).

The Mac app isn't notarized yet: on first launch, approve it in System Settings → Privacy & Security → Open Anyway. Install steps: https://tryreweave.app/#devices-title"

if gh release view "$tag" >/dev/null 2>&1; then
  gh release upload "$tag" "$staging"/* --clobber
else
  gh release create "$tag" "$staging"/* --verify-tag --title "Reweave desktop $version" --notes "$notes" --latest
fi
echo "Published $tag"
