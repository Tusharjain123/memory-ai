/**
 * Reads a Google Meet link from whatever was pasted: a full URL (with or
 * without https, query or path suffix) or just the code ("abc-defg-hij").
 * Returns the canonical link the backend accepts, or null.
 */
const CODE = /([a-z]{3}-[a-z]{4}-[a-z]{3})/i;

export function parseMeetLink(input: string): { code: string; url: string } | null {
  const text = input.trim();
  if (!text) return null;
  // The Meet domain must start the link (or a word), so "evil.example/meet.google.com/…" doesn't count.
  const urlMatch = text.match(/(?:^|\s)(?:https?:\/\/)?meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?=$|[/?#\s])/i);
  const bare = !urlMatch && /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(text) ? text.match(CODE) : null;
  const code = (urlMatch?.[1] ?? bare?.[1])?.toLowerCase();
  return code ? { code, url: `https://meet.google.com/${code}` } : null;
}

export type MeetingPlatform = "google_meet" | "teams";

const TEAMS_URL = /(?:^|\s|<)((?:https?:\/\/)?(?:[a-z0-9-]+\.safelinks\.protection\.outlook\.com\/\S*|teams\.(?:microsoft\.com|live\.com)\/\S+))/i;
/** The shapes the bot can join; the server rebuilds the link from these parts. */
const TEAMS_MEETING = /\/l\/meetup-join\/[^/?#\s]+\/\d+\?context=|\/meet\/\d{6,20}\?p=[A-Za-z0-9_-]+/;

/**
 * Reads a Google Meet or Microsoft Teams link from whatever was pasted. Teams
 * links are checked for a joinable shape here and canonicalised by the server,
 * which is the one that decides; Meet links come back canonical.
 */
export function parseMeetingLink(input: string): { platform: MeetingPlatform; url: string } | null {
  const meet = parseMeetLink(input);
  if (meet) return { platform: "google_meet", url: meet.url };
  const found = input.trim().match(TEAMS_URL)?.[1]?.replace(/[>).,;]+$/, "");
  if (!found) return null;
  const url = /^https?:\/\//i.test(found) ? found.replace(/^http:/i, "https:") : `https://${found}`;
  let decoded = url;
  for (let i = 0; i < 3 && !TEAMS_MEETING.test(decoded); i += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
  }
  if (!TEAMS_MEETING.test(decoded)) return null;
  // SafeLinks must wrap a Teams link; anything else hiding behind it is refused.
  if (/safelinks\.protection\.outlook\.com/i.test(url) && !/https:\/\/teams\.(?:microsoft\.com|live\.com)\//i.test(decoded)) return null;
  return { platform: "teams", url };
}

/** Platform of a stored meeting link, for labels. */
export function meetingPlatformOf(url: string | null | undefined): MeetingPlatform | null {
  return url ? parseMeetingLink(url)?.platform ?? null : null;
}

type CallFields = { meetCode?: string | null; meetingUrl?: string | null; meetingPlatform?: MeetingPlatform | null };

/** The event's join link; falls back to the Meet code for servers that predate meetingUrl. */
export function meetingJoinUrl(meeting: CallFields): string | null {
  return meeting.meetingUrl ?? (meeting.meetCode ? `https://meet.google.com/${meeting.meetCode}` : null);
}

/** "Google Meet" / "Teams" for an event's call, or null when it has none. */
export function meetingCallLabel(meeting: CallFields): string | null {
  const platform = meeting.meetingPlatform ?? meetingPlatformOf(meetingJoinUrl(meeting));
  return platform === "teams" ? "Teams" : platform === "google_meet" ? "Google Meet" : null;
}
