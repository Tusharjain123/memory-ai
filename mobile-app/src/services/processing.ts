import type {
  ProcessedConversation,
  ProcessingJobState,
  ProcessingPreview,
  ProcessingResume,
} from "../contracts";
import { API_URL } from "../config/api";
import { listPeople } from "../db/insights";
import { getUserProfile } from "../db/profile";
import {
  computePollDeadlineMs,
  QUEUED_PROGRESS,
  SINGLE_UPLOAD_MAX_BYTES,
  UPLOAD_PART_BYTES,
  UPLOAD_PROGRESS_MAX,
  UPLOAD_PROGRESS_START,
  uploadPartProgress,
} from "../utils/processingTimeouts";
import {
  getPendingRecording,
  updatePendingUploadState,
} from "../db/pendingRecordings";
import { accessToken, fetchWithAuth, readApiError, refreshAccessToken, SignInRequiredError } from "./apiFetch";

/** The server reported the job failed (as opposed to the app losing track of it). */
export class ProcessingFailedError extends Error {
  /** `resume`: the transcript was ready; retry can send it back instead of the audio. */
  constructor(message: string, readonly jobId: string, readonly resume: ProcessingResume | null) {
    super(message);
    this.name = "ProcessingFailedError";
  }
}

export type ProcessRecordingOptions = {
  durationMs?: number;
  onProgress?: (progress: number) => void;
  /** Transcript, then title + summary, as soon as the backend has them. */
  onPreview?: (preview: ProcessingPreview) => void;
  pendingId?: string;
  /** Calendar attendee names for the recording, used as transcription hints. */
  attendees?: string[];
  resumeUploadId?: string | null;
  startPartIndex?: number;
};

export { computePollDeadlineMs } from "../utils/processingTimeouts";

/**
 * A known job is checked before anything is uploaded again: it may still be
 * running (the app only lost track of it) or have finished in the meantime.
 */
export function shouldPollExistingJob(pending: {
  processingJobId: string | null;
  lastError: string | null;
}): boolean {
  return Boolean(pending.processingJobId);
}

/** Upload sessions are deleted after a failed attempt; part size may also change. */
export function shouldReuseUploadSession(pending: {
  processingJobId: string | null;
  lastError: string | null;
}): boolean {
  return !pending.lastError;
}

export async function estimateDurationSec(uri: string): Promise<number | undefined> {
  try {
    const FileSystem = await import("expo-file-system/legacy");
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists || typeof info.size !== "number" || info.size <= 0) {
      return undefined;
    }
    return info.size / 16_000;
  } catch {
    return undefined;
  }
}

async function getFileSize(uri: string): Promise<number> {
  const FileSystem = await import("expo-file-system/legacy");
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || typeof info.size !== "number" || info.size <= 0) {
    throw new Error("Could not read the recording file size");
  }
  return info.size;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function withRetries<T>(task: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) {
        await sleep(750 * 2 ** attempt);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Upload failed");
}

async function collectKeyterms(): Promise<string[]> {
  const terms = new Set<string>();
  try {
    const profile = await getUserProfile();
    const profileName = profile?.name.trim();
    if (profileName) terms.add(profileName);
  } catch {
    // Profile is optional.
  }
  try {
    const people = await listPeople();
    for (const person of people.slice(0, 40)) {
      const name = person.name.trim();
      if (name && !/^speaker\s+\d+/i.test(name)) terms.add(name);
    }
  } catch {
    // People list is optional for transcription boost.
  }
  return [...terms].slice(0, 40);
}

