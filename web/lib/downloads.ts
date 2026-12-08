/* Desktop app downloads. Builds are attached to GitHub Releases under fixed,
   versionless names, so the `latest/download` links below always serve the newest
   release without a site deploy. Publish a new version with the same asset names
   (see desktop-app/scripts/publish-release.sh). */

const latest = "https://github.com/Tusharjain123/memory-ai/releases/latest/download";

export const desktopVersion = "0.1.3";

export const macDownload = {
  url: `${latest}/Reweave-mac-universal.dmg`,
  file: "Reweave-mac-universal.dmg",
  size: "24 MB",
} as const;

export const linuxDeb = {
  url: `${latest}/Reweave-linux-amd64.deb`,
  file: "Reweave-linux-amd64.deb",
  size: "13 MB",
} as const;

export const linuxAppImage = {
  url: `${latest}/Reweave-linux-amd64.AppImage`,
  file: "Reweave-linux-amd64.AppImage",
  size: "110 MB",
} as const;

export type DesktopOS = "mac" | "linux" | "other";

/** Which desktop build to suggest, from the browser's user agent hints.
    Android and ChromeOS report "Linux" too, and iPads report "Macintosh",
    so those are ruled out first; they get no suggestion. */
export function detectDesktopOS({
  userAgent,
  platform = "",
  maxTouchPoints = 0,
}: {
  userAgent: string;
  /** navigator.userAgentData.platform, else navigator.platform. */
  platform?: string;
  maxTouchPoints?: number;
}): DesktopOS {
  const ua = userAgent.toLowerCase();
  const pf = platform.toLowerCase();
  if (/android|cros|iphone|ipad|ipod/.test(ua) || /android|chrome os|ios/.test(pf)) return "other";
  if (/mac/.test(pf) || /macintosh|mac os x/.test(ua)) {
    // iPadOS asks for desktop sites as a Mac; only a real Mac has no touch screen.
    return maxTouchPoints > 1 ? "other" : "mac";
  }
  if (/linux/.test(pf) || /linux|x11/.test(ua)) return "linux";
  return "other";
}
