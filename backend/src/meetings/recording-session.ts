import { createHash } from "node:crypto";
import type {
  RecordingCaptureState,
  RecordingDeliveryState,
  RecordingMethod,
  RecordingProcessingState,
} from "../contracts";
import { parseMeetingUrl } from "./meeting-link.js";

export type CaptureMethod = Exclude<RecordingMethod, "skip">;

/** One recording of one meeting occurrence, as persisted. */
export type RecordingSession = {
  id: string;
  userId: string;
  occurrenceKey: string;
  idempotencyKey: string | null;
  method: CaptureMethod;
  title: string;
  meetingUrl: string | null;
  startAt: string;
  endAt: string | null;
  video: boolean;
  deviceId: string | null;
  /**
   * The device that should save the result (the recording computer, or the
   * device that asked for the bot). Null: whichever signed-in device asks first.
   */
  deliverTo: string | null;

  captureState: RecordingCaptureState;
  captureError: string | null;
  dispatchAt: string;
  /** Increments for every capture attempt; stale workers carry an older number. */
  attempt: number;
  /** Uncertain bot creations reconciled so far in this attempt. */
  dispatchTries: number;
  botId: string | null;
  leaseOwner: string | null;
  leaseUntil: string | null;

  processingState: RecordingProcessingState;
  processingAttempt: number;
  processingJobId: string | null;
  processingError: string | null;

  deliveryState: RecordingDeliveryState;
  /**
   * When the retained result and bot media were deleted, after the device
   * acknowledged and the retention window passed. Null: still retained.
   */
  mediaPurgedAt: string | null;

  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type RecordingPreference = {
  userId: string;
  /** "default" holds the account-wide choice. */
  occurrenceKey: string;
  method: RecordingMethod;
  video: boolean;
  deviceId: string | null;
  /** The device that made this choice; bot recordings it schedules are delivered there. */
  requestedBy: string | null;
  updatedAt: string;
};

/** Where a finished recording should land: the recorder for desktop, else the requester. */
export function deliveryTarget(method: CaptureMethod, deviceId: string | null, requestedBy: string | null): string | null {
  return method === "desktop" ? deviceId : requestedBy;
}

export type RecordingDevice = {
  userId: string;
  deviceId: string;
  name: string;
  platform: string;
  appVersion: string | null;
  permissions: { microphone: boolean; systemAudio: boolean; screen: boolean };
  lastSeenAt: string;
};

export const DEFAULT_PREFERENCE_KEY = "default";

const TERMINAL: ReadonlySet<RecordingCaptureState> = new Set(["captured", "failed", "cancelled"]);

export function isTerminal(state: RecordingCaptureState): boolean {
  return TERMINAL.has(state);
}

/** A session that still owns its meeting occurrence (at most one per user). */
export function isActive(session: Pick<RecordingSession, "captureState" | "deletedAt">): boolean {
  return !session.deletedAt && !isTerminal(session.captureState);
}

/** Before any capture work has started; safe to cancel without losing media. */
export function isPending(state: RecordingCaptureState): boolean {
  return state === "scheduled" || state === "dispatching";
}

/**
 * Progress order. Provider and device reports may arrive late or out of
 * order; a report never moves a session backwards, and terminal states are
 * final so a late callback cannot revive a cancelled or deleted session.
 */
const RANK: Record<RecordingCaptureState, number> = {
  scheduled: 0,
  dispatching: 1,
  connecting: 2,
  waiting_admission: 3,
  recording: 4,
  stopping: 5,
  captured: 6,
  failed: 6,
  cancelled: 6,
};

export function canAdvance(from: RecordingCaptureState, to: RecordingCaptureState): boolean {
  if (isTerminal(from)) return false;
  if (to === "failed" || to === "cancelled") return true;
  return RANK[to] > RANK[from];
}

/** Google Meet links only; parseMeetingUrl covers every supported platform. */
export function parseMeetUrl(raw: string): { meetCode: string; url: string } | null {
  const link = parseMeetingUrl(raw);
  return link?.platform === "google_meet" ? { meetCode: link.id, url: link.url } : null;
}

export function calendarOccurrenceKey(eventId: string): string {
  // Expanded recurring instances have their own id, so each occurrence is distinct.
  return `cal:${eventId}`;
}

/** Each "record now" is its own occurrence: never merged with another recording. */
export function adhocOccurrenceKey(id: string): string {
  return `adhoc:${id}`;
}

/** `meetingId` is the Meet code (unchanged keys for existing sessions) or "teams:<hash>". */
export function manualOccurrenceKey(meetingId: string, startAt: string): string {
  const minute = new Date(startAt).toISOString().slice(0, 16);
  return `manual:${meetingId}:${minute}`;
}

/**
 * Processing job id derived from the session and attempt, shaped as a UUID v4
 * so the existing job id checks accept it. Re-enqueueing the same attempt
 * after a crash reuses the id, so BullMQ and the wallet hold dedupe it.
 */
export function processingJobIdFor(sessionId: string, processingAttempt: number): string {
  const hex = createHash("sha256").update(`recording:${sessionId}:${processingAttempt}`).digest("hex");
  const variant = ((parseInt(hex[16] ?? "0", 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Key that lets a bot provider (and our reconciliation) recognise one attempt. */
export function botExternalKey(sessionId: string, attempt: number): string {
  return `${sessionId}:${attempt}`;
}

export function parseBotExternalKey(key: string | null | undefined): { sessionId: string; attempt: number } | null {
  const match = key?.match(/^([0-9a-f-]{36}):(\d+)$/i);
  if (!match?.[1] || !match[2]) return null;
  return { sessionId: match[1], attempt: Number(match[2]) };
}
