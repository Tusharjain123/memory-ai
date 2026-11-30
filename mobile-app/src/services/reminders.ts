import { AppState } from "react-native";
import { listReminders, markReminderShown } from "../db/commitments";
import { getDatabase } from "../db/database";
import { isDesktop } from "../platform/desktop";
import { useNotificationPrefs } from "../store/useNotificationPrefs";
import {
  cancelScheduledNotification,
  listScheduledIds,
  scheduleNotification,
  showNotification,
} from "./notifications";
import {
  meetingAlertId,
  meetingContent,
  memoryReadyContent,
  planMeetingAlerts,
  planReminders,
  reminderContent,
  reminderId,
  type UpcomingMeeting,
} from "./reminderPlan";

const DESKTOP_TICK_MS = 30_000;

let running: Promise<void> | null = null;
let again = false;

/**
 * Brings this device's reminders in line with the database: the phone hands
 * future ones to the OS (and drops ones no longer wanted); the desktop shows
 * the ones that just came due. Safe to call often; calls are coalesced.
 */
export function syncReminders(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await reconcile();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}

async function reconcile(): Promise<void> {
  const { prefs } = useNotificationPrefs.getState();
  const reminders = prefs.reminders ? await listReminders() : [];
  const now = Date.now();
  const plan = planReminders(reminders, now);

  if (!isDesktop()) {
    const wanted = new Set(plan.schedule.map((reminder) => reminderId(reminder.id)));
    for (const id of await listScheduledIds("reminder:")) if (!wanted.has(id)) await cancelScheduledNotification(id);
    for (const reminder of plan.schedule) {
      await scheduleNotification(reminderId(reminder.id), new Date(reminder.remindAt), reminderContent(reminder)).catch(() => undefined);
    }
    // The OS already showed scheduled ones; just remember they're done on this device.
    for (const reminder of [...plan.show, ...plan.skip]) await markReminderShown(reminder.id);
    return;
  }

  for (const reminder of plan.show) {
    await showNotification(reminderContent(reminder));
    await markReminderShown(reminder.id);
  }
  for (const reminder of plan.skip) await markReminderShown(reminder.id);
}

let desktopMeetings: UpcomingMeeting[] = [];
const shownMeetingAlerts = new Set<string>();

/** Calendar meetings this device knows about; schedules "starting soon" alerts for the next day. */
export async function scheduleMeetingAlerts(meetings: UpcomingMeeting[]): Promise<void> {
  const { prefs } = useNotificationPrefs.getState();
  const planned = prefs.meetingSoon ? planMeetingAlerts(meetings, prefs.meetingLeadMin, Date.now()) : [];
  if (isDesktop()) {
    desktopMeetings = planned.map(({ meeting }) => meeting);
    return;
  }
  const wanted = new Set(planned.map(({ meeting }) => meetingAlertId(meeting.eventId)));
  for (const id of await listScheduledIds("meeting:")) if (!wanted.has(id)) await cancelScheduledNotification(id);
  for (const { meeting, at } of planned) {
    await scheduleNotification(meetingAlertId(meeting.eventId), new Date(Math.max(at, Date.now() + 1_000)), meetingContent(meeting, prefs.meetingLeadMin))
      .catch(() => undefined);
  }
}

async function showDueMeetingAlerts(): Promise<void> {
  const { prefs } = useNotificationPrefs.getState();
  if (!prefs.meetingSoon) return;
  for (const { meeting, at } of planMeetingAlerts(desktopMeetings, prefs.meetingLeadMin, Date.now() - 60_000)) {
    const key = `${meeting.eventId}@${meeting.start}`;
    if (at > Date.now() || shownMeetingAlerts.has(key)) continue;
    shownMeetingAlerts.add(key);
    await showNotification(meetingContent(meeting, prefs.meetingLeadMin));
  }
}

/** Desktop: checks every 30 s while Reweave runs (it stays in the menu bar). Returns a stop function. */
export function startDesktopReminderLoop(): () => void {
  if (!isDesktop()) return () => undefined;
  const tick = () => {
    void syncReminders();
    void showDueMeetingAlerts();
  };
  tick();
  const timer = setInterval(tick, DESKTOP_TICK_MS);
  return () => clearInterval(timer);
}

let skipLocalMemoryReady = () => false;

/** The phone sets this when server push is active, so "memory ready" isn't shown twice. */
export function setSkipLocalMemoryReady(check: () => boolean): void {
  skipLocalMemoryReady = check;
}

function appInFront(): boolean {
  if (isDesktop()) return typeof document !== "undefined" && document.visibilityState === "visible" && document.hasFocus();
  return AppState.currentState === "active";
}

/**
 * "Ready: <title> · N items to review" for a memory that just finished,
 * unless the app is in front (you can see it) or push already covers it.
 */
export async function notifyMemoryReady(conversationId: string): Promise<void> {
  const { prefs } = useNotificationPrefs.getState();
  if (!prefs.memoryReady || appInFront() || skipLocalMemoryReady()) return;
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ title: string | null; pending: number | null }>(
    `SELECT c.title, r.pending_count pending FROM conversations c
     LEFT JOIN memory_reviews r ON r.conversation_id=c.id AND r.completed_at IS NULL
     WHERE c.id=?`,
    conversationId,
  );
  if (!row) return;
  await showNotification(memoryReadyContent(row.title, row.pending ?? 0, prefs.reviewItems, conversationId));
}
