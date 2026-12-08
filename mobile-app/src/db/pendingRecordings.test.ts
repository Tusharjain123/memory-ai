/// <reference types="node" />
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NodeSqliteDatabase } from "../test/nodeSqlite";

let database: NodeSqliteDatabase;
vi.mock("expo-sqlite", () => ({ openDatabaseAsync: async () => database }));
vi.mock("expo-crypto", () => ({ randomUUID: () => randomUUID() }));
vi.mock("expo-file-system/legacy", () => ({ deleteAsync: async () => undefined }));

describe("pending recording errors", () => {
  beforeEach(() => {
    vi.resetModules();
    database = new NodeSqliteDatabase();
  });

  async function withJob() {
    const pending = await import("./pendingRecordings");
    const item = await pending.createPendingRecording("file:///a.m4a", 60_000);
    await pending.updatePendingUploadState(item.id, { processingJobId: "job-1", uploadId: "u1", uploadPartIndex: 2 });
    return { pending, id: item.id };
  }

  it("stores what kind of blocker stopped processing", async () => {
    const { pending, id } = await withJob();
    await pending.setPendingRecordingError(id, "Sign in with Google… 5,000 free tokens.", { errorKind: "signin", keepJob: true });
    expect(await pending.getPendingRecording(id)).toMatchObject({ errorKind: "signin", lastError: expect.any(String) });
    // Clearing the error clears its kind.
    await pending.updatePendingUploadState(id, { lastError: null });
    expect((await pending.getPendingRecording(id))?.errorKind).toBeNull();
  });

  it("keeps a job the app only lost track of, so a retry checks on it first", async () => {
    const { pending, id } = await withJob();
    await pending.setPendingRecordingError(id, "Could not check processing", { keepJob: true });
    expect(await pending.getPendingRecording(id)).toMatchObject({ processingJobId: "job-1", uploadId: "u1" });
  });

  it("drops a job the server failed and keeps its transcript exactly as received", async () => {
    const { pending, id } = await withJob();
    const resume = {
      transcript: '{"rawTranscript":"Kal tak \\"pakka\\" 👍\\nनमस्ते","start":0.30000000000000004}',
      carriedMicros: 52_000,
      receipt: "sig",
    };
    await pending.setPendingRecordingError(id, "Understanding failed (429)", { resume });
    const saved = await pending.getPendingRecording(id);
    expect(saved).toMatchObject({ processingJobId: null, uploadId: null, uploadPartIndex: null, errorKind: null });
    expect(saved?.resume).toEqual(resume);
    expect(saved?.resume?.transcript).toBe(resume.transcript);

    // A later failure without a transcript (e.g. "job expired") keeps the saved one.
    await pending.setPendingRecordingError(id, "Processing job expired or was not found");
    expect((await pending.getPendingRecording(id))?.resume?.transcript).toBe(resume.transcript);
  });
});
