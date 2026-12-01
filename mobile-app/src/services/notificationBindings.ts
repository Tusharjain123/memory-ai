import { router } from "expo-router";
import { AppState } from "react-native";
import { onCommitmentsChanged } from "../db/commitments";
import { onConversationSaved } from "../db/conversations";
import { isDesktop } from "../platform/desktop";
import { useAuthStore } from "../store/useAuthStore";
import { useNotificationPrefs } from "../store/useNotificationPrefs";
import { scheduleMemorySync, onMemoriesSynced } from "./memorySync";
import { refreshMeetingAlerts } from "./googleWorkspace";
import { onNotificationOpened, prepareNotifications } from "./notifications";
import { isPushActive, registerPush, unregisterPush } from "./pushRegistration";
import { notifyMemoryReady, setSkipLocalMemoryReady, startDesktopReminderLoop, syncReminders } from "./reminders";

/**
 * App-wide notification wiring (call once from the root layout):
 * - promise edits sync to other devices and re-plan reminders
 * - reminders are re-planned on launch, on resume and after a sync pull
 * - the desktop checks every 30 s for due reminders and meeting alerts
 * - "meeting starting soon" alerts are re-planned on launch, resume and calendar
 *   connect (and every 10 min on desktop), not only when Today/Calendar load
 * - "memory ready" when a recording finishes while you're elsewhere
 * - phone push registered while signed in; taps open the right screen
 */
const MEETING_REFRESH_DESKTOP_MS = 10 * 60_000;

export function bindNotifications(): () => void {
  const unbinds: Array<() => void> = [];
  prepareNotifications();
  setSkipLocalMemoryReady(() => !isDesktop() && isPushActive());

  void useNotificationPrefs.getState().hydrate().then(() => syncReminders());

  unbinds.push(onCommitmentsChanged(() => {
    scheduleMemorySync();
    void syncReminders();
  }));
  unbinds.push(onMemoriesSynced(() => void syncReminders()));
  unbinds.push(onConversationSaved((conversationId) => void notifyMemoryReady(conversationId).catch(() => undefined)));

  const appState = AppState.addEventListener("change", (state) => {
    if (state !== "active") return;
    void syncReminders();
    void refreshMeetingAlerts();
  });
  unbinds.push(() => appState.remove());

  // Meeting alerts must not depend on opening Today or Calendar: plan them as
  // soon as the calendar is known to be connected, and keep them fresh on desktop
  // (it stays running in the menu bar and only alerts while open).
  unbinds.push(useAuthStore.subscribe((state, previous) => {
    if (state.calendarStatus === "connected" && previous.calendarStatus !== "connected") void refreshMeetingAlerts(true);
  }));
  void refreshMeetingAlerts();
  if (isDesktop()) {
    const timer = setInterval(() => void refreshMeetingAlerts(), MEETING_REFRESH_DESKTOP_MS);
    unbinds.push(() => clearInterval(timer));
  }
  unbinds.push(startDesktopReminderLoop());
  unbinds.push(onNotificationOpened((route) => router.push(route as never)));

  // Push follows the account and the "memory ready" toggles.
  const refreshPush = () => {
    const signedIn = useAuthStore.getState().status === "signedIn";
    const { prefs, hydrated } = useNotificationPrefs.getState();
    if (!hydrated || isDesktop()) return;
    if (signedIn && (prefs.memoryReady || prefs.reviewItems)) void registerPush(prefs);
    else void unregisterPush();
  };
  unbinds.push(useAuthStore.subscribe((state, previous) => { if (state.status !== previous.status) refreshPush(); }));
  unbinds.push(useNotificationPrefs.subscribe((state, previous) => {
    if (state.prefs !== previous.prefs || state.hydrated !== previous.hydrated) {
      refreshPush();
      void syncReminders();
    }
  }));

  return () => { for (const unbind of unbinds) unbind(); };
}