export async function startProcessing(
  uri: string,
  options: ProcessRecordingOptions = {},
): Promise<{ jobId: string; uploadId: string | null }> {
  options.onProgress?.(UPLOAD_PROGRESS_START);
  const keyterms = await collectKeyterms();
  const totalBytes = await getFileSize(uri);
  const durationMs = options.durationMs ?? Math.round((totalBytes / 16_000) * 1000);

  if (totalBytes <= SINGLE_UPLOAD_MAX_BYTES) {
    const jobId = await uploadSingle(uri, keyterms, durationMs, options.onProgress, options.attendees);
    if (options.pendingId) {
      await updatePendingUploadState(options.pendingId, {
        processingJobId: jobId,
        uploadId: null,
        uploadPartIndex: null,
        lastError: null,
      });
    }
    return { jobId, uploadId: null };
  }

  const { jobId, uploadId, lastPartIndex } = await uploadMultipart(
    uri,
    totalBytes,
    keyterms,
    durationMs,
    options,
  );
  if (options.pendingId) {
    await updatePendingUploadState(options.pendingId, {
      processingJobId: jobId,
      uploadId,
      uploadPartIndex: lastPartIndex,
      lastError: null,
    });
  }
  return { jobId, uploadId };
}

export async function processRecording(
  uri: string,
  options: ProcessRecordingOptions = {},
): Promise<ProcessedConversation> {
  const pending = options.pendingId ? await getPendingRecording(options.pendingId) : null;
  const durationSec = (options.durationMs ?? pending?.durationMs ?? undefined)
    ? (options.durationMs ?? pending!.durationMs)! / 1000
    : await estimateDurationSec(uri);

  let resume = pending?.resume ?? null;
  if (pending && shouldPollExistingJob(pending)) {
    try {
      return await poll(pending.processingJobId!, durationSec, options.onProgress, options.onPreview);
    } catch (cause) {
      // A first attempt reports its own failure. On a retry (the last attempt
      // left an error), a job that already failed on the server just means
      // "start again", from its saved transcript when there is one.
      if (!pending.lastError || !(cause instanceof ProcessingFailedError)) throw cause;
      if (cause.resume) {
        resume = cause.resume;
        // Saved first, so it survives even if the retry below fails too.
        await updatePendingUploadState(pending.id, { resume });
      }
    }
  }

  if (resume && options.pendingId) {
    const jobId = await resumeFromTranscript(resume);
    if (jobId) {
      // The transcript stays saved until the memory is: if this job is lost
      // or fails, Continue can send it again.
      await updatePendingUploadState(options.pendingId, {
        processingJobId: jobId,
        lastError: null,
        errorKind: null,
      });
      options.onProgress?.(TRANSCRIPT_READY_PROGRESS);
      return poll(jobId, durationSec, options.onProgress, options.onPreview, TRANSCRIPT_READY_PROGRESS);
    }
    // Refused for good: drop it so the next Continue doesn't try it first again.
    await updatePendingUploadState(options.pendingId, { resume: null });
  }

  options.onProgress?.(UPLOAD_PROGRESS_START);
  const reuseUpload = pending ? shouldReuseUploadSession(pending) : true;
  const { jobId } = await startProcessing(
    uri,
    reuseUpload
      ? options
      : { ...options, resumeUploadId: null, startPartIndex: 0 },
  );
  options.onProgress?.(QUEUED_PROGRESS);
  return poll(jobId, durationSec, options.onProgress, options.onPreview);
}

/** Where a resumed job starts: speech-to-text is already done. */
const TRANSCRIPT_READY_PROGRESS = 70;

/**
 * Queue understanding on the transcript a failed job handed back, sent
 * exactly as received. Null when the server refuses it (400: e.g. the signing
 * key changed), so the caller uploads the audio instead.
 */
async function resumeFromTranscript(resume: ProcessingResume): Promise<string | null> {
  const response = await fetchWithAuth(`${API_URL}/v1/conversations/process/resume`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      transcript: resume.transcript,
      carriedMicros: resume.carriedMicros,
      receipt: resume.receipt,
    }),
  });
  if (response.status === 400) return null;
  if (!response.ok) throw await readApiError(response, "Could not resume processing");
  const queued = (await response.json()) as ProcessingJobState;
  return queued.status === "queued" ? queued.jobId : null;
}

