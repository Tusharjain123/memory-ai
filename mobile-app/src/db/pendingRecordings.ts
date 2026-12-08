import * as FileSystem from "expo-file-system/legacy";
import { randomUUID } from "expo-crypto";
import { parseCalendarEvent, type ConversationCalendarEvent } from "./conversations";
import { getDatabase } from "./database";
import type { ProcessingErrorKind } from "../services/apiFetch";
import type { ProcessingResume } from "../contracts";

export type PendingRecording = {
  id: string;
  recordingUri: string;
  createdAt: string;
  lastError: string | null;
  uploadId: string | null;
  uploadPartIndex: number | null;
  processingJobId: string | null;
  durationMs: number | null;
  calendarEvent: ConversationCalendarEvent | null;
  /** Set with lastError when the fix is signing in or topping up. */
  errorKind: ProcessingErrorKind | null;
  /**
   * The transcript a failed job handed back, kept exactly as received (its
   * receipt signs that text); Continue sends it back instead of the audio.
   */
  resume: ProcessingResume | null;
};

type PendingRow = {
  id: string;
  recording_uri: string;
  created_at: string;
  last_error: string | null;
  upload_id: string | null;
  upload_part_index: number | null;
  processing_job_id: string | null;
  duration_ms: number | null;
  calendar_event_json?: string | null;
  error_kind?: string | null;
  resume_json?: string | null;
};

function parseResume(value: string | null | undefined): ProcessingResume | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<ProcessingResume>;
    return typeof parsed.transcript === "string" && typeof parsed.receipt === "string"
      && typeof parsed.carriedMicros === "number"
      ? { transcript: parsed.transcript, carriedMicros: parsed.carriedMicros, receipt: parsed.receipt }
      : null;
  } catch {
    return null;
  }
}

function parseErrorKind(value: string | null | undefined): ProcessingErrorKind | null {
  return value === "signin" || value === "balance" ? value : null;
}

function mapRow(row: PendingRow): PendingRecording {
  return {
    id: row.id,
    recordingUri: row.recording_uri,
    createdAt: row.created_at,
    lastError: row.last_error,
    uploadId: row.upload_id,
    uploadPartIndex: row.upload_part_index,
    processingJobId: row.processing_job_id,
    durationMs: row.duration_ms,
    calendarEvent: parseCalendarEvent(row.calendar_event_json),
    errorKind: parseErrorKind(row.error_kind),
    resume: parseResume(row.resume_json),
  };
}

export async function createPendingRecording(
  recordingUri: string,
  durationMs?: number,
  calendarEvent?: ConversationCalendarEvent | null,
): Promise<PendingRecording> {
  const database = await getDatabase();
  const item: PendingRecording = {
    id: randomUUID(),
    recordingUri,
    createdAt: new Date().toISOString(),
    lastError: null,
    uploadId: null,
    uploadPartIndex: null,
    processingJobId: null,
    durationMs: durationMs ?? null,
    calendarEvent: calendarEvent ?? null,
    errorKind: null,
    resume: null,
  };
  await database.runAsync(
    `INSERT INTO pending_recordings
     (id,recording_uri,created_at,last_error,upload_id,upload_part_index,processing_job_id,duration_ms,
      calendar_event_json)
     VALUES (?,?,?,NULL,NULL,NULL,NULL,?,?)`,
    item.id,
    item.recordingUri,
    item.createdAt,
    item.durationMs,
    item.calendarEvent ? JSON.stringify(item.calendarEvent) : null,
  );
  return item;
}

export async function listPendingRecordings(): Promise<PendingRecording[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<PendingRow>(
    "SELECT * FROM pending_recordings ORDER BY created_at DESC",
  );
  return rows.map(mapRow);
}

export async function getPendingRecording(id: string): Promise<PendingRecording | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<PendingRow>(
    "SELECT * FROM pending_recordings WHERE id=?",
    id,
  );
  return row ? mapRow(row) : null;
}

function serializeResume(resume: ProcessingResume | null): string | null {
  return resume ? JSON.stringify(resume) : null;
}

export async function updatePendingUploadState(
  id: string,
  update: {
    uploadId?: string | null;
    uploadPartIndex?: number | null;
    processingJobId?: string | null;
    lastError?: string | null;
    errorKind?: ProcessingErrorKind | null;
    resume?: ProcessingResume | null;
  },
): Promise<void> {
  const database = await getDatabase();
  const current = await getPendingRecording(id);
  if (!current) return;
  const lastError = update.lastError !== undefined ? update.lastError?.slice(0, 1_000) ?? null : current.lastError;
  await database.runAsync(
    `UPDATE pending_recordings
     SET upload_id=?, upload_part_index=?, processing_job_id=?, last_error=?, error_kind=?, resume_json=?
     WHERE id=?`,
    update.uploadId !== undefined ? update.uploadId : current.uploadId,
    update.uploadPartIndex !== undefined ? update.uploadPartIndex : current.uploadPartIndex,
    update.processingJobId !== undefined ? update.processingJobId : current.processingJobId,
    lastError,
    // A cleared error clears its kind too.
    update.errorKind !== undefined ? update.errorKind : lastError ? current.errorKind : null,
    // A string inside JSON round-trips exactly, so the transcript text is unchanged.
    serializeResume(update.resume !== undefined ? update.resume : current.resume),
    id,
  );
}

export async function setPendingRecordingError(
  id: string,
  error: string,
  options: {
    errorKind?: ProcessingErrorKind | null;
    /** The transcript the failed job handed back. Omitted: keep the current one. */
    resume?: ProcessingResume | null;
    /**
     * The job may still be running: the app lost track of it (network,
     * timeout, sign-in) rather than the server failing it. Keep it so the
     * retry checks on it before uploading again.
     */
    keepJob?: boolean;
  } = {},
): Promise<void> {
  const current = await getPendingRecording(id);
  if (!current) return;
  const dropJob = Boolean(current.processingJobId) && !options.keepJob;
  await updatePendingUploadState(id, {
    lastError: error,
    errorKind: options.errorKind ?? null,
    ...(options.resume !== undefined ? { resume: options.resume } : {}),
    ...(dropJob ? { processingJobId: null, uploadId: null, uploadPartIndex: null } : {}),
  });
}

export async function deletePendingRecording(id: string): Promise<void> {
  const database = await getDatabase();
  const item = await database.getFirstAsync<{ recording_uri: string }>(
    "SELECT recording_uri FROM pending_recordings WHERE id=?", id,
  );
  await database.runAsync("DELETE FROM pending_recordings WHERE id=?", id);
  if (item?.recording_uri) {
    await FileSystem.deleteAsync(item.recording_uri, { idempotent: true });
  }
}
