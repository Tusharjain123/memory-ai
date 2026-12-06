import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

/** Which notifications this device shows. Kept on the device; push-related ones are also sent with the push token. */
export type NotificationPrefs = {
  reminders: boolean;
  memoryReady: boolean;
  reviewItems: boolean;
  meetingSoon: boolean;
  /** Phone: ask "Is the meeting over?" when an in-person recording goes quiet. Never stops it. */
  quietRecording: boolean;
  /** Minutes before a calendar meeting starts. */
  meetingLeadMin: 2 | 5 | 10;
};

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  reminders: true,
  memoryReady: true,
  reviewItems: true,
  meetingSoon: true,
  quietRecording: true,
  meetingLeadMin: 5,
};

const KEY = "memory-ai.notification-prefs.v1";

/** Unknown or missing fields fall back to the defaults (older or hand-edited values). */
export function parsePrefs(raw: string | null): NotificationPrefs {
  let stored: Partial<Record<keyof NotificationPrefs, unknown>> = {};
  try {
    stored = raw ? (JSON.parse(raw) as typeof stored) : {};
  } catch {
    stored = {};
  }
  const flag = (key: Exclude<keyof NotificationPrefs, "meetingLeadMin">) =>
    typeof stored[key] === "boolean" ? (stored[key] as boolean) : DEFAULT_NOTIFICATION_PREFS[key];
  const lead = stored.meetingLeadMin;
  return {
    reminders: flag("reminders"),
    memoryReady: flag("memoryReady"),
    reviewItems: flag("reviewItems"),
    meetingSoon: flag("meetingSoon"),
    quietRecording: flag("quietRecording"),
    meetingLeadMin: lead === 2 || lead === 5 || lead === 10 ? lead : DEFAULT_NOTIFICATION_PREFS.meetingLeadMin,
  };
}

type PrefsState = {
  prefs: NotificationPrefs;
  hydrated: boolean;
  hydrate: () => Promise<NotificationPrefs>;
  update: (patch: Partial<NotificationPrefs>) => Promise<NotificationPrefs>;
};

export const useNotificationPrefs = create<PrefsState>((set, get) => ({
  prefs: DEFAULT_NOTIFICATION_PREFS,
  hydrated: false,
  hydrate: async () => {
    const prefs = parsePrefs(await SecureStore.getItemAsync(KEY).catch(() => null));
    set({ prefs, hydrated: true });
    return prefs;
  },
  update: async (patch) => {
    const prefs = { ...get().prefs, ...patch };
    set({ prefs });
    await SecureStore.setItemAsync(KEY, JSON.stringify(prefs)).catch(() => undefined);
    return prefs;
  },
}));
