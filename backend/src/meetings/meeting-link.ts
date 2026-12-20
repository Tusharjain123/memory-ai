import { createHash } from "node:crypto";
import type { MeetingPlatform } from "../contracts";

export type { MeetingPlatform };

export type MeetingLink = {
  platform: MeetingPlatform;
  /** Stable id for the meeting: the Meet code, or a short hash of the Teams meeting. */
  id: string;
  /** Canonical link: the only form a bot is ever sent to. */
  url: string;
};

const MEET = /^https:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?:[/?#].*)?$/i;
/** Commercial Teams only; the US government clouds are out of scope. */
const TEAMS_HOSTS = new Set(["teams.microsoft.com", "teams.live.com"]);
/** Same shapes Attendee accepts (bots/meeting_url_utils.py), so a link we pass is one the bot can join. */
const TEAMS_MEETUP = /\/l\/meetup-join\/([^/?#\s]+)\/([^/?#\s]+)\?context=.*?"Tid":"([^"]+)".*?"Oid":"([^"]+)"/;
const TEAMS_MEET = /\/meet\/(\d{6,20})\?p=([A-Za-z0-9_-]{1,64})(?=$|[&#\s])/;
const THREAD = /^19:[A-Za-z0-9_.=+-]{1,200}@thread\.[a-z0-9]{1,20}$/i;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const URL_MAX = 1_000;

/**
 * Reads a Google Meet or Microsoft Teams join link, including ones wrapped by
 * Outlook SafeLinks or Google's redirector, and rebuilds it from the parts a
 * bot needs. Anything else (other hosts, lookalike domains, plain http) is null.
 */
export function parseMeetingUrl(raw: string): MeetingLink | null {
  const text = unwrap(raw.trim());
  if (!text || text.length > 4_000) return null;
  const meet = text.match(MEET);
  if (meet?.[1]) {
    const code = meet[1].toLowerCase();
    return { platform: "google_meet", id: code, url: `https://meet.google.com/${code}` };
  }
  return parseTeams(text);
}

/** Platform of an already-canonical meeting link (e.g. one stored on a session). */
export function meetingPlatformOf(url: string | null | undefined): MeetingPlatform | null {
  return url ? parseMeetingUrl(url)?.platform ?? null : null;
}

function parseTeams(text: string): MeetingLink | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || !TEAMS_HOSTS.has(host) || url.username || url.password || url.port) return null;
  // Invites encode the path and context JSON once or twice; read the decoded form.
  let rest = text.slice(text.indexOf(url.host) + url.host.length);
  for (let i = 0; i < 3; i += 1) {
    const meetup = rest.match(TEAMS_MEETUP);
    if (meetup) return teamsMeetup(meetup);
    const meet = rest.match(TEAMS_MEET);
    if (meet?.[1] && meet[2]) {
      const link = `https://${host}/meet/${meet[1]}?p=${meet[2]}`;
      return { platform: "teams", id: shortHash(`${host}/meet/${meet[1]}`), url: link };
    }
    const decoded = safeDecode(rest);
    if (decoded === rest) break;
    rest = decoded;
  }
  return null;
}

function teamsMeetup(match: RegExpMatchArray): MeetingLink | null {
  const [, thread, message, tenant, organizer] = match.map((part) => safeDecode(part ?? ""));
  if (!thread || !THREAD.test(thread) || !message || !/^\d{1,20}$/.test(message)) return null;
  if (!tenant || !GUID.test(tenant) || !organizer || !GUID.test(organizer)) return null;
  const context = encodeURIComponent(JSON.stringify({ Tid: tenant.toLowerCase(), Oid: organizer.toLowerCase() }));
  // teams.live.com links of this shape join through teams.microsoft.com (as Attendee does).
  const url = `https://teams.microsoft.com/l/meetup-join/${encodeURIComponent(thread)}/${message}?context=${context}`;
  return url.length > URL_MAX ? null : { platform: "teams", id: shortHash(`meetup/${thread}`), url };
}

/** Outlook SafeLinks and Google's redirector hide the real link in a query parameter. */
function unwrap(text: string): string {
  let current = text.replace(/&amp;/gi, "&");
  for (let i = 0; i < 2; i += 1) {
    let url: URL;
    try {
      url = new URL(current);
    } catch {
      return current;
    }
    const host = url.hostname.toLowerCase();
    const inner =
      host.endsWith(".safelinks.protection.outlook.com") ? url.searchParams.get("url")
      : (host === "www.google.com" || host === "google.com") && url.pathname === "/url" ? url.searchParams.get("q")
      : null;
    if (!inner) return current;
    current = inner.trim();
  }
  return current;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function shortHash(value: string): string {
  return createHash("sha256").update(value.toLowerCase()).digest("hex").slice(0, 16);
}

/**
 * The first meeting link anywhere in free text or HTML (calendar descriptions,
 * locations). Teams invites hide the link behind "Join the meeting now", so
 * this reads href values as well as bare URLs.
 */
export function findMeetingLinkInText(text: string | null | undefined): MeetingLink | null {
  if (!text) return null;
  const candidates = text.replace(/&amp;/gi, "&").match(/https?:\/\/[^\s"'<>]+/gi) ?? [];
  for (const candidate of candidates.slice(0, 50)) {
    const link = parseMeetingUrl(candidate.replace(/[).,;\]]+$/, ""));
    if (link) return link;
  }
  return null;
}
