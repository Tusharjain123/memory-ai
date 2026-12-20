import { describe, expect, it, vi } from "vitest";

vi.mock("./apiFetch", () => ({ authorizedFetch: vi.fn(), readApiError: vi.fn() }));
const { botPhase, meetCode, meetingChip, visibleBotSessions } = await import("./botSessions");

const session = (capture: string, processing = "not_started", patch: Record<string, unknown> = {}) => ({
  id: "s1",
  method: "bot" as const,
  title: "Weekly sync",
  meetingUrl: "https://meet.google.com/abc-defg-hij",
  capture: { state: capture, error: null },
  processing: { state: processing, error: null },
  updatedAt: new Date().toISOString(),
  ...patch,
});

describe("botPhase", () => {
  it("names each stage in plain words", () => {
    expect(botPhase(session("dispatching"), false)).toBe("joining");
    expect(botPhase(session("waiting_admission"), false)).toBe("waiting");
    expect(botPhase(session("recording"), false)).toBe("recording");
    expect(botPhase(session("recording"), true)).toBe("paused");
    expect(botPhase(session("stopping"), false)).toBe("leaving");
    expect(botPhase(session("captured", "processing"), false)).toBe("processing");
    expect(botPhase(session("captured", "complete"), false)).toBe("done");
    expect(botPhase(session("failed"), false)).toBe("failed");
  });
});

describe("visibleBotSessions", () => {
  it("shows live bots and recent ones, never desktop recordings or old bots", () => {
    const now = Date.now();
    const list = [
      session("recording"),
      session("captured", "complete", { id: "recent", updatedAt: new Date(now - 10 * 60_000).toISOString() }),
      session("captured", "complete", { id: "old", updatedAt: new Date(now - 2 * 60 * 60_000).toISOString() }),
      session("recording", "not_started", { id: "desk", method: "desktop" }),
    ];
    expect(visibleBotSessions(list, now).map((s) => s.id)).toEqual(["s1", "recent"]);
  });
});

describe("meetCode", () => {
  it("pulls the code out of a Meet link", () => {
    expect(meetCode("https://meet.google.com/rsn-bujh-bsh?authuser=0")).toBe("rsn-bujh-bsh");
    expect(meetCode("https://zoom.us/j/123")).toBeNull();
    expect(meetCode(null)).toBeNull();
  });
});

describe("meetingChip", () => {
  it("shows the Meet code, or Teams for a Teams link", () => {
    expect(meetingChip("https://meet.google.com/rsn-bujh-bsh")).toBe("rsn-bujh-bsh");
    expect(meetingChip("https://teams.live.com/meet/9876543210123?p=xyz")).toBe("Teams");
    expect(meetingChip(null)).toBeNull();
  });
});
