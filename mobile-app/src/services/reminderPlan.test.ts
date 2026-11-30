import { describe, expect, it } from "vitest";
import type { ReminderRecord } from "../db/commitments";
import { MISSED_AFTER_MS, memoryReadyContent, meetingContent, planMeetingAlerts, planReminders, reminderContent } from "./reminderPlan";

const now = Date.parse("2026-12-01T10:00:00.000Z");
const reminder = (id: string, remindAt: string, remindedAt: string | null = null): ReminderRecord => ({
  id, conversationId: `c-${id}`, text: `Promise ${id}`, remindAt, remindedAt, personName: "Priya", direction: "i_owe",
});

describe("planReminders", () => {
  it("schedules future reminders, shows ones that just came due, skips stale ones", () => {
    const plan = planReminders([
      reminder("future", "2026-12-01T12:00:00.000Z"),
      reminder("due", "2026-12-01T09:58:00.000Z"),
      reminder("shown", "2026-12-01T09:59:00.000Z", "2026-12-01T09:59:01.000Z"),
      reminder("stale", new Date(now - MISSED_AFTER_MS - 1).toISOString()),
      reminder("bad", "not a date"),
    ], now);
    expect(plan.schedule.map((item) => item.id)).toEqual(["future"]);
    expect(plan.show.map((item) => item.id)).toEqual(["due"]);
    expect(plan.skip.map((item) => item.id)).toEqual(["stale"]);
  });

  it("re-schedules a shown reminder whose time moved to the future", () => {
    expect(planReminders([reminder("moved", "2026-12-02T09:00:00.000Z", "2026-12-01T09:00:00.000Z")], now).schedule).toHaveLength(1);
  });
});

describe("notification text", () => {
  it("says who the promise is with and opens the memory", () => {
    expect(reminderContent(reminder("a", "2026-12-01T12:00:00.000Z"))).toEqual({
      title: "Reminder: Promise a", body: "You promised Priya · tap to open", channel: "reminders", route: "/conversation/c-a",
    });
    expect(reminderContent({ ...reminder("b", "x"), direction: "they_owe" }).body).toBe("Priya promised you · tap to open");
    expect(reminderContent({ ...reminder("c", "x"), personName: null }).body).toBe("Promise · tap to open");
  });

  it("adds the review count only when wanted", () => {
    expect(memoryReadyContent("Standup", 3, true, "c1").body).toBe("Your memory is ready · 3 items to review.");
    expect(memoryReadyContent("Standup", 1, true, "c1").body).toBe("Your memory is ready · 1 item to review.");
    expect(memoryReadyContent("Standup", 3, false, "c1").body).toBe("Your memory is ready.");
    expect(memoryReadyContent("Standup", 0, true, "c1").title).toBe("Ready: Standup");
    for (const missing of ["Unknown", "  unknown ", "", null, "Untitled memory"]) {
      expect(memoryReadyContent(missing, 0, true, "c1").title).toBe("Memory ready");
    }
  });
});

describe("planMeetingAlerts", () => {
  const meeting = (id: string, start: string) => ({ eventId: id, title: `Meeting ${id}`, start, meetCode: "abc-defg-hij" });
  it("alerts lead minutes before meetings in the next day only", () => {
    const planned = planMeetingAlerts([
      meeting("soon", "2026-12-01T10:30:00.000Z"),
      meeting("started", "2026-12-01T09:50:00.000Z"),
      meeting("tomorrow-late", "2026-12-02T11:00:00.000Z"),
    ], 5, now);
    expect(planned.map((item) => [item.meeting.eventId, new Date(item.at).toISOString()])).toEqual([["soon", "2026-12-01T10:25:00.000Z"]]);
    expect(meetingContent(meeting("soon", "x"), 5).title).toBe("Meeting soon starts in 5 min");
    expect(meetingContent(meeting("soon", "x"), 5).route).toBe("/meeting/soon");
  });
});
