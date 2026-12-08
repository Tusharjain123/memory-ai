import type { Job } from "bullmq";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProcessingJobState, ProcessingResume } from "../src/contracts.js";
import { recordUsage } from "../src/billing/usage-meter.js";
import type { DeepgramResult } from "../src/processing/deepgram.service.js";
import { ProcessingQueueService, type ProcessingJob } from "../src/processing/processing-queue.service.js";

/* Awkward on purpose: Hinglish/Devanagari, emoji, quotes, newlines, floats
   that don't print "nicely", nested arrays. It must come back identical. */
const transcript = {
  rawTranscript: "Kal tak bhej dunga — \"pakka\" 👍\nनमस्ते",
  language: "multi",
  durationMs: 600_000,
  utterances: [
    { speaker: 0, start: 0.1 + 0.2, end: 1.0000000000000002, text: "Kal tak bhej dunga 👍", confidence: 0.30000000000000004 },
    { speaker: 1, start: 2.5, end: 4, text: "ठीक है, \"done\"\n", confidence: 1e-7 },
  ],
  speakerHints: ["Priya", "Tushar"],
} as unknown as DeepgramResult;

type StoredJob = {
  id: string;
  data: ProcessingJob;
  updateProgress: ReturnType<typeof vi.fn>;
  updateData: ReturnType<typeof vi.fn>;
  getState: () => Promise<string>;
  failedReason: string;
  remove: ReturnType<typeof vi.fn>;
};

function makeJob(id: string, data: ProcessingJob): StoredJob {
  const job: StoredJob = {
    id,
    data,
    updateProgress: vi.fn(),
    // Like BullMQ: job data goes through JSON in Redis.
    updateData: vi.fn(async (next: ProcessingJob) => { job.data = JSON.parse(JSON.stringify(next)) as ProcessingJob; }),
    getState: async () => "failed",
    failedReason: "Understanding failed (429)",
    remove: vi.fn(),
  };
  return job;
}

function setup() {
  const jobs = new Map<string, StoredJob>();
  const wallet = {
    hold: vi.fn(async () => undefined),
    settle: vi.fn(async () => ({ chargedMicros: 1 })),
    release: vi.fn(async () => undefined),
  };
  const ollama = {
    assemble: vi.fn(async (_transcript: DeepgramResult): Promise<unknown> => {
      recordUsage({ llmPromptTokens: 5_000 });
      throw new Error("Understanding failed (429)");
    }),
  };
  const queue = new ProcessingQueueService(
    { transcribe: vi.fn(async () => { recordUsage({ audioSec: 600 }); return transcript; }) } as never,
    ollama as never,
    { remove: vi.fn() } as never,
    { save: vi.fn() } as never,
    wallet as never,
  );
  const add = vi.fn(async (_name: string, data: ProcessingJob, opts: { jobId: string }) => {
    // Queued data is serialized into Redis too.
    jobs.set(opts.jobId, makeJob(opts.jobId, JSON.parse(JSON.stringify(data)) as ProcessingJob));
    return { id: opts.jobId };
  });
  Object.assign(queue, { queue: { getJob: vi.fn(async (id: string) => jobs.get(id)), add } });

  async function failAudioJob(id = "job-audio"): Promise<StoredJob> {
    const job = makeJob(id, {
      audioPath: "/tmp/a/x.m4a",
      directory: "/tmp/a",
      mimetype: "audio/mp4",
      billing: { userId: "u1", holdMicros: 90_000 },
    });
    jobs.set(id, job);
    await expect(queue.runJob(job as unknown as Job<ProcessingJob, { stored: true }>)).rejects.toThrow("429");
    return job;
  }

  async function resumeOf(id: string): Promise<ProcessingResume> {
    const state = await queue.state(id) as Extract<ProcessingJobState, { status: "failed" }>;
    expect(state.status).toBe("failed");
    expect(state.resume).toBeDefined();
    // What the app receives: the HTTP body parsed once, then kept as is.
    return (JSON.parse(JSON.stringify(state)) as typeof state).resume!;
  }

  return { queue, jobs, wallet, ollama, add, failAudioJob, resumeOf };
}

