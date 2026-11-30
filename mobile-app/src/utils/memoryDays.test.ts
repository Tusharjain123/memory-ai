import { describe, expect, it } from "vitest";
import { dayLabel, groupByDay } from "./memoryDays";

const now = new Date(2026, 10, 29, 15, 0);
const at = (d: number, h: number) => new Date(2026, 10, d, h, 5).toISOString();

describe("dayLabel", () => {
  it("names recent days and dates the rest", () => {
    expect(dayLabel(at(29, 9), now)).toBe("Today");
    expect(dayLabel(at(28, 23), now)).toBe("Yesterday");
    expect(dayLabel(at(26, 10), now)).toMatch(/26/);
    expect(dayLabel(new Date(2025, 0, 3).toISOString(), now)).toMatch(/2025/);
  });
});

describe("groupByDay", () => {
  it("keeps order and starts a new section each day", () => {
    const items = [{ recordedAt: at(29, 14) }, { recordedAt: at(29, 9) }, { recordedAt: at(28, 20) }, { recordedAt: at(26, 8) }];
    const sections = groupByDay(items, now);
    expect(sections.map((s) => [s.title.slice(0, 9), s.data.length])).toEqual([["Today", 2], ["Yesterday", 1], [sections[2]!.title.slice(0, 9), 1]]);
  });
});
