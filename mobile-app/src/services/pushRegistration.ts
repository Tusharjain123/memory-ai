import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { isDesktop } from "../platform/desktop";
import type { NotificationPrefs } from "../store/useNotificationPrefs";
import { authorizedFetch } from "./apiFetch";
import { getDeviceId } from "./deviceId";

/**
 * Phone server push: registers this phone's Expo push token with the backend
 * so "memory ready" reaches it with the app closed. Needs notification
 * permission and push credentials (FCM/APNs) in the Expo project; without
 * them it quietly stays off and local notifications cover the app-open case.
 */
let registeredToken: string | null = null;

export function isPushActive(): boolean {
  return registeredToken !== null;
}

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/** Registers (or refreshes) push for the signed-in user. Never prompts for permission. */
export async function registerPush(prefs: NotificationPrefs): Promise<boolean> {
  if (isDesktop()) return false;
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") return false;
    const id = projectId();
    if (!id) return false;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
    const response = await authorizedFetch("/v1/me/push-token", {
      method: "PUT",
      body: JSON.stringify({
        token,
        platform: Platform.OS === "ios" ? "ios" : "android",
        deviceId: await getDeviceId(),
        prefs: { memoryReady: prefs.memoryReady, reviewItems: prefs.reviewItems },
      }),
    });
    registeredToken = response.ok ? token : null;
    return registeredToken !== null;
  } catch (cause) {
    // Most often: push credentials not configured yet for this build.
    console.warn(`Push not available: ${cause instanceof Error ? cause.message : String(cause)}`);
    registeredToken = null;
    return false;
  }
}

/** Stops push to this phone (sign-out, or every push type turned off). */
export async function unregisterPush(): Promise<void> {
  const token = registeredToken;
  registeredToken = null;
  if (!token) return;
  await authorizedFetch("/v1/me/push-token", { method: "DELETE", body: JSON.stringify({ token }) }).catch(() => undefined);
}
