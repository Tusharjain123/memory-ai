#!/usr/bin/env bash
# Builds Reweave for Linux (.deb and .AppImage) against the production API.
# Tauri can't cross-compile from macOS, so the shell is compiled and bundled in
# a Debian container (Docker); the app screens are the same web export as macOS.
# Settings come from desktop-app/.env (MEMORY_SUPABASE_*, compiled in) and the
# EXPO_PUBLIC_* names below from mobile-app/.env, exactly like the Mac build.
#
# Usage: scripts/build-release-linux.sh [api-url]
#   LINUX_ARCH=amd64|arm64 (default amd64: most Linux desktops are x86_64)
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
# Same names as the Mac build: cloud sign-in, plus optional usage metrics and crash reports.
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
command -v docker >/dev/null && docker info >/dev/null 2>&1 || { echo "Docker isn't running; it's needed to build for Linux." >&2; exit 1; }

arch="${LINUX_ARCH:-amd64}"
version="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' src-tauri/tauri.conf.json | head -1)"

bash scripts/build-ui.sh
grep -qlF "$EXPO_PUBLIC_SUPABASE_URL" dist/_expo/static/js/web/*.js || { echo "App screens are missing EXPO_PUBLIC_SUPABASE_URL." >&2; exit 1; }

# Separate target dir so the Linux build never touches the macOS one; cargo's
# registry is cached in a Docker volume so rebuilds don't re-download crates.
docker run --rm --platform "linux/$arch" \
  -v "$here:/src" -w /src \
  -v reweave-cargo-registry:/usr/local/cargo/registry \
  -e CARGO_TARGET_DIR="/src/target-linux-$arch" \
  -e MEMORY_API_URL -e MEMORY_SUPABASE_URL -e MEMORY_SUPABASE_PUBLISHABLE_KEY \
  -e APPIMAGE_EXTRACT_AND_RUN=1 -e NO_STRIP=1 -e CI=true -e APP_VERSION="$version" \
  rust:1-bookworm bash -euo pipefail -c '
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
      libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev \
      libxdo-dev libssl-dev libpulse-dev libdbus-1-dev pkg-config file patchelf \
      xdg-utils nodejs npm >/dev/null
    # Start from empty bundle folders so a failed build never ships old packages.
    rm -rf "$CARGO_TARGET_DIR/release/bundle"
    npx -y @tauri-apps/cli@2 build --bundles deb,appimage --config "{\"build\":{\"beforeBuildCommand\":\"\"}}" || true
    # On an Apple Silicon Mac the container runs under Rosetta/QEMU, which refuse
    # AppImage tools ("Exec format error") because of the AppImage marker in the
    # ELF header. Tauri re-downloads the tools each run, so if its AppImage step
    # failed, blank that marker and run linuxdeploy on the prepared AppDir here.
    appdir_root="$CARGO_TARGET_DIR/release/bundle/appimage"
    ls "$CARGO_TARGET_DIR"/release/bundle/deb/*.deb >/dev/null
    if ! ls "$appdir_root"/*.AppImage >/dev/null 2>&1; then
      cd "$appdir_root"
      for tool in tools/linuxdeploy-*.AppImage tools/linuxdeploy-plugin-appimage.AppImage; do
        printf "\x00\x00\x00" | dd of="$tool" bs=1 seek=8 count=3 conv=notrunc 2>/dev/null
      done
      PATH="$appdir_root/tools:$PATH" LDAI_OUTPUT="Reweave_${APP_VERSION}_amd64.AppImage" ARCH=x86_64 \
        tools/linuxdeploy-*-x86_64.AppImage --appimage-extract-and-run --verbosity 1 \
        --appdir Reweave.AppDir --plugin gtk --output appimage >/dev/null
    fi
  '

out="$here/dist-release"
mkdir -p "$out"
bundle="$here/target-linux-$arch/release/bundle"
cp "$bundle"/deb/*.deb "$out/"
cp "$bundle"/appimage/*.AppImage "$out/"
grep -qaF "$MEMORY_SUPABASE_URL" "$here/target-linux-$arch/release/reweave" 2>/dev/null \
  || grep -qaF "$MEMORY_SUPABASE_URL" "$here"/target-linux-"$arch"/release/Reweave 2>/dev/null \
  || echo "Warning: couldn't confirm MEMORY_SUPABASE_URL in the Linux binary." >&2

echo "Built Reweave $version for Linux ($arch):"
ls -1 "$out"/*"$version"*.deb "$out"/*"$version"*.AppImage 2>/dev/null || ls -1 "$out"
echo "  API: $MEMORY_API_URL"
