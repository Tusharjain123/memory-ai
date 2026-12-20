import { HttpStatus, Injectable } from "@nestjs/common";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import type { RecordingMeetingRef } from "../contracts";
import { GoogleCalendarService } from "../google/google-calendar.service.js";
import { maxUploadBytes } from "../processing/audio-limits.js";
import type { MeetingResolver, ResolvedMeeting } from "./meeting-recording.service.js";
import { RecordingException, recordingErrors } from "./recording-errors.js";
import { randomUUID } from "node:crypto";
import { adhocOccurrenceKey, calendarOccurrenceKey, manualOccurrenceKey } from "./recording-session.js";
import { parseMeetingUrl } from "./meeting-link.js";

const TITLE_MAX = 200;

/** Validates a client-supplied manual meeting. Pure; exported for tests. */
export function resolveManualMeeting(
  ref: Extract<RecordingMeetingRef, { kind: "manual" }>,
  now = new Date(),
): ResolvedMeeting {
  const link = parseMeetingUrl(ref.meetingUrl);
  if (!link) throw recordingErrors.unsupportedMeeting();
  const startAt = ref.startAt ? new Date(ref.startAt) : now;
  const endAt = ref.endAt ? new Date(ref.endAt) : null;
  if (Number.isNaN(startAt.getTime()) || (endAt && (Number.isNaN(endAt.getTime()) || endAt <= startAt))) {
    throw new RecordingException(HttpStatus.BAD_REQUEST, "invalid_meeting_time", "startAt/endAt must be ISO dates with startAt before endAt");
  }
  return {
    occurrenceKey: manualOccurrenceKey(link.platform === "teams" ? `teams:${link.id}` : link.id, startAt.toISOString()),
    title: ref.title?.trim().slice(0, TITLE_MAX) || (link.platform === "teams" ? "Teams meeting" : "Google Meet"),
    meetingUrl: link.url,
    startAt: startAt.toISOString(),
    endAt: endAt?.toISOString() ?? null,
  };
}

/** "Record now" with no meeting: no link, open-ended, a fresh occurrence each time. Pure; exported for tests. */
export function resolveAdhocMeeting(
  ref: Extract<RecordingMeetingRef, { kind: "adhoc" }>,
  now = new Date(),
  id: string = randomUUID(),
): ResolvedMeeting {
  return {
    occurrenceKey: adhocOccurrenceKey(id),
    title: ref.title?.trim().slice(0, TITLE_MAX) || "Recording",
    meetingUrl: null,
    startAt: now.toISOString(),
    endAt: null,
  };
}

/**
 * Calendar meetings are looked up server-side, so the meeting link a bot joins
 * always comes from the user's own calendar rather than the request.
 */
@Injectable()
export class CalendarMeetingResolver implements MeetingResolver {
  constructor(private readonly calendar: GoogleCalendarService) {}

  async resolve(userId: string, ref: RecordingMeetingRef): Promise<ResolvedMeeting> {
    if (ref.kind === "manual") return resolveManualMeeting(ref);
    if (ref.kind === "adhoc") return resolveAdhocMeeting(ref);
    const event = await this.calendar.getEvent(userId, ref.eventId);
    if (!event) throw recordingErrors.notFound();
    return {
      occurrenceKey: calendarOccurrenceKey(event.eventId),
      title: event.title.slice(0, TITLE_MAX),
      meetingUrl: event.meetingUrl,
      startAt: new Date(event.start).toISOString(),
      endAt: event.end ? new Date(event.end).toISOString() : null,
    };
  }
}

/**
 * Hosts a provider may serve recordings from; anything else is refused.
 * `internalHosts` are private service names on the server's own network
 * (e.g. self-hosted storage next to the backend): exact names only, which
 * may use plain HTTP even in production because the traffic never leaves
 * the machine.
 */
export function artifactHostAllowed(rawUrl: string, allowed: string[], allowHttp = false, internalHosts: string[] = []): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol === "http:" && internalHosts.includes(host)) return true;
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) return false;
  return allowed.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

function hostList(value: string | undefined): string[] {
  return (value ?? "").split(",").map((host) => host.trim().toLowerCase()).filter(Boolean);
}

/** Streams a provider recording into a private temp directory, within the upload size limit. */
@Injectable()
export class ProviderArtifactFetcher {
  async downloadAudio(url: string, mimetype: string): Promise<{ audioPath: string; directory: string }> {
    const allowed = hostList(process.env.RECORDING_ARTIFACT_HOSTS);
    // Single-label service names only (no dots), so this can't open up a public host.
    const internal = hostList(process.env.RECORDING_ARTIFACT_INTERNAL_HOSTS).filter((host) => !host.includes("."));
    // Self-hosted storage on a dev machine (e.g. MinIO) has no TLS; never allowed in production.
    const allowHttp =
      process.env.NODE_ENV !== "production" && process.env.RECORDING_ARTIFACT_ALLOW_HTTP?.trim().toLowerCase() === "on";
    if (!artifactHostAllowed(url, allowed, allowHttp, internal)) throw new Error("Recording source is not an allowed provider host");
    if (!mimetype.startsWith("audio/") && !mimetype.startsWith("video/")) throw new Error("Unsupported recording type");
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10 * 60_000) });
    if (!response.ok || !response.body) throw new Error(`Recording download failed (${response.status})`);
    const limit = maxUploadBytes();
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > limit) throw new Error("Recording exceeds the upload limit");

    const directory = await mkdtemp(join(tmpdir(), "memory-ai-"));
    const audioPath = join(directory, "input.recording");
    let received = 0;
    const cap = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        received += chunk.length;
        callback(received > limit ? new Error("Recording exceeds the upload limit") : null, chunk);
      },
    });
    try {
      await pipeline(
        Readable.fromWeb(response.body as unknown as WebReadableStream<Uint8Array>),
        cap,
        createWriteStream(audioPath, { flags: "wx", mode: 0o600 }),
      );
      return { audioPath, directory };
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }
}
