import { afterEach, describe, expect, it, vi } from "vitest";
import { SINGLE_UPLOAD_MAX_BYTES, UPLOAD_PART_BYTES } from "../utils/processingTimeouts";

const getInfoAsync = vi.fn();
const readAsStringAsync = vi.fn();
const writeAsStringAsync = vi.fn();
const deleteAsync = vi.fn();
const createUploadTask = vi.fn();

vi.mock("expo-file-system/legacy", () => ({
  getInfoAsync,
  readAsStringAsync,
  writeAsStringAsync,
  deleteAsync,
  createUploadTask,
  EncodingType: { Base64: "base64" },
  FileSystemUploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
  cacheDirectory: "file:///cache/",
}));

vi.mock("../db/profile", () => ({ getUserProfile: vi.fn().mockResolvedValue(null) }));
vi.mock("./apiFetch", () => ({
  accessToken: vi.fn().mockResolvedValue("test"),
  refreshAccessToken: vi.fn().mockResolvedValue(null),
  fetchWithAuth: vi.fn((url: string, init: RequestInit = {}) => fetch(url, init)),
  SignInRequiredError: class SignInRequiredError extends Error {},
  readApiError: vi.fn(async (response: Response, fallback: string) => new Error(`${fallback} (${response.status})`)),
}));
vi.mock("../db/insights", () => ({ listPeople: vi.fn().mockResolvedValue([]) }));
vi.mock("../db/pendingRecordings", () => ({
  getPendingRecording: vi.fn(),
  updatePendingUploadState: vi.fn(),
}));

const { getPendingRecording, updatePendingUploadState } = await import("../db/pendingRecordings");
const { startProcessing, processRecording, shouldPollExistingJob, shouldReuseUploadSession } = await import("./processing");

