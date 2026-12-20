import * as WebBrowser from "expo-web-browser";
import { appLink } from "../utils/appScheme";
import type {
  GoogleConnectionStatus,
  GoogleMeeting,
  ProcessedConversation,
  ProcessingJobState,
  ProcessingPreview,
} from "../contracts";
import { getImportedConversationIds, saveConversation, type ConversationCalendarEvent } from "../db/conversations";
import { useAuthStore } from "../store/useAuthStore";
import { authorizedFetch } from "./apiFetch";
import { pollProcessingJob } from "./processing";
import { APP_NAME } from "../config/brand";
import { desktopInvoke, isDesktop } from "../platform/desktop";
import { scheduleMeetingAlerts } from "./reminders";

export const MEET_IMPORT_PREFIX = "google_meet:";

/** Backend error with its stable code (google_reconnect, no_transcript, …). */
export class GoogleWorkspaceError extends Error {
  constructor(message: string, readonly code: string | null, readonly status: number) {
    super(message);
  }
}

async function readError(response: Response, fallback: string): Promise<GoogleWorkspaceError> {
  let code: string | null = null;
  let message = fallback;
  try {
    const body = (await response.json()) as { code?: unknown; message?: unknown };
    if (typeof body.code === "string") code = body.code;
    if (typeof body.message === "string" && body.message) message = body.message;
  } catch {
    // Non-JSON error body: keep the fallback.
  }
  if (code === "google_reconnect") useAuthStore.getState().patch({ calendarStatus: "expired" });
  if (code === "google_not_connected") useAuthStore.getState().patch({ calendarStatus: "disconnected" });
  return new GoogleWorkspaceError(message, code, response.status);
}

function applyStatus(status: GoogleConnectionStatus): void {
  useAuthStore.getState().patch({
    calendarStatus: status.connected ? "connected" : status.status === "expired" ? "expired" : "disconnected",
    calendarEmail: status.email,
  });
}

export async function refreshCalendarStatus(): Promise<GoogleConnectionStatus> {
  const response = await authorizedFetch("/v1/me/google/status");
  if (!response.ok) throw await readError(response, "Could not check Google Calendar");
  const status = (await response.json()) as GoogleConnectionStatus;
  applyStatus(status);
  return status;
}

/** One-time server auth code that includes Calendar + Meet read-only access. */
/** Friendly text for the reasons the backend reports after Google's consent page. */
function consentErrorMessage(reason: string): string {
  switch (reason) {
    case "google_missing_scopes":
      return `Please tick both Calendar and Meet on Google's page so ${APP_NAME} can import your meetings.`;
    case "expired":
      return "That Google link expired. Tap Connect again.";
    case "google_token_invalid_grant":
      return "Google's approval had already been used or expired. Tap Connect again.";
    case "google_token_invalid_client":
    case "google_token_unauthorized_client":
    case "google_not_configured":
      return "Google Calendar isn't set up correctly on our server yet. Please try again later. (server Google client)";
    case "google_token_redirect_uri_mismatch":
      return "Google Calendar isn't set up correctly on our server yet. Please try again later. (redirect URI)";
    case "google_storage_failed":
    case "storage_not_configured":
      return "Connected to Google, but saving the connection failed. Please try again.";
    default:
      return `Google Calendar couldn't be connected (${reason}). Please try again.`;
  }
}

/**
 * "Connect Calendar & Meet": opens Google's consent page in Chrome over the
 * app. Google always grants offline access there; the backend stores it and
 * sends the browser back to reweave://calendar?google=connected.
 * Returns false if the person closed the page or declined.
 */
export async function connectCalendar(): Promise<boolean> {
  if (isDesktop()) return connectCalendarInBrowser();
  const response = await authorizedFetch("/v1/me/google/oauth/start", { method: "POST" });
  if (!response.ok) throw await readError(response, "Could not start Google sign-in");
  const { url } = (await response.json()) as { url: string };
  const result = await WebBrowser.openAuthSessionAsync(url, appLink("calendar"), { showInRecents: false });

  if (result.type === "success") {
    const query = new URLSearchParams(result.url.split("?")[1] ?? "");
    if (query.get("google") === "error") {
      const reason = query.get("reason") ?? "failed";
      if (reason === "cancelled") return false;
      throw new GoogleWorkspaceError(consentErrorMessage(reason), reason, 0);
    }
  }
  // Closed early or returned: the backend is the source of truth either way.
  const status = await refreshCalendarStatus().catch(() => null);
  return Boolean(status?.connected);
}

