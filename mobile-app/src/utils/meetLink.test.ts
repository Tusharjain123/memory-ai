import { describe, expect, it } from "vitest";
import { meetingPlatformOf, parseMeetLink, parseMeetingLink } from "./meetLink";

describe("parseMeetLink", () => {
  it("accepts full links, links without https, with query strings, and bare codes", () => {
    const want = { code: "abc-defg-hij", url: "https://meet.google.com/abc-defg-hij" };
    expect(parseMeetLink("https://meet.google.com/abc-defg-hij")).toEqual(want);
    expect(parseMeetLink("  meet.google.com/ABC-DEFG-HIJ?authuser=1 ")).toEqual(want);
    expect(parseMeetLink("Join: https://meet.google.com/abc-defg-hij#x")).toEqual(want);
    expect(parseMeetLink("abc-defg-hij")).toEqual(want);
  });

  it("rejects anything that isn't a Meet link", () => {
    expect(parseMeetLink("")).toBeNull();
    expect(parseMeetLink("https://zoom.us/j/123")).toBeNull();
    expect(parseMeetLink("https://evil.example/meet.google.com/abc-defg-hij")).toBeNull();
    expect(parseMeetLink("meet.google.com/abc-defg-hijk")).toBeNull();
    expect(parseMeetLink("hello abc-defg-hij")).toBeNull();
  });
});

describe("parseMeetingLink", () => {
  const teams = "https://teams.microsoft.com/l/meetup-join/19%3ameeting_ZmQ5%40thread.v2/0?context=%7b%22Tid%22%3a%22t%22%2c%22Oid%22%3a%22o%22%7d";

  it("accepts Meet and Teams links, with or without https or surrounding text", () => {
    expect(parseMeetingLink("abc-defg-hij")).toEqual({ platform: "google_meet", url: "https://meet.google.com/abc-defg-hij" });
    expect(parseMeetingLink(teams)).toEqual({ platform: "teams", url: teams });
    expect(parseMeetingLink("teams.live.com/meet/9876543210123?p=xyz")).toEqual({
      platform: "teams",
      url: "https://teams.live.com/meet/9876543210123?p=xyz",
    });
    expect(parseMeetingLink("Join: <https://teams.microsoft.com/meet/2345678901234?p=Ab1>")?.url).toBe(
      "https://teams.microsoft.com/meet/2345678901234?p=Ab1",
    );
    const safe = `https://nam12.safelinks.protection.outlook.com/?url=${encodeURIComponent(teams)}&data=x`;
    expect(parseMeetingLink(safe)?.platform).toBe("teams");
  });

  it("rejects other platforms, lookalikes and Teams links the bot can't join", () => {
    expect(parseMeetingLink("https://zoom.us/j/123")).toBeNull();
    expect(parseMeetingLink("https://evil.example/teams.microsoft.com/meet/2345678901234?p=x")).toBeNull();
    expect(parseMeetingLink("https://teams.live.com/meet/9876543210123")).toBeNull();
    expect(parseMeetingLink("https://teams.microsoft.com/v2/")).toBeNull();
    expect(parseMeetingLink(`https://nam12.safelinks.protection.outlook.com/?url=${encodeURIComponent("https://evil.example/meet/2345678901234?p=x")}`)).toBeNull();
  });

  it("labels stored links by platform", () => {
    expect(meetingPlatformOf("https://meet.google.com/abc-defg-hij")).toBe("google_meet");
    expect(meetingPlatformOf(teams)).toBe("teams");
    expect(meetingPlatformOf(null)).toBeNull();
  });
});