describe("retrying from a transcript the app kept", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "test-server-secret");
    vi.stubEnv("PROCESSING_RESUME_SECRET", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("hands back the exact transcript with its speech-to-text cost when understanding fails", async () => {
    const { wallet, failAudioJob, resumeOf } = setup();
    await failAudioJob();
    expect(wallet.release).toHaveBeenCalled();
    const resume = await resumeOf("job-audio");
    expect(JSON.parse(resume.transcript)).toEqual(transcript);
    // 10 minutes of Deepgram at the default $0.0052/min; failed LLM calls aren't carried.
    expect(resume.carriedMicros).toBe(52_000);
    expect(resume.receipt).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("keeps the failed job, so a poll response lost in transit can be fetched again", async () => {
    const { jobs, failAudioJob, resumeOf } = setup();
    await failAudioJob();
    const first = await resumeOf("job-audio");
    expect(jobs.get("job-audio")!.remove).not.toHaveBeenCalled();
    expect(await resumeOf("job-audio")).toEqual(first);
  });

  it("runs understanding on exactly the transcript the first job produced, and charges the carried cost on success", async () => {
    const { queue, jobs, wallet, ollama, add, failAudioJob, resumeOf } = setup();
    await failAudioJob();
    const resume = await resumeOf("job-audio");

    const resumedId = await queue.resumeFromTranscript(resume, "u1");
    const [, queued] = add.mock.calls[0]!;
    expect(queued).toMatchObject({ kind: "transcript", carriedMicros: 52_000 });
    expect(wallet.hold).toHaveBeenCalledWith("u1", resumedId, expect.any(Number), expect.anything());
    expect((wallet.hold.mock.calls[0] as unknown as [string, string, number])[2]).toBeGreaterThanOrEqual(52_000);

    ollama.assemble.mockImplementationOnce(async () => ({ title: "Standup" }));
    await queue.runJob(jobs.get(resumedId) as unknown as Job<ProcessingJob, { stored: true }>);
    expect(ollama.assemble.mock.calls.at(-1)![0]).toEqual(transcript);
    expect((wallet.settle.mock.calls[0] as unknown as [{ actualMicros: number }])[0].actualMicros).toBe(52_000);
  });

  it("passes the same transcript on when the resumed job fails again, carrying the cost forward", async () => {
    const { queue, jobs, ollama, failAudioJob, resumeOf } = setup();
    await failAudioJob();
    const first = await resumeOf("job-audio");

    const secondId = await queue.resumeFromTranscript(first, "u1");
    await expect(queue.runJob(jobs.get(secondId) as unknown as Job<ProcessingJob, { stored: true }>)).rejects.toThrow("429");
    const second = await resumeOf(secondId);
    expect(JSON.parse(second.transcript)).toEqual(transcript);
    expect(second.carriedMicros).toBe(52_000);

    const thirdId = await queue.resumeFromTranscript(second, "u1");
    ollama.assemble.mockImplementationOnce(async () => ({ title: "Standup" }));
    await queue.runJob(jobs.get(thirdId) as unknown as Job<ProcessingJob, { stored: true }>);
    expect(ollama.assemble.mock.calls.at(-1)![0]).toEqual(transcript);
  });

  it("refuses a changed transcript, a lowered cost, or another account", async () => {
    const { queue, add, failAudioJob, resumeOf } = setup();
    await failAudioJob();
    const resume = await resumeOf("job-audio");
    const edited = resume.transcript.replace("pakka", "maybe");
    await expect(queue.resumeFromTranscript({ ...resume, transcript: edited }, "u1")).rejects.toThrow(/Upload the recording again/);
    await expect(queue.resumeFromTranscript({ ...resume, carriedMicros: 0 }, "u1")).rejects.toThrow(/Upload the recording again/);
    await expect(queue.resumeFromTranscript(resume, "someone-else")).rejects.toThrow(/Upload the recording again/);
    // Re-serializing changes the bytes (spacing), which also fails: the app must send the string as received.
    const reformatted = JSON.stringify(JSON.parse(resume.transcript), null, 2);
    await expect(queue.resumeFromTranscript({ ...resume, transcript: reformatted }, "u1")).rejects.toThrow(/Upload the recording again/);
    expect(add).not.toHaveBeenCalled();
  });

  it("offers no resume when speech-to-text itself failed", async () => {
    const { queue, jobs } = setup();
    Object.assign((queue as unknown as { deepgram: { transcribe: unknown } }).deepgram, {
      transcribe: vi.fn(async () => { throw new Error("Deepgram down"); }),
    });
    const job = makeJob("job-stt", { audioPath: "/a", directory: "/d", mimetype: "audio/mp4", billing: { userId: "u1", holdMicros: 1 } });
    job.failedReason = "Deepgram down";
    jobs.set("job-stt", job);
    await expect(queue.runJob(job as unknown as Job<ProcessingJob, { stored: true }>)).rejects.toThrow("Deepgram down");
    expect(await queue.state("job-stt")).toEqual({ status: "failed", jobId: "job-stt", error: "Deepgram down" });
    expect(job.remove).toHaveBeenCalled();
  });

  it("offers no resume when the server has no signing key", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    const { queue, failAudioJob } = setup();
    await failAudioJob();
    expect(await queue.state("job-audio")).toEqual({ status: "failed", jobId: "job-audio", error: "Understanding failed (429)" });
  });
});