/** How long the desktop waits for consent to finish in the browser. */
const BROWSER_CONSENT_WAIT_MS = 5 * 60_000;
const BROWSER_CONSENT_POLL_MS = 3_000;

/**
 * Desktop: the app window can't host Google's consent page or receive
 * reweave:// links, so consent opens in the system browser (ending on a
 * Reweave result page) and the app watches the connection status until it
 * flips, for up to five minutes.
 */
async function connectCalendarInBrowser(): Promise<boolean> {
  const response = await authorizedFetch("/v1/me/google/oauth/start", { method: "POST", body: JSON.stringify({ returnTo: "page" }) });
  if (!response.ok) throw await readError(response, "Could not start Google sign-in");
  const { url } = (await response.json()) as { url: string };
  await desktopInvoke("open_checkout", { url });
  const started = Date.now();
  while (Date.now() - started < BROWSER_CONSENT_WAIT_MS) {
    await new Promise((resolve) => setTimeout(resolve, BROWSER_CONSENT_POLL_MS));
    const status = await refreshCalendarStatus().catch(() => null);
    if (status?.connected && status.status === "active") return true;
  }
  return false;
}

export async function disconnectCalendar(): Promise<void> {
  const response = await authorizedFetch("/v1/me/google", { method: "DELETE" });
  if (!response.ok && response.status !== 404) throw await readError(response, "Could not disconnect Google Calendar");
  useAuthStore.getState().patch({ calendarStatus: "disconnected", calendarEmail: null });
}

export async function listGoogleMeetings(range?: { from: Date; to: Date }): Promise<GoogleMeeting[]> {
  const query = range
    ? `?${new URLSearchParams({ from: range.from.toISOString(), to: range.to.toISOString() }).toString()}`
    : "";
  const response = await authorizedFetch(`/v1/me/google/meetings${query}`);
  if (!response.ok) throw await readError(response, "Could not load your meetings");
  const meetings = (await response.json()) as GoogleMeeting[];
  for (const meeting of meetings) meetingCache.set(meeting.eventId, meeting);
  // "Starting soon" alerts come from whatever covers today; a past or future-only range must not clear them.
  const now = Date.now();
  if (!range || (range.from.getTime() <= now && range.to.getTime() > now)) {
    void scheduleMeetingAlerts(meetings.map((meeting) => ({ eventId: meeting.eventId, title: meeting.title, start: meeting.start, meetCode: meeting.meetCode, meetingUrl: meeting.meetingUrl ?? null })))
      .catch(() => undefined);
  }
  return meetings;
}

let lastMeetingAlertRefresh = 0;
const MEETING_ALERT_REFRESH_MS = 5 * 60_000;

/**
 * Re-plan "meeting starting soon" alerts for the next day from Google
 * Calendar, without anyone opening Today or Calendar. Runs on launch, resume
 * and (desktop) on a timer; at most every 5 minutes; quiet when not connected.
 */
export async function refreshMeetingAlerts(force = false): Promise<void> {
  const { status, calendarStatus } = useAuthStore.getState();
  if (status !== "signedIn" || calendarStatus !== "connected") return;
  if (!force && Date.now() - lastMeetingAlertRefresh < MEETING_ALERT_REFRESH_MS) return;
  lastMeetingAlertRefresh = Date.now();
  const from = new Date(Date.now() - 5 * 60_000);
  const to = new Date(Date.now() + 26 * 3_600_000);
  try {
    await listGoogleMeetings({ from, to }); // schedules the alerts as a side effect
  } catch (cause) {
    lastMeetingAlertRefresh = 0;
    console.warn("Meeting alerts not refreshed:", cause instanceof Error ? cause.message : cause);
  }
}

