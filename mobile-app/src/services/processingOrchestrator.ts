import { AppState, type AppStateStatus } from "react-native";
import type { ProcessingPreview } from "../contracts";
import {
  getPendingRecording,
  listPendingRecordings,
  setPendingRecordingError,
  type PendingRecording,
} from "../db/pendingRecordings";
import { saveConversation } from "../db/conversations";
import { authorizedFetch, processingErrorKind, type ProcessingErrorKind } from "./apiFetch";
import { isDesktop } from "../platform/desktop";
import { track } from "./telemetry";
import { deliverMeetingRecordings } from "./meetingDelivery";
import { getDeviceId } from "./deviceId";
import { scheduleMemorySync } from "./memorySync";
import { ProcessingFailedError, processRecording } from "./processing";

let meetingSync: Promise<void> | null = null;

/** Saves finished meeting recordings (desktop / bot) waiting on the server. One pass at a time. */
const meetingListeners = new Set<() => void>();

/** Lists call this so recordings delivered in the background show up without a re-focus. */
export function onMeetingRecordingsSaved(listener: () => void): () => void {
  meetingListeners.add(listener);
  return () => {
    meetingListeners.delete(listener);
  };
}

export function syncMeetingRecordings(): Promise<void> {
  meetingSync ??= getDeviceId()
    .then((deviceId) => deliverMeetingRecordings({
    deviceId,
    fetch: authorizedFetch,
    save: (result, meta) => saveConversation(result, null, undefined, { source: "recording", ...meta }),
  }))
    .then((outcome) => {
      for (const failure of outcome.failed) console.warn(`Meeting recording ${failure.sessionId} not saved: ${failure.error}`);
      if (outcome.saved.length > 0) {
        // Recordings made by the meeting bot or the desktop recorder, delivered here.
        track("memory_ready", { source: "meeting", count: outcome.saved.length });
        scheduleMemorySync();
        for (const listener of meetingListeners) {
          try {
            listener();
          } catch {
            // A broken subscriber must not stop delivery.
          }
        }
      }
    })
    .catch(() => {
      // Offline or signed out: the next foreground pass tries again.
    })
    .finally(() => {
      meetingSync = null;
    });
  return meetingSync;
}

export type ProcessingJobSnapshot = {
  pendingId: string;
  status: "idle" | "running" | "complete" | "failed";
  progress: number | null;
  conversationId: string | null;
  error: string | null;
  /** Set with `error` when the fix is signing in or topping up. */
  errorKind?: ProcessingErrorKind | null;
  preview: ProcessingPreview | null;
};

type Listener = (snapshot: ProcessingJobSnapshot) => void;

const listeners = new Set<Listener>();
const inFlight = new Map<string, Promise<string>>();
const snapshots = new Map<string, ProcessingJobSnapshot>();
let appStateBound = false;

function emit(snapshot: ProcessingJobSnapshot): void {
  snapshots.set(snapshot.pendingId, snapshot);
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch {
      // Subscriber errors must not break processing.
    }
  }
}

function patch(
  pendingId: string,
  update: Partial<ProcessingJobSnapshot>,
): ProcessingJobSnapshot {
  const current = snapshots.get(pendingId) ?? {
    pendingId,
    status: "idle" as const,
    progress: null,
    conversationId: null,
    error: null,
    preview: null,
  };
  const next = { ...current, ...update, pendingId };
  emit(next);
  return next;
}

export function getProcessingSnapshot(pendingId: string): ProcessingJobSnapshot | null {
  return snapshots.get(pendingId) ?? null;
}

export function subscribeProcessing(listener: Listener): () => void {
  listeners.add(listener);
  for (const snapshot of snapshots.values()) {
    if (snapshot.status === "running") listener(snapshot);
  }
  return () => {
    listeners.delete(listener);
  };
}

export function isProcessingPending(pendingId: string): boolean {
  return inFlight.has(pendingId);
}

async function runPending(item: PendingRecording): Promise<string> {
  patch(item.id, {
    status: "running",
    // A saved transcript or a known job means upload (and maybe speech-to-text) is done.
    progress: item.resume ? 70 : item.processingJobId ? 15 : 1,
    error: null,
    errorKind: null,
  });
  try {
    const result = await processRecording(item.recordingUri, {
      pendingId: item.id,
      ...(item.durationMs != null ? { durationMs: item.durationMs } : {}),
      resumeUploadId: item.uploadId,
      startPartIndex: item.uploadPartIndex ?? 0,
      ...(item.calendarEvent?.attendees.length ? { attendees: item.calendarEvent.attendees } : {}),
      onProgress: (progress) => {
        patch(item.id, { status: "running", progress });
      },
      onPreview: (preview) => {
        patch(item.id, { status: "running", preview });
      },
    });
    const conversationId = await saveConversation(
      result,
      item.recordingUri,
      item.id,
      item.calendarEvent ? { calendarEvent: item.calendarEvent } : {},
    );
    scheduleMemorySync();
    track("memory_ready", { source: isDesktop() ? "desktop" : "phone", count: 1 });
    patch(item.id, {
      status: "complete",
      progress: 100,
      conversationId,
      error: null,
    });
    // Drop terminal snapshot shortly after so remounts do not re-navigate.
    setTimeout(() => {
      snapshots.delete(item.id);
    }, 2_000);
    return conversationId;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Processing is unavailable";
    const errorKind = processingErrorKind(cause);
    const serverFailed = cause instanceof ProcessingFailedError;
    // A coarse stage only; the message itself never leaves the device.
    track("processing_failed", {
      stage: errorKind ?? (serverFailed || item.processingJobId ? "server" : "upload"),
    });
    await setPendingRecordingError(item.id, message, {
      errorKind,
      // The server failed the job: drop it, and keep the transcript it handed back.
      // A failure without one leaves an earlier saved transcript in place.
      // Anything else (offline, timeout, sign-in) may have left it running: keep the job.
      ...(serverFailed ? (cause.resume ? { resume: cause.resume } : {}) : { keepJob: true }),
    });
    patch(item.id, {
      status: "failed",
      progress: null,
      conversationId: null,
      error: message,
      errorKind,
      preview: null,
    });
    setTimeout(() => {
      snapshots.delete(item.id);
    }, 2_000);
    throw cause instanceof Error ? cause : new Error(message);
  } finally {
    inFlight.delete(item.id);
  }
}

/** Start or reuse poll+save for a pending recording. Dedupes concurrent callers. */
export function ensureProcessing(pendingId: string): Promise<string> {
  const existing = inFlight.get(pendingId);
  if (existing) return existing;

  const task = (async () => {
    const item = await getPendingRecording(pendingId);
    if (!item) throw new Error("Saved recording was removed");
    return runPending(item);
  })();

  inFlight.set(pendingId, task);
  return task;
}

/** Resume any queued jobs that already have a processingJobId and no lastError. */
export async function resumeQueuedJobs(): Promise<void> {
  const items = await listPendingRecordings();
  for (const item of items) {
    if (!item.processingJobId || item.lastError) continue;
    if (inFlight.has(item.id)) continue;
    void ensureProcessing(item.id).catch(() => {
      // Errors are stored on the pending row and emitted to listeners.
    });
  }
}

export function bindProcessingAppState(): () => void {
  if (appStateBound) return () => undefined;
  appStateBound = true;
  void resumeQueuedJobs();
  void syncMeetingRecordings();
  const subscription = AppState.addEventListener("change", (state: AppStateStatus) => {
    if (state === "active") {
      void resumeQueuedJobs();
      void syncMeetingRecordings();
    }
  });
  return () => {
    appStateBound = false;
    subscription.remove();
  };
}
