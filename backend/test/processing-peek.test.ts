import { describe, expect, it, vi } from "vitest";
import type { ProcessedConversation } from "../src/contracts.js";
import { ProcessingQueueService } from "../src/processing/processing-queue.service.js";

const result = { schemaVersion: 2, title: "Sync" } as ProcessedConversation;

function service(job: unknown, peek = vi.fn().mockResolvedValue(result)) {
  const take = vi.fn();
  const remove = vi.fn();
  const instance = new ProcessingQueueService({} as never, {} as never, { remove } as never, { peek, take } as never, {} as never);
  const add = vi.fn().mockResolvedValue({ id: "new" });
  Object.assign(instance, { queue: { getJob: vi.fn().mockResolvedValue(job), add } });
  return { instance, peek, take, remove, add };
}

describe("non-consuming job state for acknowledged delivery", () => {
  it("returns a completed result without deleting it or the job", async () => {
    const jobRemove = vi.fn();
    const { instance, take } = service({ getState: async () => "completed", remove: jobRemove });
    expect(await instance.peekState("j1")).toEqual({ status: "complete", jobId: "j1", result });
    expect(take).not.toHaveBeenCalled();
    expect(jobRemove).not.toHaveBeenCalled();
  });

  it("still serves the stored result after Redis cleaned the job", async () => {
    const { instance } = service(undefined);
    expect(await instance.peekState("j1")).toMatchObject({ status: "complete" });
  });

  it("reports expiry once the stored result is gone", async () => {
    const { instance } = service(undefined, vi.fn().mockResolvedValue(null));
    expect(await instance.peekState("j1")).toMatchObject({ status: "failed", error: expect.stringMatching(/expired/) });
  });
});

describe("idempotent enqueue with a caller-chosen job id", () => {
  it("does not add (or hold funds) twice for the same id and drops the duplicate upload", async () => {
    const { instance, add, remove } = service({ id: "fixed-id" });
    const id = await instance.enqueue(
      { audioPath: "/tmp/a/x.m4a", directory: "/tmp/a", mimetype: "audio/mp4" },
      undefined,
      { jobId: "fixed-id" },
    );
    expect(id).toBe("fixed-id");
    expect(add).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith("/tmp/a");
  });
});