async function uploadSingle(
  uri: string,
  keyterms: string[],
  durationMs: number,
  onProgress?: (progress: number) => void,
  attendees: string[] = [],
): Promise<string> {
  onProgress?.(UPLOAD_PROGRESS_START);
  const form = new FormData();
  form.append("audio", {
    uri,
    name: `conversation-${Date.now()}.m4a`,
    type: "audio/mp4",
  } as unknown as Blob);
  form.append("durationMs", String(durationMs));
  if (keyterms.length) {
    form.append("keyterms", JSON.stringify(keyterms));
  }
  if (attendees.length) {
    form.append("attendees", JSON.stringify(attendees));
  }

  const response = await withRetries(() => fetchWithAuth(`${API_URL}/v1/conversations/process`, {
    method: "POST",
    body: form,
  }));
  if (!response.ok) throw await readApiError(response, "Processing failed");
  const queued = (await response.json()) as ProcessingJobState;
  if (queued.status !== "queued") throw new Error("The processing job was not queued");
  onProgress?.(UPLOAD_PROGRESS_MAX);
  return queued.jobId;
}

async function uploadPartFile(
  FileSystem: typeof import("expo-file-system/legacy"),
  chunkUri: string,
  params: {
    uploadId: string;
    partIndex: number;
    partCount: number;
    offset: number;
    partLength: number;
    onProgress?: (progress: number) => void;
  },
): Promise<void> {
  const url = `${API_URL}/v1/conversations/process/upload/part`;
  const send = (bearer: string) => FileSystem.createUploadTask(
    url,
    chunkUri,
    {
      httpMethod: "POST",
      headers: { Authorization: `Bearer ${bearer}` },
      uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      fieldName: "part",
      mimeType: "application/octet-stream",
      parameters: {
        uploadId: params.uploadId,
        partIndex: String(params.partIndex),
        offset: String(params.offset),
      },
    },
    (data) => {
      const expected = data.totalBytesExpectedToSend || params.partLength;
      const fraction = expected > 0 ? Math.min(1, data.totalBytesSent / expected) : 0;
      params.onProgress?.(uploadPartProgress(params.partIndex + fraction, params.partCount));
    },
  ).uploadAsync();

  const token = await accessToken();
  if (!token) throw new SignInRequiredError();
  let result = await send(token);
  if (result?.status === 401) {
    // Same expired-token case fetchWithAuth handles; native upload tasks bypass fetch.
    const fresh = await refreshAccessToken().catch(() => null);
    if (fresh && fresh !== token) result = await send(fresh);
  }
  const status = result?.status ?? 0;
  if (status < 200 || status >= 300) {
    throw new Error(result?.body || `Upload part failed (${status || "network"})`);
  }
}

