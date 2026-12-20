import { authorizedFetch, readApiError } from "./apiFetch";
import { meetingPlatformOf } from "../utils/meetLink";

/** The parts of a backend recording session the bot panel needs. */
export type BotSession = {
  id: string;
  method: "bot" | "desktop";
  title: string;
  meetingUrl: string | null;
  capture: { state: string; error: string | null };
  processing: { state: string; error: string | null };
  updatedAt: string;
};

export type BotPhase = "joining" | "waiting" | "recording" | "paused" | "leaving" | "processing" | "done" | "failed";

const ACTIVE_CAPTURE = new Set(["scheduled", "dispatching", "connecting", "waiting_admission", "recording", "stopping"]);
/** Finished bots stay listed this long, so you can see the memory being made. */
const RECENT_MS = 30 * 60_000;

/** Bots in a meeting now, or finished in the last half hour. */
export function visibleBotSessions(sessions: BotSession[], now = Date.now()): BotSession[] {
  return sessions.filter((session) => {
    if (session.method !== "bot") return false;
    if (ACTIVE_CAPTURE.has(session.capture.state)) return true;
    return now - Date.parse(session.updatedAt) < RECENT_MS;
  });
}

/** One plain status for the panel. */
export function botPhase(session: BotSession, paused: boolean): BotPhase {
  const capture = session.capture.state;
  if (capture === "failed" || capture === "cancelled" || session.processing.state === "failed") return "failed";
  if (capture === "scheduled" || capture === "dispatching" || capture === "connecting") return "joining";
  if (capture === "waiting_admission") return "waiting";
  if (capture === "recording") return paused ? "paused" : "recording";
  if (capture === "stopping") return "leaving";
  if (session.processing.state === "complete") return "done";
  return "processing";
}

export async function listBotSessions(): Promise<BotSession[]> {
  const response = await authorizedFetch("/v1/recording/sessions?limit=20");
  if (!response.ok) throw await readApiError(response, "Couldn't load your meetings");
  return visibleBotSessions((await response.json()) as BotSession[]);
}

export async function isBotPaused(sessionId: string): Promise<boolean> {
  const response = await authorizedFetch(`/v1/recording/sessions/${encodeURIComponent(sessionId)}/live`);
  if (!response.ok) return false;
  return Boolean(((await response.json()) as { paused?: boolean }).paused);
}

export async function setBotPaused(sessionId: string, paused: boolean): Promise<void> {
  const response = await authorizedFetch(`/v1/recording/sessions/${encodeURIComponent(sessionId)}/${paused ? "pause" : "resume"}`, { method: "POST" });
  if (!response.ok) throw await readApiError(response, paused ? "Couldn't pause the bot" : "Couldn't resume the bot");
}

/** Makes the bot leave; what it recorded so far still becomes a memory. */
export async function makeBotLeave(sessionId: string): Promise<void> {
  const response = await authorizedFetch(`/v1/recording/sessions/${encodeURIComponent(sessionId)}/stop`, { method: "POST" });
  if (!response.ok) throw await readApiError(response, "Couldn't make the bot leave");
}

/** Short label for a session's call: the Meet code, "Teams", or null. */
export function meetingChip(meetingUrl: string | null): string | null {
  return meetCode(meetingUrl) ?? (meetingPlatformOf(meetingUrl) === "teams" ? "Teams" : null);
}

/** "rsn-bujh-bsh" from a Google Meet link, or null. */
export function meetCode(meetingUrl: string | null): string | null {
  const match = meetingUrl?.match(/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
  return match ? match[1]!.toLowerCase() : null;
}
