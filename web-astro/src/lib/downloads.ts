/* Desktop app downloads. Builds are attached to GitHub Releases under fixed,
   versionless names, so the `latest/download` links below always serve the newest
   release without a site deploy. Publish a new version with the same asset names
   (see desktop-app/scripts/publish-release.sh). */

const latest = "https://github.com/Tusharjain123/memory-ai/releases/latest/download";

export const desktopVersion = "0.1.5";

export const macDownload = {
  url: `${latest}/Reweave-mac-universal.dmg`,
  file: "Reweave-mac-universal.dmg",
  size: "23 MB",
} as const;

export const linuxDeb = {
  url: `${latest}/Reweave-linux-amd64.deb`,
  file: "Reweave-linux-amd64.deb",
  size: "13 MB",
} as const;

export const linuxAppImage = {
  url: `${latest}/Reweave-linux-amd64.AppImage`,
  file: "Reweave-linux-amd64.AppImage",
  size: "105 MB",
} as const;

export type DesktopOS = "mac" | "linux" | "other";
/** The device a visitor is on, for choosing which install button to lead with.
    "other" covers ChromeOS and anything unrecognised. */
export type Device = "android" | "ios" | "windows" | DesktopOS;

type UserAgentHints = {
  userAgent: string;
  /** navigator.userAgentData.platform, else navigator.platform. */
  platform?: string;
  maxTouchPoints?: number;
};

/** The visitor's device, from the browser's user agent hints. Android reports
    "Linux" and iPads report "Macintosh", so phones and tablets are checked first. */
export function detectDevice({ userAgent, platform = "", maxTouchPoints = 0 }: UserAgentHints): Device {
  const ua = userAgent.toLowerCase();
  const pf = platform.toLowerCase();
  if (/android/.test(ua) || /android/.test(pf)) return "android";
  if (/iphone|ipad|ipod/.test(ua) || /^(ios|iphone|ipad|ipod)/.test(pf)) return "ios";
  if (/cros/.test(ua) || /chrome os/.test(pf)) return "other";
  if (/^win/.test(pf) || /windows nt/.test(ua)) return "windows";
  if (/mac/.test(pf) || /macintosh|mac os x/.test(ua)) {
    // iPadOS asks for desktop sites as a Mac; only a real Mac has no touch screen.
    return maxTouchPoints > 1 ? "ios" : "mac";
  }
  if (/linux/.test(pf) || /linux|x11/.test(ua)) return "linux";
  return "other";
}

/** Which desktop build to suggest: none on phones, tablets, ChromeOS or Windows. */
export function detectDesktopOS(hints: UserAgentHints): DesktopOS {
  const device = detectDevice(hints);
  return device === "mac" || device === "linux" ? device : "other";
}
