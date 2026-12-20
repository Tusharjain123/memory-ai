import type { ReminderRecord } from "../db/commitments";

/** A reminder due longer ago than this is "missed": marked shown, not shown (e.g. the app was closed for days). */
export const MISSED_AFTER_MS = 15 * 60_000;

export const reminderId = (commitmentId: string) => `reminder:${commitmentId}`;
export const meetingAlertId = (eventId: string) => `meeting:${eventId}`;

export function reminderContent(reminder: Pick<ReminderRecord, "text" | "personName" | "direction" | "conversationId">) {
  const owedByMe = reminder.direction === "i_owe" || reminder.direction === "mutual";
  const who = reminder.personName ? (owedByMe ? `You promised ${reminder.personName}` : `${reminder.personName} promised you`) : "Promise";
  return {
    title: `Reminder: ${reminder.text}`,
    body: `${who} · tap to open`,
    channel: "reminders" as const,
    route: `/conversation/${reminder.conversationId}`,
  };
}

/**
 * What to do with each reminder right now:
 * - schedule: in the future (the phone hands these to the OS)
 * - show: just came due and not shown on this device yet (the desktop shows these)
 * - skip: due long ago and never shown; mark shown quietly instead of a stale alert
 */
export function planReminders(reminders: ReminderRecord[], now: number) {
  const schedule: ReminderRecord[] = [];
  const show: ReminderRecord[] = [];
  const skip: ReminderRecord[] = [];
  for (const reminder of reminders) {
    const at = Date.parse(reminder.remindAt);
    if (Number.isNaN(at)) continue;
    if (at > now) schedule.push(reminder);
    else if (reminder.remindedAt) continue;
    else if (now - at <= MISSED_AFTER_MS) show.push(reminder);
    else skip.push(reminder);
  }
  return { schedule, show, skip };
}

export type UpcomingMeeting = { eventId: string; title: string; start: string; meetCode?: string | null; meetingUrl?: string | null };

/** Meetings in the next day whose alert time (start minus lead) hasn't passed. */
export function planMeetingAlerts(meetings: UpcomingMeeting[], leadMin: number, now: number) {
  const horizon = now + 24 * 60 * 60_000;
  return meetings
    .map((meeting) => ({ meeting, at: Date.parse(meeting.start) - leadMin * 60_000 }))
    .filter(({ meeting, at }) => !Number.isNaN(at) && Date.parse(meeting.start) > now && Date.parse(meeting.start) <= horizon && at > now - 60_000);
}

export function meetingContent(meeting: UpcomingMeeting, leadMin: number) {
  return {
    title: `${meeting.title} starts in ${leadMin} min`,
    body: meeting.meetCode || meeting.meetingUrl ? "Tap to join, send the bot or record" : "Tap to open and record",
    channel: "meetings" as const,
    route: `/meeting/${encodeURIComponent(meeting.eventId)}`,
  };
}

/** "Ready: Standup · 3 items to review" (review count only when wanted). */
/** Titles that mean "no title" (the AI says "Unknown" when it can't name a recording). */
const NO_TITLE = new Set(["", "unknown", "untitled", "untitled memory", "untitled conversation", "n/a", "none", "null"]);

/** "Ready: <title>" when the memory has a real title, otherwise just "Memory ready". */
export function memoryReadyTitle(title: string | null | undefined): string {
  const clean = (title ?? "").trim();
  return NO_TITLE.has(clean.toLowerCase()) ? "Memory ready" : `Ready: ${clean}`;
}

export function memoryReadyContent(title: string | null | undefined, pendingReview: number, includeReview: boolean, conversationId: string) {
  const review = includeReview && pendingReview > 0 ? ` · ${pendingReview} item${pendingReview === 1 ? "" : "s"} to review` : "";
  return {
    title: memoryReadyTitle(title),
    body: `Your memory is ready${review}.`,
    channel: "updates" as const,
    route: `/conversation/${conversationId}`,
  };
}
