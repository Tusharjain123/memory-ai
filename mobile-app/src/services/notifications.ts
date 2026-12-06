import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { desktopInvoke, isDesktop } from "../platform/desktop";

/**
 * One notification API for the phone (expo-notifications: scheduled by the
 * OS, so they fire with the app closed) and the desktop (Tauri notification
 * plugin: shown now; services/reminders times them while Reweave runs).
 */
export type NotificationChannel = "reminders" | "updates" | "meetings" | "recording";
export type NotificationContent = {
  title: string;
  body: string;
  channel: NotificationChannel;
  /** In-app route opened when the notification is tapped (phone). */
  route?: string;
  /** Lets a later call replace or dismiss this notification. */
  id?: string;
};
export type NotificationPermission = "granted" | "denied" | "undetermined";

const CHANNELS: Record<NotificationChannel, string> = {
  reminders: "Promise reminders",
  updates: "Memory updates",
  meetings: "Meetings starting soon",
  recording: "Recording reminders",
};

let phoneReady: Promise<void> | null = null;

/** Phone: show notifications even while the app is open; create Android channels once. */
function preparePhone(): Promise<void> {
  phoneReady ??= (async () => {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
    if (Platform.OS === "android") {
      for (const [id, name] of Object.entries(CHANNELS)) {
        await Notifications.setNotificationChannelAsync(id, { name, importance: Notifications.AndroidImportance.HIGH });
      }
    }
  })().catch(() => {
    phoneReady = null;
  });
  return phoneReady;
}

/** Call at startup: notifications that arrive while the app is open are shown, and Android channels exist. */
export function prepareNotifications(): void {
  if (!isDesktop()) void preparePhone();
}

export async function getNotificationPermission(): Promise<NotificationPermission> {
  if (isDesktop()) {
    const granted = await desktopInvoke<boolean | null>("plugin:notification|is_permission_granted").catch(() => null);
    return granted === true ? "granted" : granted === false ? "denied" : "undetermined";
  }
  const { status } = await Notifications.getPermissionsAsync();
  return status === "granted" ? "granted" : status === "denied" ? "denied" : "undetermined";
}

/** Asks the system if needed. True when notifications may be shown. */
export async function requestNotificationPermission(): Promise<boolean> {
  if (isDesktop()) {
    if ((await getNotificationPermission()) === "granted") return true;
    const result = await desktopInvoke<string>("plugin:notification|request_permission").catch(() => "denied");
    return result === "granted";
  }
  await preparePhone();
  const current = await Notifications.getPermissionsAsync();
  if (current.status === "granted") return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).status === "granted";
}

/** Shows a notification now (no-op without permission). */
export async function showNotification(content: NotificationContent): Promise<void> {
  if ((await getNotificationPermission()) !== "granted") return;
  if (isDesktop()) {
    await desktopInvoke("plugin:notification|notify", { options: { title: content.title, body: content.body } }).catch(() => undefined);
    return;
  }
  await preparePhone();
  await Notifications.scheduleNotificationAsync({
    ...(content.id ? { identifier: content.id } : {}),
    content: { title: content.title, body: content.body, data: { route: content.route ?? null } },
    trigger: Platform.OS === "android" ? { channelId: content.channel } : null,
  });
}

/** Phone: removes a shown notification from the tray (e.g. once it no longer applies). */
export async function dismissNotification(id: string): Promise<void> {
  if (isDesktop()) return;
  await Notifications.dismissNotificationAsync(id).catch(() => undefined);
}

/**
 * Phone only: schedules (or replaces) a notification at a time. The desktop
 * can't schedule ahead; services/reminders shows those when they come due.
 */
export async function scheduleNotification(id: string, at: Date, content: NotificationContent): Promise<void> {
  if (isDesktop() || at.getTime() <= Date.now()) return;
  await preparePhone();
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: { title: content.title, body: content.body, data: { route: content.route ?? null } },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: at,
      ...(Platform.OS === "android" ? { channelId: content.channel } : {}),
    },
  });
}

/** Phone only: ids of scheduled notifications that start with a prefix. */
export async function listScheduledIds(prefix: string): Promise<string[]> {
  if (isDesktop()) return [];
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  return scheduled.map((item) => item.identifier).filter((id) => id.startsWith(prefix));
}

export async function cancelScheduledNotification(id: string): Promise<void> {
  if (isDesktop()) return;
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
}

/** Phone: opens the notification's route when tapped (including the tap that launched the app). */
export function onNotificationOpened(open: (route: string) => void): () => void {
  if (isDesktop()) return () => undefined;
  const handle = (response: Notifications.NotificationResponse | null) => {
    const route = response?.notification.request.content.data?.route;
    if (typeof route === "string" && route.startsWith("/")) open(route);
  };
  void Notifications.getLastNotificationResponseAsync().then(handle).catch(() => undefined);
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}
