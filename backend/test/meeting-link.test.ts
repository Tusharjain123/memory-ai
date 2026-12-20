import { describe, expect, it } from "vitest";
import { findMeetingLink } from "../src/google/google-calendar.service.js";
import { resolveManualMeeting } from "../src/meetings/meeting-resolver.js";
import { findMeetingLinkInText, meetingPlatformOf, parseMeetingUrl } from "../src/meetings/meeting-link.js";

const TID = "72f988bf-86f1-41af-91ab-2d7cd011db47";
const OID = "4d3f1a2b-1111-4222-8333-444455556666";
const THREAD = "19:meeting_ZmQ5NjE2YjQtOTk4Ny00@thread.v2";
/** How Outlook writes a meetup-join link: path and context JSON percent-encoded. */
const ENCODED = `https://teams.microsoft.com/l/meetup-join/19%3ameeting_ZmQ5NjE2YjQtOTk4Ny00%40thread.v2/0?context=%7b%22Tid%22%3a%22${TID}%22%2c%22Oid%22%3a%22${OID}%22%7d`;
const CANONICAL = `https://teams.microsoft.com/l/meetup-join/${encodeURIComponent(THREAD)}/0?context=${encodeURIComponent(JSON.stringify({ Tid: TID, Oid: OID }))}`;

describe("parseMeetingUrl", () => {
  it("keeps Google Meet links as before", () => {
    expect(parseMeetingUrl("https://meet.google.com/ABC-defg-hij?authuser=0")).toEqual({
      platform: "google_meet",
      id: "abc-defg-hij",
      url: "https://meet.google.com/abc-defg-hij",
    });
  });

  it("reads encoded and decoded Teams meetup-join links into one canonical form", () => {
    const encoded = parseMeetingUrl(ENCODED);
    expect(encoded).toMatchObject({ platform: "teams", url: CANONICAL });
    const decoded = parseMeetingUrl(`https://teams.microsoft.com/l/meetup-join/${THREAD}/0?context={"Tid":"${TID}","Oid":"${OID}"}`);
    expect(decoded).toEqual(encoded);
    // Launcher / v2 wrappers around the same meeting resolve to the same id.
    expect(parseMeetingUrl(`https://teams.microsoft.com/v2/?meetingjoin=true#/l/meetup-join/${THREAD}/0?context={"Tid":"${TID}","Oid":"${OID}"}`)?.id).toBe(encoded?.id);
  });

  it("reads short /meet/<id>?p= links on teams.microsoft.com and teams.live.com", () => {
    expect(parseMeetingUrl("https://teams.microsoft.com/meet/2345678901234?p=AbCdEf12")).toMatchObject({
      platform: "teams",
      url: "https://teams.microsoft.com/meet/2345678901234?p=AbCdEf12",
    });
    expect(parseMeetingUrl("https://teams.live.com/meet/9876543210123?p=xyz&anon=true")?.url).toBe(
      "https://teams.live.com/meet/9876543210123?p=xyz",
    );
    // Without the passcode the bot can't get in.
    expect(parseMeetingUrl("https://teams.live.com/meet/9876543210123")).toBeNull();
  });

  it("unwraps Outlook SafeLinks and Google's redirector", () => {
    const safe = `https://nam12.safelinks.protection.outlook.com/?url=${encodeURIComponent(ENCODED)}&data=05%7C02&reserved=0`;
    expect(parseMeetingUrl(safe)?.url).toBe(CANONICAL);
    const google = `https://www.google.com/url?q=${encodeURIComponent("https://teams.live.com/meet/9876543210123?p=xyz")}&sa=D`;
    expect(parseMeetingUrl(google)?.url).toBe("https://teams.live.com/meet/9876543210123?p=xyz");
  });

  it("refuses lookalikes, plain http, other platforms and malformed ids", () => {
    expect(parseMeetingUrl("https://evil.example/teams.microsoft.com/meet/2345678901234?p=x")).toBeNull();
    expect(parseMeetingUrl("https://teams.microsoft.com.evil.example/meet/2345678901234?p=x")).toBeNull();
    expect(parseMeetingUrl("http://teams.microsoft.com/meet/2345678901234?p=x")).toBeNull();
    expect(parseMeetingUrl("https://user@teams.microsoft.com/meet/2345678901234?p=x")).toBeNull();
    expect(parseMeetingUrl("https://zoom.us/j/123456789")).toBeNull();
    expect(parseMeetingUrl(`https://teams.microsoft.com/l/meetup-join/${THREAD}/0?context={"Tid":"nope","Oid":"${OID}"}`)).toBeNull();
    expect(parseMeetingUrl("https://teams.microsoft.com/l/meetup-join/javascript:alert(1)/0?context={}")).toBeNull();
    expect(parseMeetingUrl("")).toBeNull();
  });

  it("reports the platform of a stored link", () => {
    expect(meetingPlatformOf("https://meet.google.com/abc-defg-hij")).toBe("google_meet");
    expect(meetingPlatformOf(CANONICAL)).toBe("teams");
    expect(meetingPlatformOf(null)).toBeNull();
  });
});

describe("meeting links in calendar events", () => {
  it("finds a Teams link hidden behind an invite's anchor", () => {
    const description = `<div>Microsoft Teams meeting</div><a href="${ENCODED.replace(/&/g, "&amp;")}">Join the meeting now</a><div>Meeting ID: 234 567</div>`;
    expect(findMeetingLinkInText(description)?.url).toBe(CANONICAL);
    expect(findMeetingLink({ description })?.platform).toBe("teams");
  });

  it("reads Teams links from plain-text bodies, locations and add-on entry points", () => {
    expect(findMeetingLink({ description: "Join: <https://teams.live.com/meet/9876543210123?p=xyz>" })?.url).toBe(
      "https://teams.live.com/meet/9876543210123?p=xyz",
    );
    expect(findMeetingLink({ location: "Microsoft Teams Meeting; https://teams.microsoft.com/meet/2345678901234?p=Ab1" })?.platform).toBe("teams");
    expect(
      findMeetingLink({ conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://teams.microsoft.com/meet/2345678901234?p=Ab1" }] } })?.url,
    ).toBe("https://teams.microsoft.com/meet/2345678901234?p=Ab1");
  });

  it("prefers the event's own Google Meet over a Teams link in the text", () => {
    expect(
      findMeetingLink({ hangoutLink: "https://meet.google.com/abc-defg-hij", description: "https://teams.live.com/meet/9876543210123?p=xyz" }),
    ).toMatchObject({ platform: "google_meet", id: "abc-defg-hij" });
    expect(findMeetingLink({ description: "Dial in, no video" })).toBeNull();
  });
});

describe("manual Teams meetings", () => {
  it("records a pasted Teams link with its own occurrence key and title", () => {
    const meeting = resolveManualMeeting({ kind: "manual", meetingUrl: ENCODED, startAt: "2026-12-21T10:00:30Z" });
    expect(meeting.meetingUrl).toBe(CANONICAL);
    expect(meeting.title).toBe("Teams meeting");
    expect(meeting.occurrenceKey).toMatch(/^manual:teams:[0-9a-f]{16}:2026-12-21T10:00$/);
  });
});
