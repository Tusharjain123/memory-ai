import { router } from "expo-router";
import { AppState } from "react-native";
import { onCommitmentsChanged } from "../db/commitments";
import { onConversationSaved } from "../db/conversations";
import { isDesktop } from "../platform/desktop";
import { useAuthStore } from "../store/useAuthStore";
import { useNotificationPrefs } from "../store/useNotificationPrefs";
import { scheduleMemorySync, onMemoriesSynced } from "./memorySync";
import { onNotificationOpened } from "./notifications";
import { isPushActive, registerPush, unregisterPush } from "./pushRegistration";
import { notifyMemoryReady, setSkipLocalMemoryReady, startDesktopReminderLoop, syncReminders } from "./reminders";

/**
 * App-wide notification wiring (call once from the root layout):
 * - promise edits sync to other devices and re-plan reminders
 * - reminders are re-planned on launch, on resume and after a sync pull
 * - the desktop checks every 30 s for due reminders and meeting alerts
 * - "memory ready" when a recording finishes while you're elsewhere
 * - phone push registered while signed in; taps open the right screen
 */
export function bindNotifications(): () => void {
  const unbinds: Array<() => void> = [];
  setSkipLocalMemoryReady(() => !isDesktop() && isPushActive());

  void useNotificationPrefs.getState().hydrate().then(() => syncReminders());

  unbinds.push(onCommitmentsChanged(() => {
    scheduleMemorySync();
    void syncReminders();
  }));
  unbinds.push(onMemoriesSynced(() => void syncReminders()));
  unbinds.push(onConversationSaved((conversationId) => void notifyMemoryReady(conversationId).catch(() => undefined)));

  const appState = AppState.addEventListener("change", (state) => { if (state === "active") void syncReminders(); });
  unbinds.push(() => appState.remove());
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
