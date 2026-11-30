import { describe, expect, it } from "vitest";
import { formatReminder, parseClock, reminderAt, reminderDays, reminderPresets } from "./reminderTime";

describe("reminderPresets", () => {
  it("offers later today, this evening, tomorrow and next Monday on a weekday morning", () => {
    const now = new Date(2026, 11, 2, 9, 10); // Wed 2 Dec, 09:10
    const presets = reminderPresets(now);
    expect(presets.map((preset) => preset.key)).toEqual(["later", "evening", "tomorrow", "monday"]);
    expect(presets[0]!.at).toEqual(new Date(2026, 11, 2, 12, 15));
    expect(presets[1]!.at).toEqual(new Date(2026, 11, 2, 18, 0));
    expect(presets[2]!.at).toEqual(new Date(2026, 11, 3, 9, 0));
    expect(presets[3]!.at).toEqual(new Date(2026, 11, 7, 9, 0));
  });

  it("drops today's options late in the evening and skips to the following Monday on a Monday", () => {
    const lateMonday = new Date(2026, 11, 7, 22, 30);
    const presets = reminderPresets(lateMonday);
    expect(presets.map((preset) => preset.key)).toEqual(["tomorrow", "monday"]);
    expect(presets[1]!.at).toEqual(new Date(2026, 11, 14, 9, 0));
  });
});

describe("picking a time", () => {
  it("parses common ways of typing a time", () => {
    expect(parseClock("9:30")).toEqual({ hours: 9, minutes: 30 });
    expect(parseClock("0930")).toEqual({ hours: 9, minutes: 30 });
    expect(parseClock("18")).toEqual({ hours: 18, minutes: 0 });
    expect(parseClock("6 pm")).toEqual({ hours: 18, minutes: 0 });
    expect(parseClock("12am")).toEqual({ hours: 0, minutes: 0 });
    expect(parseClock("25:00")).toBeNull();
    expect(parseClock("9:75")).toBeNull();
    expect(parseClock("soon")).toBeNull();
  });

  it("builds the date from a day offset and time", () => {
    const now = new Date(2026, 11, 31, 10, 0);
    expect(reminderAt(1, 9, 30, now)).toEqual(new Date(2027, 0, 1, 9, 30));
    expect(reminderDays(now)).toHaveLength(14);
    expect(reminderDays(now).slice(0, 2).map((day) => day.label)).toEqual(["Today", "Tomorrow"]);
  });

  it("labels reminders relative to today", () => {
    const now = new Date(2026, 11, 2, 9, 0);
    expect(formatReminder(new Date(2026, 11, 2, 18, 0).toISOString(), now)).toMatch(/^Today /);
    expect(formatReminder(new Date(2026, 11, 3, 9, 0).toISOString(), now)).toMatch(/^Tomorrow /);
    expect(formatReminder("nope", now)).toBe("");
  });
});