// Last loaded meetings, so the meeting screen can render instantly before refreshing.
const meetingCache = new Map<string, GoogleMeeting>();

export function cachedMeeting(eventId: string): GoogleMeeting | null {
  return meetingCache.get(eventId) ?? null;
}

export async function getGoogleMeeting(eventId: string): Promise<GoogleMeeting> {
  const response = await authorizedFetch(`/v1/me/google/meetings/${encodeURIComponent(eventId)}`);
  if (!response.ok) throw await readError(response, "Could not load this meeting");
  const meeting = (await response.json()) as GoogleMeeting;
  meetingCache.set(meeting.eventId, meeting);
  return meeting;
}

/** Meet imports already on this device: eventId → conversation id. */
export async function importedMeetings(): Promise<Map<string, string>> {
  const rows = await getImportedConversationIds(MEET_IMPORT_PREFIX);
  return new Map([...rows].map(([externalId, id]) => [externalId.slice(MEET_IMPORT_PREFIX.length), id]));
}

export function calendarEventFromMeeting(meeting: Pick<GoogleMeeting, "eventId" | "title" | "start" | "end" | "attendees">): ConversationCalendarEvent {
  return {
    eventId: meeting.eventId,
    title: meeting.title,
    start: meeting.start,
    end: meeting.end,
    attendees: meeting.attendees
      .filter((attendee) => !attendee.self && attendee.response !== "declined")
      .map((attendee) => attendee.name ?? attendee.email ?? "")
      .filter(Boolean),
  };
}

/** The calendar event happening now, for a new recording. Null if none or not connected. */
export async function currentCalendarEvent(): Promise<ConversationCalendarEvent | null> {
  if (useAuthStore.getState().calendarStatus !== "connected") return null;
  const response = await authorizedFetch("/v1/me/google/calendar/current");
  if (!response.ok) throw await readError(response, "Could not read your calendar");
  const { event } = (await response.json()) as { event: GoogleMeeting | null };
  return event ? calendarEventFromMeeting(event) : null;
}

/** Next meeting for Home's "Up next" card: in progress or within 12 hours. */
export async function nextCalendarEvent(): Promise<GoogleMeeting | null> {
  if (useAuthStore.getState().calendarStatus !== "connected") return null;
  const response = await authorizedFetch("/v1/me/google/calendar/next");
  if (!response.ok) throw await readError(response, "Could not read your calendar");
  const { event } = (await response.json()) as { event: Omit<GoogleMeeting, "transcriptStatus" | "docUrl"> | null };
  return event ? { ...event, transcriptStatus: "upcoming", docUrl: null } : null;
}

/**
 * Imports a Meet transcript: the backend fetches and processes it, then the
 * result is saved on this device like any recording. Returns the conversation id.
 */
export async function importMeeting(
  meeting: GoogleMeeting,
  options: { onProgress?: (progress: number) => void; onPreview?: (preview: ProcessingPreview) => void } = {},
): Promise<string> {
  const externalId = `${MEET_IMPORT_PREFIX}${meeting.eventId}`;
  const existing = (await getImportedConversationIds(externalId)).get(externalId);
  if (existing) return existing;
  options.onProgress?.(5);
  const response = await authorizedFetch(
    `/v1/me/google/meetings/${encodeURIComponent(meeting.eventId)}/import`,
    { method: "POST" },
  );
  if (!response.ok) throw await readError(response, "Could not import this meeting");
  const queued = (await response.json()) as ProcessingJobState;
  if (queued.status !== "queued") throw new Error("The import was not queued");
  const durationSec = Math.max(60, (Date.parse(meeting.end) - Date.parse(meeting.start)) / 1000);
  const result: ProcessedConversation = await pollProcessingJob(queued.jobId, { ...options, durationSec });
  return saveConversation(result, null, undefined, {
    source: "google_meet",
    externalId,
    occurredAt: meeting.start,
    calendarEvent: calendarEventFromMeeting(meeting),
  });
}