describe("startProcessing upload routing", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("uses single POST for files at or below 50 MB", async () => {
    getInfoAsync.mockResolvedValue({ exists: true, size: SINGLE_UPLOAD_MAX_BYTES });
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "queued",
      jobId: "job-small",
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await startProcessing("file:///small.m4a", { durationMs: 60_000 });

    expect(result).toEqual({ jobId: "job-small", uploadId: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/v1/conversations/process");
  });

  it("uses multipart upload for files above 50 MB", async () => {
    const totalBytes = SINGLE_UPLOAD_MAX_BYTES + 1;
    getInfoAsync.mockResolvedValue({ exists: true, size: totalBytes });
    readAsStringAsync.mockResolvedValue("AAAA");
    writeAsStringAsync.mockResolvedValue(undefined);
    deleteAsync.mockResolvedValue(undefined);

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/upload/init")) {
        return new Response(JSON.stringify({
          uploadId: "upload-1",
          partSizeBytes: UPLOAD_PART_BYTES,
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/upload/complete")) {
        return new Response(JSON.stringify({ status: "queued", jobId: "job-large" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    createUploadTask.mockImplementation((_url: string, _file: string, _options: unknown, onProgress?: (data: { totalBytesSent: number; totalBytesExpectedToSend: number }) => void) => {
      onProgress?.({ totalBytesSent: 2_000_000, totalBytesExpectedToSend: 4_194_304 });
      return {
        uploadAsync: vi.fn().mockResolvedValue({ status: 200, body: "{\"receivedBytes\":4194304}" }),
      };
    });

    const result = await startProcessing("file:///large.m4a", { durationMs: 3_600_000 });

    expect(result).toEqual({ jobId: "job-large", uploadId: "upload-1" });
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls.some((url) => url.includes("/upload/init"))).toBe(true);
    expect(urls.some((url) => url.includes("/upload/complete"))).toBe(true);
    expect(urls.some((url) => url.includes("/upload/part"))).toBe(false);
    expect(createUploadTask).toHaveBeenCalledTimes(Math.ceil(totalBytes / UPLOAD_PART_BYTES));
  });

  it("reports progress before the first multipart part is read", async () => {
    const totalBytes = SINGLE_UPLOAD_MAX_BYTES + 1;
    getInfoAsync.mockResolvedValue({ exists: true, size: totalBytes });
    readAsStringAsync.mockResolvedValue("AAAA");
    writeAsStringAsync.mockResolvedValue(undefined);
    deleteAsync.mockResolvedValue(undefined);

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/upload/init")) {
        return new Response(JSON.stringify({
          uploadId: "upload-1",
          partSizeBytes: UPLOAD_PART_BYTES,
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/upload/complete")) {
        return new Response(JSON.stringify({ status: "queued", jobId: "job-large" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    createUploadTask.mockImplementation((_url: string, _file: string, _options: unknown, onProgress?: (data: { totalBytesSent: number; totalBytesExpectedToSend: number }) => void) => {
      onProgress?.({ totalBytesSent: 1_000_000, totalBytesExpectedToSend: 4_194_304 });
      return {
        uploadAsync: vi.fn().mockResolvedValue({ status: 200, body: "{\"receivedBytes\":4194304}" }),
      };
    });

    const progress: number[] = [];
    await startProcessing("file:///large.m4a", {
      durationMs: 3_600_000,
      onProgress: (value) => progress.push(value),
    });

    expect(progress[0]).toBe(1);
    expect(progress.some((value) => value > 1 && value < 15)).toBe(true);
    expect(progress.some((value) => value >= 15)).toBe(true);
    expect(readAsStringAsync.mock.calls.length).toBeGreaterThan(0);
    expect(createUploadTask).toHaveBeenCalled();
  });
});

describe("failed-job continue", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("checks a known job before uploading again, even after an error", () => {
    expect(shouldPollExistingJob({
      processingJobId: "job-1",
      lastError: null,
    })).toBe(true);
    expect(shouldPollExistingJob({
      processingJobId: "job-1",
      lastError: "Could not check processing",
    })).toBe(true);
    expect(shouldPollExistingJob({
      processingJobId: null,
      lastError: "Upload part failed",
    })).toBe(false);
    expect(shouldReuseUploadSession({
      processingJobId: "job-1",
      lastError: "Transcription failed (408)",
    })).toBe(false);
    expect(shouldReuseUploadSession({
      processingJobId: null,
      lastError: "Upload part failed",
    })).toBe(false);
  });

  it("uploads again when the server failed the old job and kept no transcript", async () => {
    vi.mocked(getPendingRecording).mockResolvedValue({
      id: "pending-1",
      recordingUri: "file:///hour.m4a",
      createdAt: "2026-08-18T00:00:00.000Z",
      lastError: "Transcription failed (408): SLOW_UPLOAD",
      uploadId: "upload-old",
      uploadPartIndex: 3,
      processingJobId: "job-old",
      durationMs: 3_600_000,
      calendarEvent: null,
      errorKind: null,
      resume: null,
    });
    getInfoAsync.mockResolvedValue({ exists: true, size: 1_024 });

    const completeResult = {
      schemaVersion: 1 as const,
      title: "Standup",
      mainGoal: "Ship retry",
      summary: "Shipped the retry path",
      topics: [],
      language: "en",
      durationMs: 3_600_000,
      rawTranscript: "hello",
      cleanTranscript: "hello",
      romanHinglishTranscript: "hello",
      participants: [],
      segments: [],
      decisions: [],
      actionItems: [],
      embeddings: [],
    };

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/process/status")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { jobId?: string };
        if (body.jobId === "job-old") {
          return new Response(JSON.stringify({
            status: "failed",
            jobId: "job-old",
            error: "Transcription failed (408)",
          }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        return new Response(JSON.stringify({
          status: "complete",
          jobId: "job-new",
          result: completeResult,
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.includes("/v1/conversations/process")) {
        return new Response(JSON.stringify({
          status: "queued",
          jobId: "job-new",
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await processRecording("file:///hour.m4a", {
      pendingId: "pending-1",
      durationMs: 3_600_000,
      resumeUploadId: "upload-old",
      startPartIndex: 3,
    });

    expect(result.title).toBe("Standup");
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls[0]).toContain("/process/status");
    expect(urls[1]).toMatch(/\/v1\/conversations\/process$/);
    expect(urls.some((url) => url.includes("/upload/") || url.includes("/resume"))).toBe(false);
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({ jobId: "job-new" });
  });

  it("reports queued jobs as 15% instead of staying at 0%", async () => {
    vi.mocked(getPendingRecording).mockResolvedValue({
      id: "pending-2",
      recordingUri: "file:///hour.m4a",
      createdAt: "2026-08-18T00:00:00.000Z",
      lastError: null,
      uploadId: "upload-1",
      uploadPartIndex: 3,
      processingJobId: "job-live",
      durationMs: 4_200_000,
      calendarEvent: null,
      errorKind: null,
      resume: null,
    });

    const completeResult = {
      schemaVersion: 1 as const,
      title: "Standup",
      mainGoal: "Ship retry",
      summary: "Shipped the retry path",
      topics: [],
      language: "en",
      durationMs: 4_200_000,
      rawTranscript: "hello",
      cleanTranscript: "hello",
      romanHinglishTranscript: "hello",
      participants: [],
      segments: [],
      decisions: [],
      actionItems: [],
      embeddings: [],
    };

    let statusCalls = 0;
    const fetchMock = vi.fn(async () => {
      statusCalls += 1;
      if (statusCalls === 1) {
        return new Response(JSON.stringify({
          status: "queued",
          jobId: "job-live",
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({
        status: "complete",
        jobId: "job-live",
        result: completeResult,
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const progress: number[] = [];
    const result = await processRecording("file:///hour.m4a", {
      pendingId: "pending-2",
      durationMs: 4_200_000,
      onProgress: (value) => progress.push(value),
    });

    expect(result.title).toBe("Standup");
    expect(progress).toContain(15);
  });

  describe("resuming from the transcript the app kept", () => {
    const done = { schemaVersion: 2, title: "Standup" };
    // Exactly as the server sent it; the receipt signs these bytes.
    const kept = {
      transcript: '{"rawTranscript":"Kal tak bhej dunga \\"pakka\\" 👍\\nनमस्ते","utterances":[{"speaker":0,"start":0.30000000000000004}]}',
      carriedMicros: 52_000,
      receipt: "sig",
    };
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    const pending = (overrides: Record<string, unknown> = {}) => ({
      id: "pending-3",
      recordingUri: "file:///hour.m4a",
      createdAt: "2026-08-18T00:00:00.000Z",
      lastError: "Understanding failed (429)",
      uploadId: null,
      uploadPartIndex: null,
      processingJobId: null,
      durationMs: 60_000,
      calendarEvent: null,
      errorKind: null,
      resume: kept,
      ...overrides,
    });

    it("sends the kept transcript back byte for byte instead of uploading", async () => {
      vi.mocked(getPendingRecording).mockResolvedValue(pending());
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/process/resume")) {
          expect(JSON.parse(String(init?.body))).toEqual(kept);
          expect((JSON.parse(String(init?.body)) as typeof kept).transcript).toBe(kept.transcript);
          return json({ status: "queued", jobId: "job-resumed" }, 202);
        }
        if (url.endsWith("/process/status")) return json({ status: "complete", jobId: "job-resumed", result: done });
        throw new Error(`Unexpected fetch: ${url}`);
      });
      vi.stubGlobal("fetch", fetchMock);

      const progress: number[] = [];
      const result = await processRecording("file:///hour.m4a", {
        pendingId: "pending-3",
        onProgress: (value) => progress.push(value),
      });

      expect(result.title).toBe("Standup");
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/upload") || String(url).endsWith("/process"))).toBe(false);
      // The transcript stays saved until the memory is, in case this job fails too.
      expect(updatePendingUploadState).toHaveBeenCalledWith("pending-3", {
        processingJobId: "job-resumed",
        lastError: null,
        errorKind: null,
      });
      expect(progress[0]).toBe(70);
    });

    it("saves the transcript from an old job that failed, then resumes from it straight away", async () => {
      vi.mocked(getPendingRecording).mockResolvedValue(pending({ processingJobId: "job-failed", resume: null, lastError: "Could not check processing" }));
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { jobId?: string; transcript?: string };
        if (url.endsWith("/process/status") && body.jobId === "job-failed") {
          return json({ status: "failed", jobId: "job-failed", error: "Understanding failed (429)", resume: kept });
        }
        if (url.endsWith("/process/resume")) {
          expect(body.transcript).toBe(kept.transcript);
          return json({ status: "queued", jobId: "job-resumed" }, 202);
        }
        if (url.endsWith("/process/status")) return json({ status: "complete", jobId: body.jobId, result: done });
        throw new Error(`Unexpected fetch: ${url}`);
      });
      vi.stubGlobal("fetch", fetchMock);

      const result = await processRecording("file:///hour.m4a", { pendingId: "pending-3" });
      expect(result.title).toBe("Standup");
      expect(updatePendingUploadState).toHaveBeenCalledWith("pending-3", { resume: kept });
      expect(fetchMock.mock.calls.map(([url]) => String(url).split("/v1/")[1])).toEqual([
        "conversations/process/status",
        "conversations/process/resume",
        "conversations/process/status",
      ]);
    });

    it("drops a transcript the server refuses and uploads the audio", async () => {
      vi.mocked(getPendingRecording).mockResolvedValue(pending());
      getInfoAsync.mockResolvedValue({ exists: true, size: 1_024 });
      const fetchMock = vi.fn(async (url: string) => {
        if (url.endsWith("/process/resume")) return json({ message: "can't be used" }, 400);
        if (url.endsWith("/process")) return json({ status: "queued", jobId: "job-new" }, 202);
        if (url.endsWith("/process/status")) return json({ status: "complete", jobId: "job-new", result: done });
        throw new Error(`Unexpected fetch: ${url}`);
      });
      vi.stubGlobal("fetch", fetchMock);

      const result = await processRecording("file:///hour.m4a", { pendingId: "pending-3" });
      expect(result.title).toBe("Standup");
      expect(updatePendingUploadState).toHaveBeenCalledWith("pending-3", { resume: null });
      expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/process"))).toBe(true);
    });

    it("keeps the transcript when resuming is blocked by balance, for the next try", async () => {
      vi.mocked(getPendingRecording).mockResolvedValue(pending());
      vi.stubGlobal("fetch", vi.fn(async () => json({ message: "Not enough tokens" }, 402)));

      await expect(processRecording("file:///hour.m4a", { pendingId: "pending-3" })).rejects.toThrow("(402)");
      expect(updatePendingUploadState).not.toHaveBeenCalledWith("pending-3", expect.objectContaining({ resume: null }));
    });

    it("reports a first attempt's server failure with its transcript instead of retrying on its own", async () => {
      vi.mocked(getPendingRecording).mockResolvedValue(pending({ processingJobId: "job-live", lastError: null, resume: null }));
      vi.stubGlobal("fetch", vi.fn(async () => json({
        status: "failed",
        jobId: "job-live",
        error: "Understanding failed (429)",
        resume: kept,
      })));

      await expect(processRecording("file:///hour.m4a", { pendingId: "pending-3" })).rejects.toMatchObject({
        name: "ProcessingFailedError",
        jobId: "job-live",
        resume: kept,
      });
    });
  });
});
