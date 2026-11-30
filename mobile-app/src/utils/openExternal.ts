import { Linking } from "react-native";
import { desktopInvoke, isDesktop } from "../platform/desktop";

/**
 * Opens a web link outside the app. The desktop window can't follow links
 * itself, so web pages go to the system browser; the phone uses Linking.
 */
export async function openExternal(url: string): Promise<void> {
  if (isDesktop() && url.startsWith("https://")) {
    await desktopInvoke("open_checkout", { url });
    return;
  }
  await Linking.openURL(url);
}

/** Opens where the user grants permissions: macOS Privacy settings on desktop, the app's settings on the phone. */
export async function openSystemSettings(kind: "microphone" | "screen" = "microphone"): Promise<void> {
  if (isDesktop()) {
    await desktopInvoke("open_privacy_settings", { kind });
    return;
  }
  await Linking.openSettings();
}