async function uploadMultipart(
  uri: string,
  totalBytes: number,
  keyterms: string[],
  durationMs: number,
  options: ProcessRecordingOptions,
): Promise<{ jobId: string; uploadId: string; lastPartIndex: number }> {
  const FileSystem = await import("expo-file-system/legacy");
  let uploadId = options.resumeUploadId ?? null;
  let startPart = options.startPartIndex ?? 0;
  let partSize = UPLOAD_PART_BYTES;

  if (!uploadId) {
    const initResponse = await withRetries(() => fetchWithAuth(`${API_URL}/v1/conversations/process/upload/init`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: `conversation-${Date.now()}.m4a`,
        mimetype: "audio/mp4",
        totalBytes,
        durationMs,
        keyterms,
      }),
    }));
    if (!initResponse.ok) throw await readApiError(initResponse, "Upload init failed");
    const initPayload = (await initResponse.json()) as {
      uploadId: string;
      partSizeBytes?: number;
    };
    uploadId = initPayload.uploadId;
    if (initPayload.partSizeBytes && initPayload.partSizeBytes > 0) {
      partSize = initPayload.partSizeBytes;
    }
    startPart = 0;
    if (options.pendingId) {
      await updatePendingUploadState(options.pendingId, {
        uploadId,
        uploadPartIndex: 0,
        lastError: null,
      });
    }
  }

  const partCount = Math.ceil(totalBytes / partSize);
  options.onProgress?.(uploadPartProgress(startPart, partCount));
  for (let partIndex = startPart; partIndex < partCount; partIndex += 1) {
    options.onProgress?.(uploadPartProgress(partIndex, partCount));
    const offset = partIndex * partSize;
    const length = Math.min(partSize, totalBytes - offset);
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
      position: offset,
      length,
    });
    const chunkUri = `${FileSystem.cacheDirectory ?? ""}upload-${uploadId}-${partIndex}.bin`;
    await FileSystem.writeAsStringAsync(chunkUri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });

    try {
      await withRetries(() => uploadPartFile(FileSystem, chunkUri, {
        uploadId: uploadId!,
        partIndex,
        partCount,
        offset,
        partLength: length,
        ...(options.onProgress ? { onProgress: options.onProgress } : {}),
      }));
    } finally {
      await FileSystem.deleteAsync(chunkUri, { idempotent: true });
    }

    if (options.pendingId) {
      await updatePendingUploadState(options.pendingId, {
        uploadId,
        uploadPartIndex: partIndex + 1,
      });
    }
    options.onProgress?.(uploadPartProgress(partIndex + 1, partCount));
  }
  options.onProgress?.(UPLOAD_PROGRESS_MAX);

  const completeResponse = await withRetries(() => fetchWithAuth(
    `${API_URL}/v1/conversations/process/upload/complete`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uploadId, attendees: options.attendees ?? [] }),
    },
  ));
  if (!completeResponse.ok) throw await readApiError(completeResponse, "Upload complete failed");
  const queued = (await completeResponse.json()) as ProcessingJobState;
  if (queued.status !== "queued") throw new Error("The processing job was not queued");
  return { jobId: queued.jobId, uploadId: uploadId!, lastPartIndex: partCount };
}

/** Polls any processing job (recordings and Google Meet imports) until it finishes. */
export function pollProcessingJob(
  jobId: string,
  options: Pick<ProcessRecordingOptions, "onProgress" | "onPreview"> & { durationSec?: number } = {},
): Promise<ProcessedConversation> {
  return poll(jobId, options.durationSec, options.onProgress, options.onPreview);
}

async function poll(
  jobId: string,
  durationSec?: number,
  onProgress?: (progress: number) => void,
  onPreview?: (preview: ProcessingPreview) => void,
  queuedProgress = QUEUED_PROGRESS,
): Promise<ProcessedConversation> {
  let lastPreviewKey = "";
  const deadline = Date.now() + computePollDeadlineMs(durationSec);
  while (Date.now() < deadline) {
    await sleep(1_250);
    const response = await fetchWithAuth(`${API_URL}/v1/conversations/process/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId }),
    });
    if (!response.ok) throw await readApiError(response, "Could not check processing");
    const state = (await response.json()) as ProcessingJobState;
    if (state.status === "queued") {
      onProgress?.(queuedProgress);
    }
    if (state.status === "processing" && typeof state.progress === "number") {
      onProgress?.(Math.max(queuedProgress, state.progress));
    }
    if (state.status === "processing" && state.preview) {
      const key = `${state.preview.summary ?? ""}|${state.preview.transcript.length}`;
      if (key !== lastPreviewKey) {
        lastPreviewKey = key;
        onPreview?.(state.preview);
      }
    }
    if (state.status === "complete") return state.result;
    if (state.status === "failed") throw new ProcessingFailedError(state.error, jobId, state.resume ?? null);
  }
  throw new Error("Processing timed out. Your local recording was kept.");
}
