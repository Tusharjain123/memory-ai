/**
 * Web build (the desktop window) stand-in for expo-notifications. The desktop
 * shows notifications through the Tauri notification plugin instead (see
 * services/notifications), so these are never the real path; they only keep
 * the phone-only code importable.
 */
export const AndroidImportance = { DEFAULT: 3, HIGH: 4 } as const;
export const SchedulableTriggerInputTypes = { DATE: "date" } as const;

export function setNotificationHandler(): void {}
export async function setNotificationChannelAsync(): Promise<null> { return null; }
export async function getPermissionsAsync(): Promise<{ status: "undetermined"; granted: false }> {
  return { status: "undetermined", granted: false };
}
export async function requestPermissionsAsync(): Promise<{ status: "denied"; granted: false }> {
  return { status: "denied", granted: false };
}
export async function scheduleNotificationAsync(): Promise<string> { return ""; }
export async function cancelScheduledNotificationAsync(): Promise<void> {}
export async function dismissNotificationAsync(): Promise<void> {}
export async function getAllScheduledNotificationsAsync(): Promise<Array<{ identifier: string }>> { return []; }
export async function getExpoPushTokenAsync(): Promise<{ data: string }> {
  throw new Error("Push notifications are phone-only");
}
export function addNotificationResponseReceivedListener(): { remove: () => void } { return { remove: () => undefined }; }
export async function getLastNotificationResponseAsync(): Promise<null> { return null; }
