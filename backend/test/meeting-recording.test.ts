import { LimitReachedException } from "../src/plan/plan.service.js";
import { HttpException } from "@nestjs/common";
import { beforeEach, describe, expect, it } from "vitest";
import type { ProcessedConversation, ProcessingJobState, RecordingMeetingRef } from "../src/contracts.js";
import { parseGenericWebhook, SimulatedBotProvider, type BotEvent, type BotProvider } from "../src/meetings/bot-provider.js";
import {
  MeetingRecordingService,
  recordingConfig,
  type MeetingResolver,
  type RecordingConfig,
  type ResolvedMeeting,
} from "../src/meetings/meeting-recording.service.js";
import { artifactHostAllowed, resolveAdhocMeeting, resolveManualMeeting } from "../src/meetings/meeting-resolver.js";
import {
  canAdvance,
  parseMeetUrl,
  processingJobIdFor,
  type RecordingSession,
} from "../src/meetings/recording-session.js";
import { InMemoryRecordingStore } from "../src/meetings/recording.store.js";
import { rowToSession, sessionToRow } from "../src/meetings/supabase-recording.store.js";
import { isProcessingJobId } from "../src/processing/job-capability.js";
import type { ProcessingJob } from "../src/processing/processing-queue.service.js";

const ALICE = "11111111-1111-4111-8111-111111111111";
const MALLORY = "22222222-2222-4222-8222-222222222222";
const DEVICE = "macbook-0001";

const result = { schemaVersion: 2, title: "Weekly sync" } as ProcessedConversation;

class FakeProcessing {
  readonly jobs = new Map<string, ProcessingJobState>();
  readonly enqueued: Array<{ data: ProcessingJob; payer: { userId: string }; jobId: string }> = [];
  failNext: Error | null = null;

  async enqueue(data: ProcessingJob, payer: { userId: string }, options: { jobId: string }): Promise<string> {
    if (this.failNext) {
      const error = this.failNext;
      this.failNext = null;
      throw error;
    }
    this.enqueued.push({ data, payer, jobId: options.jobId });
    if (!this.jobs.has(options.jobId)) this.jobs.set(options.jobId, { status: "queued", jobId: options.jobId });
    return options.jobId;
  }

  async peekState(jobId: string): Promise<ProcessingJobState> {
    return this.jobs.get(jobId) ?? { status: "failed", jobId, error: "Processing job expired or was not found" };
  }

  complete(jobId: string) {
    this.jobs.set(jobId, { status: "complete", jobId, result });
  }

  fail(jobId: string, error = "Transcription provider returned 503") {
    this.jobs.set(jobId, { status: "failed", jobId, error });
  }
}

class FakeResolver implements MeetingResolver {
  meetings = new Map<string, ResolvedMeeting>();
  async resolve(_userId: string, ref: RecordingMeetingRef): Promise<ResolvedMeeting> {
    if (ref.kind === "manual") return resolveManualMeeting(ref);
    if (ref.kind === "adhoc") return resolveAdhocMeeting(ref, clock);
    const meeting = this.meetings.get(ref.eventId);
    if (!meeting) throw new Error("not found");
    return meeting;
  }
}

function code(error: unknown): string | undefined {
  return error instanceof HttpException ? (error.getResponse() as { code?: string }).code : undefined;
}

async function rejectsWith(promise: Promise<unknown>, expected: string) {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(code(error) ?? String(error)).toBe(expected);
}

let clock: Date;
let store: InMemoryRecordingStore;
let provider: SimulatedBotProvider;
let processing: FakeProcessing;
let removed: string[];
let service: MeetingRecordingService;
let downloads: string[];

const meeting: RecordingMeetingRef = { kind: "calendar", eventId: "evt_1" };
const config: RecordingConfig = { ...recordingConfig({}), botEnabled: true, desktopEnabled: true };

type PlansDep = {
  can(userId: string, feature: "bot"): Promise<boolean>;
  assertUsage?(userId: string, metric: "bot_meetings", adding: number): Promise<void>;
  recordUsage?(userId: string, metric: "bot_meetings", amount: number, key: string): Promise<void>;
};

function build(overrides: Partial<RecordingConfig> = {}, plans?: PlansDep) {
  const resolver = new FakeResolver();
  resolver.meetings.set("evt_1", {
    occurrenceKey: "cal:evt_1",
    title: "Weekly sync",
    meetingUrl: "https://meet.google.com/abc-defg-hij",
    startAt: "2026-11-11T10:30:00.000Z",
    endAt: "2026-11-11T11:30:00.000Z",
  });
  resolver.meetings.set("evt_no_link", {
    occurrenceKey: "cal:evt_no_link",
    title: "In person",
    meetingUrl: null,
    startAt: "2026-11-11T10:30:00.000Z",
    endAt: "2026-11-11T11:30:00.000Z",
  });
  service = new MeetingRecordingService({
    store,
    provider,
    processing,
    results: { remove: async (jobId) => { removed.push(jobId); processing.jobs.delete(jobId); } },
    meetings: resolver,
    artifacts: {
      downloadAudio: async (url) => {
        downloads.push(url);
        return { audioPath: "/tmp/x/input.recording", directory: "/tmp/x" };
      },
    },
    uploads: {
      assemble: async (uploadId) => ({ audioPath: `/tmp/${uploadId}/a.m4a`, directory: `/tmp/${uploadId}`, mimetype: "audio/mp4", durationMs: 60_000 }),
    },
    config: { ...config, ...overrides },
    ...(plans ? { plans } : {}),
    now: () => clock,
  });
}

beforeEach(() => {
  clock = new Date("2026-11-11T10:00:00.000Z");
  store = new InMemoryRecordingStore(() => clock);
  provider = new SimulatedBotProvider();
  processing = new FakeProcessing();
  removed = [];
  downloads = [];
  build();
});

const at = (iso: string) => {
  clock = new Date(iso);
};

async function onlySession(): Promise<RecordingSession> {
  const sessions = [...store.sessions.values()];
  expect(sessions).toHaveLength(1);
  return sessions[0]!;
}

function event(session: RecordingSession, status: BotEvent["status"], id: string, reason: string | null = null): BotEvent {
  return { eventId: id, botId: session.botId!, externalKey: null, status, reason, occurredAt: clock.toISOString() };
}

async function startBot(key = "start-key-1") {
  return service.start(ALICE, meeting, { method: "bot", video: false, deviceId: null, idempotencyKey: key });
}

async function registerDesktop(permissions = { microphone: true, systemAudio: true, screen: true }) {
  await service.heartbeat(ALICE, DEVICE, { name: "MacBook", platform: "macos", appVersion: "0.1.0", permissions });
}

describe("recording preferences", () => {
  it("defaults to no automatic capture and inherits an explicit default", async () => {
    expect(await service.getPreference(ALICE, meeting)).toMatchObject({ method: "skip", inherited: true });
    await service.setDefaultPreference(ALICE, { method: "bot", video: true, deviceId: null });
    expect(await service.getPreference(ALICE, meeting)).toMatchObject({ method: "bot", video: true, inherited: true });
  });

  it("schedules a bot ahead of the start and sends exactly one when due", async () => {
    const { session } = await service.setPreference(ALICE, meeting, { method: "bot", video: false, deviceId: null });
    expect(session?.capture).toMatchObject({ state: "scheduled", dispatchAt: "2026-11-11T10:29:00.000Z" });

    expect(await service.dispatchDue()).toBe(0);
    expect(provider.bots.size).toBe(0);

    at("2026-11-11T10:29:05.000Z");
    await service.dispatchDue();
    await service.dispatchDue();
    expect(provider.bots.size).toBe(1);
    expect((await onlySession()).captureState).toBe("connecting");
  });

  it("skip cancels the pending dispatch so no bot joins later", async () => {
    await service.setPreference(ALICE, meeting, { method: "bot", video: false, deviceId: null });
    const { session } = await service.setPreference(ALICE, meeting, { method: "skip", video: false, deviceId: null });
    expect(session).toBeNull();
    at("2026-11-11T10:31:00.000Z");
    await service.dispatchDue();
    expect(provider.bots.size).toBe(0);
    expect((await onlySession()).captureState).toBe("cancelled");
  });

  it("re-saving the same choice keeps the one scheduled session", async () => {
    await service.setPreference(ALICE, meeting, { method: "bot", video: false, deviceId: null });
    await service.setPreference(ALICE, meeting, { method: "bot", video: false, deviceId: null });
    await onlySession();
  });

  it("refuses bots for meetings without a Meet link and when bot dispatch is off", async () => {
    await rejectsWith(
      service.setPreference(ALICE, { kind: "calendar", eventId: "evt_no_link" }, { method: "bot", video: false, deviceId: null }),
      "unsupported_meeting",
    );
    build({ botEnabled: false });
    await rejectsWith(startBot(), "bot_unavailable");
  });
});

describe("starting and dispatching bots", () => {
  it("dedupes repeated and simultaneous starts to one session and one bot", async () => {
    const first = await startBot("same-key-123");
    const again = await startBot("same-key-123");
    const [x, y] = await Promise.all([startBot("other-key-1"), startBot("other-key-2")]);
    expect(new Set([first.id, again.id, x.id, y.id]).size).toBe(1);
    expect(provider.bots.size).toBe(1);
  });

  it("reconciles a provider timeout after create instead of sending a second bot", async () => {
    provider.createFailures.push("timeout_after_create");
    const started = await startBot();
    expect(started.capture).toMatchObject({ state: "dispatching", error: "dispatch_uncertain" });
    expect(provider.bots.size).toBe(1);

    at("2026-11-11T10:00:31.000Z"); // lease expired
    await service.dispatchDue();
    const session = await onlySession();
    expect(session.captureState).toBe("connecting");
    expect(session.botId).toBe([...provider.bots.keys()][0]);
    expect(provider.bots.size).toBe(1);
  });

  it("retries when the provider timed out before creating anything", async () => {
    provider.createFailures.push("timeout_before_create");
    await startBot();
    expect(provider.bots.size).toBe(0);
    at("2026-11-11T10:00:31.000Z");
    await service.dispatchDue();
    expect(provider.bots.size).toBe(1);
    expect((await onlySession()).captureState).toBe("connecting");
  });

  it("fails clearly when the provider rejects, and when the start was missed", async () => {
    provider.createFailures.push("rejected");
    const rejected = await startBot();
    expect(rejected.capture).toMatchObject({ state: "failed", error: "invalid_meeting_url" });

    store.sessions.clear();
    await service.setPreference(ALICE, meeting, { method: "bot", video: false, deviceId: null });
    at("2026-11-11T11:45:00.000Z"); // backend was down through the whole meeting
    await service.dispatchDue();
    expect((await onlySession()).captureState).toBe("failed");
    expect((await onlySession()).captureError).toBe("missed_start");
    expect(provider.bots.size).toBe(0);
  });

  it("makes a bot leave when the session is cancelled while it is being created", async () => {
    const original = provider.createBot.bind(provider);
    provider.createBot = async (input) => {
      const created = await original(input);
      const pending = [...store.sessions.values()][0]!;
      await service.stop(ALICE, pending.id);
      return created;
    };
    await startBot();
    const session = await onlySession();
    expect(session.captureState).toBe("cancelled");
    expect([...provider.bots.values()][0]?.left).toBe(true);
  });

  it("does not swap recorders mid-recording", async () => {
    await startBot();
    const session = await onlySession();
    await service.handleProviderEvent(event(session, "recording", "e1"));
    await registerDesktop();
    await rejectsWith(
      service.start(ALICE, meeting, { method: "desktop", video: false, deviceId: DEVICE, idempotencyKey: "desk-key-1" }),
      "recording_in_progress",
    );
    await rejectsWith(
      service.setPreference(ALICE, meeting, { method: "desktop", video: false, deviceId: DEVICE }),
      "recording_in_progress",
    );
  });
});

describe("provider events", () => {
  async function recordingSession() {
    await startBot();
    const session = await onlySession();
    provider.artifacts.set(session.botId!, {
      kind: "transcript",
      transcript: SimulatedBotProvider.sampleTranscript("Weekly sync"),
      expiresAt: null,
    });
    return session;
  }

  it("ignores duplicate and out-of-order callbacks and processes once", async () => {
    const session = await recordingSession();
    expect(await service.handleProviderEvent(event(session, "waiting_admission", "e1"))).toBe("applied");
    expect(await service.handleProviderEvent(event(session, "recording", "e2"))).toBe("applied");
    expect(await service.handleProviderEvent(event(session, "joining", "e0"))).toBe("stale");
    expect(await service.handleProviderEvent(event(session, "recording", "e2"))).toBe("duplicate");
    expect(await service.handleProviderEvent(event(session, "ended", "e3"))).toBe("applied");
    expect(await service.handleProviderEvent(event(session, "ended", "e3"))).toBe("duplicate");
    expect(await service.handleProviderEvent(event(session, "ended", "e4"))).toBe("ignored_terminal");

    expect(processing.enqueued).toHaveLength(1);
    const [job] = processing.enqueued;
    expect(job?.jobId).toBe(processingJobIdFor(session.id, 1));
    expect(job?.payer).toEqual({ userId: ALICE });
    expect(job?.data).toMatchObject({ kind: "transcript", resultTtlMs: config.resultTtlMs });
  });

  it("finds the session from the external key when the event beats the bot id", async () => {
    provider.createFailures.push("timeout_after_create");
    await startBot();
    const session = await onlySession();
    const bot = [...provider.bots.values()][0]!;
    const outcome = await service.handleProviderEvent({
      eventId: "early",
      botId: bot.botId,
      externalKey: bot.externalKey,
      status: "waiting_admission",
      reason: null,
      occurredAt: clock.toISOString(),
    });
    expect(outcome).toBe("applied");
    expect(await store.getSession(session.id)).toMatchObject({ botId: bot.botId, captureState: "waiting_admission" });
  });

  it("reports admission denied without processing anything", async () => {
    const session = await recordingSession();
    await service.handleProviderEvent(event(session, "waiting_admission", "e1"));
    await service.handleProviderEvent(event(session, "ended", "e2", "admission_denied"));
    expect(await service.get(ALICE, session.id)).toMatchObject({
      capture: { state: "failed", error: "admission_denied" },
      processing: { state: "not_started" },
    });
    expect(processing.enqueued).toHaveLength(0);
  });

  it("keeps the recording when transcription fails and retries without re-recording", async () => {
    const session = await recordingSession();
    await service.handleProviderEvent(event(session, "recording", "e1"));
    await service.handleProviderEvent(event(session, "ended", "e2"));
    processing.fail(processingJobIdFor(session.id, 1));

    const failed = await service.get(ALICE, session.id);
    expect(failed.capture.state).toBe("captured");
    expect(failed.processing.state).toBe("failed");

    const retried = await service.retryProcessing(ALICE, session.id);
    expect(retried.processing).toMatchObject({ state: "queued", jobId: processingJobIdFor(session.id, 2) });
    expect(processing.enqueued.map((item) => item.jobId)).toEqual([
      processingJobIdFor(session.id, 1),
      processingJobIdFor(session.id, 2),
    ]);
    expect(provider.bots.size).toBe(1);
  });

  it("records a failed enqueue (e.g. insufficient balance) as a retryable processing failure", async () => {
    const session = await recordingSession();
    await service.handleProviderEvent(event(session, "recording", "e1"));
    processing.failNext = new HttpException("Insufficient balance", 402);
    await service.handleProviderEvent(event(session, "ended", "e2"));
    expect(await service.get(ALICE, session.id)).toMatchObject({
      capture: { state: "captured" },
      processing: { state: "failed", error: expect.stringMatching(/balance/) },
    });
  });

  it("re-enqueues a lost processing intent with the same job id", async () => {
    const session = await recordingSession();
    await service.handleProviderEvent(event(session, "recording", "e1"));
    provider.artifacts.delete(session.botId!); // media still being prepared
    await service.handleProviderEvent(event(session, "ended", "e2"));
    expect(processing.enqueued).toHaveLength(0);

    provider.artifacts.set(session.botId!, { kind: "audio", url: "https://media.example/a.mp4", mimetype: "audio/mp4", expiresAt: null });
    at("2026-11-11T10:05:00.000Z");
    await service.recoverProcessing();
    await service.recoverProcessing(); // already queued: nothing to do
    expect(processing.enqueued.map((item) => item.jobId)).toEqual([processingJobIdFor(session.id, 1)]);

    // Queue lost the job (e.g. Redis restart before it ran): same id again, so billing stays single.
    processing.jobs.delete(processingJobIdFor(session.id, 1));
    await service.recoverProcessing();
    expect(processing.enqueued.map((item) => item.jobId)).toEqual([
      processingJobIdFor(session.id, 1),
      processingJobIdFor(session.id, 1),
    ]);
    expect(downloads).toHaveLength(2);
  });

  it("delivers by read → save → acknowledge, surviving a lost response", async () => {
    const session = await recordingSession();
    await service.handleProviderEvent(event(session, "recording", "e1"));
    await service.handleProviderEvent(event(session, "ended", "e2"));
    const jobId = processingJobIdFor(session.id, 1);
    await rejectsWith(service.result(ALICE, session.id), "result_not_ready");
    processing.complete(jobId);

    const first = await service.result(ALICE, session.id);
    const second = await service.result(ALICE, session.id); // first response lost
    expect(second).toEqual(first);
    expect(first.jobId).toBe(jobId);

    await service.acknowledge(ALICE, session.id, jobId);
    const again = await service.acknowledge(ALICE, session.id, jobId);
    expect(again.delivery.state).toBe("acknowledged");
    await rejectsWith(service.acknowledge(ALICE, session.id, processingJobIdFor(session.id, 9)), "stale_attempt");

    // One device saying "saved" doesn't delete the only copies: still readable, media kept.
    expect(provider.deleted.has(session.botId!)).toBe(false);
    expect(removed).toEqual([]);
    expect(await service.result(ALICE, session.id)).toEqual(first);
    expect(await service.purgeAcknowledged()).toBe(0);

    // After the retention window the sweep deletes both, once.
    at(new Date(clock.getTime() + config.ackRetentionMs + 1_000).toISOString());
    expect(await service.purgeAcknowledged()).toBe(1);
    expect(provider.deleted.has(session.botId!)).toBe(true);
    expect(removed).toEqual([jobId]);
    expect(await service.purgeAcknowledged()).toBe(0);
    await rejectsWith(service.result(ALICE, session.id), "result_expired");
    expect((await service.acknowledge(ALICE, session.id, jobId)).delivery.state).toBe("acknowledged");
  });

  it("keeps media for another pass when the provider can't delete it yet", async () => {
    const session = await recordingSession();
    await service.handleProviderEvent(event(session, "recording", "e1"));
    await service.handleProviderEvent(event(session, "ended", "e2"));
    const jobId = processingJobIdFor(session.id, 1);
    processing.complete(jobId);
    await service.acknowledge(ALICE, session.id, jobId);
    at(new Date(clock.getTime() + config.ackRetentionMs + 1_000).toISOString());
    const original = provider.deleteMedia.bind(provider);
    provider.deleteMedia = async () => { throw new Error("provider down"); };
    await service.purgeAcknowledged();
    expect((await store.getSession(session.id))?.mediaPurgedAt).toBeNull();
    provider.deleteMedia = original;
    await service.purgeAcknowledged();
    expect((await store.getSession(session.id))?.mediaPurgedAt).not.toBeNull();
    expect(provider.deleted.has(session.botId!)).toBe(true);
  });

  it("leaves bot media to a backend that has the bot provider", async () => {
    const session = await recordingSession();
    await service.handleProviderEvent(event(session, "recording", "e1"));
    await service.handleProviderEvent(event(session, "ended", "e2"));
    const jobId = processingJobIdFor(session.id, 1);
    processing.complete(jobId);
    await service.acknowledge(ALICE, session.id, jobId);
    at(new Date(clock.getTime() + config.ackRetentionMs + 1_000).toISOString());

    // e.g. a developer machine with RECORDING_BOT_PROVIDER=off sharing the database.
    (service as unknown as { provider: BotProvider | null }).provider = null;
    await service.purgeAcknowledged();
    expect((await store.getSession(session.id))?.mediaPurgedAt).toBeNull();
    expect(removed).toEqual([]);
  });

  it("deletes media and ignores late callbacks for a deleted session", async () => {
    const session = await recordingSession();
    await service.handleProviderEvent(event(session, "recording", "e1"));
    await service.remove(ALICE, session.id);

    const bot = provider.bots.get(session.botId!)!;
    expect(bot.left).toBe(true);
    expect(provider.deleted.has(session.botId!)).toBe(true);
    bot.left = false;
    expect(await service.handleProviderEvent(event(session, "recording", "late1"))).toBe("ignored_terminal");
    expect(bot.left).toBe(true);
    expect(await service.handleProviderEvent(event(session, "ended", "late2"))).toBe("ignored_terminal");
    expect(processing.enqueued).toHaveLength(0);
    await rejectsWith(service.get(ALICE, session.id), "recording_not_found");
  });

  it("hides another account's session", async () => {
    const session = await recordingSession();
    await rejectsWith(service.get(MALLORY, session.id), "recording_not_found");
    await rejectsWith(service.result(MALLORY, session.id), "recording_not_found");
    await rejectsWith(service.stop(MALLORY, session.id), "recording_not_found");
    await rejectsWith(service.remove(MALLORY, session.id), "recording_not_found");
    expect((await store.getSession(session.id))?.deletedAt).toBeNull();
  });

  it("stopping a live bot keeps the partial recording", async () => {
    const session = await recordingSession();
    await service.handleProviderEvent(event(session, "recording", "e1"));
    const stopped = await service.stop(ALICE, session.id);
    expect(stopped.capture.state).toBe("stopping");
    expect(provider.bots.get(session.botId!)?.left).toBe(true);
    await service.handleProviderEvent(event(session, "ended", "e2"));
    expect((await store.getSession(session.id))?.captureState).toBe("captured");
    expect(processing.enqueued).toHaveLength(1);
  });
});

describe("recovering from lost provider callbacks", () => {
  async function quietBot() {
    await startBot();
    const session = await onlySession();
    provider.artifacts.set(session.botId!, {
      kind: "transcript",
      transcript: SimulatedBotProvider.sampleTranscript("Weekly sync"),
      expiresAt: null,
    });
    return session;
  }
  const later = (minutes: number) => at(new Date(clock.getTime() + minutes * 60_000).toISOString());

  it("processes a bot that recorded and ended though only 'joining' ever arrived", async () => {
    const session = await quietBot();
    await service.handleProviderEvent(event(session, "joining", "e1"));
    provider.snapshots.set(session.botId!, { status: "ended", recorded: true, reason: null });

    later(5);
    expect(await service.reconcileBots()).toBe(0); // not quiet long enough yet
    later(10);
    expect(await service.reconcileBots()).toBe(2); // recording, then ended
    expect(await store.getSession(session.id)).toMatchObject({ captureState: "captured", processingState: "queued" });
    expect(processing.enqueued).toHaveLength(1);

    later(30);
    expect(await service.reconcileBots()).toBe(0); // terminal: no longer a candidate
  });

  it("captures a stopped bot whose 'ended' callback was lost", async () => {
    const session = await quietBot();
    await service.handleProviderEvent(event(session, "recording", "e1"));
    await service.stop(ALICE, session.id);
    provider.snapshots.set(session.botId!, { status: "ended", recorded: true, reason: null });
    later(11);
    await service.reconcileBots();
    expect((await store.getSession(session.id))?.captureState).toBe("captured");
    expect(processing.enqueued).toHaveLength(1);
  });

  it("fails a bot that ended without ever recording, and leaves live bots alone", async () => {
    const session = await quietBot();
    provider.snapshots.set(session.botId!, { status: "joining", recorded: false, reason: null });
    later(11);
    await service.reconcileBots();
    expect((await store.getSession(session.id))?.captureState).toBe("connecting");

    provider.snapshots.set(session.botId!, { status: "ended", recorded: false, reason: "admission_denied" });
    later(6); // past the per-session polling gap
    await service.reconcileBots();
    expect(await store.getSession(session.id)).toMatchObject({ captureState: "failed", captureError: "admission_denied" });
    expect(processing.enqueued).toHaveLength(0);
  });

  it("asks the provider about a quiet bot at most every few minutes", async () => {
    const session = await quietBot();
    let calls = 0;
    provider.getBotStatus = async () => { calls += 1; return { status: "recording", recorded: true, reason: null }; };
    later(11);
    await service.reconcileBots();
    expect((await store.getSession(session.id))?.captureState).toBe("recording");
    later(11);
    await service.reconcileBots();
    await service.reconcileBots();
    expect(calls).toBe(2);
  });
});

describe("record now, without a meeting", () => {
  const adhoc = { kind: "adhoc" as const, title: "Recording · 2:15 PM" };

  it("records on this computer with no meeting link, a fresh session each time", async () => {
    await registerDesktop();
    const first = await service.start(ALICE, adhoc, { method: "desktop", video: false, deviceId: DEVICE, idempotencyKey: "now-1" });
    expect(first).toMatchObject({ method: "desktop", title: "Recording · 2:15 PM", meetingUrl: null });
    expect(first.occurrenceKey).toMatch(/^adhoc:/);
    const [assignment] = await service.assignments(ALICE, DEVICE);
    expect(assignment?.session.id).toBe(first.id);

    // Retrying the same request returns the same session; a new request is a new recording.
    const retry = await service.start(ALICE, adhoc, { method: "desktop", video: false, deviceId: DEVICE, idempotencyKey: "now-1" });
    expect(retry.id).toBe(first.id);
    const second = await service.start(ALICE, adhoc, { method: "desktop", video: false, deviceId: DEVICE, idempotencyKey: "now-2" });
    expect(second.id).not.toBe(first.id);
    expect(provider.bots.size).toBe(0);
  });

  it("can't send a bot or be scheduled, since there's no meeting", async () => {
    await registerDesktop();
    await rejectsWith(service.start(ALICE, adhoc, { method: "bot", video: false, deviceId: null, idempotencyKey: "now-bot" }), "record_now_only");
    await rejectsWith(service.setPreference(ALICE, adhoc, { method: "desktop", video: false, deviceId: DEVICE }), "record_now_only");
    await rejectsWith(service.getPreference(ALICE, adhoc), "record_now_only");
  });

  it("names it Recording when the app sends no title", () => {
    expect(resolveAdhocMeeting({ kind: "adhoc" }, new Date("2026-11-30T09:00:00.000Z"), "x")).toEqual({
      occurrenceKey: "adhoc:x", title: "Recording", meetingUrl: null, startAt: "2026-11-30T09:00:00.000Z", endAt: null,
    });
  });
});

describe("desktop recording", () => {
  const desktop = (key = "desk-key-1", video = false) =>
    service.start(ALICE, meeting, { method: "desktop", video, deviceId: DEVICE, idempotencyKey: key });

  it("requires a registered, online computer with permissions and never falls back to a bot", async () => {
    await rejectsWith(desktop(), "device_unknown");
    await registerDesktop({ microphone: true, systemAudio: false, screen: false });
    await rejectsWith(desktop(), "desktop_permission_missing");
    await registerDesktop({ microphone: true, systemAudio: true, screen: false });
    await rejectsWith(desktop("desk-key-2", true), "desktop_permission_missing");

    at("2026-11-11T10:05:00.000Z"); // heartbeat now stale
    await rejectsWith(desktop("desk-key-3"), "desktop_offline");
    expect(store.sessions.size).toBe(0);
    expect(provider.bots.size).toBe(0);
  });

  it("runs claim → record → upload, fencing stale attempts", async () => {
    await registerDesktop();
    const started = await desktop();
    expect(provider.bots.size).toBe(0);

    const [assignment] = await service.assignments(ALICE, DEVICE);
    expect(assignment?.command).toBe("start_at");

    const claimed = await service.claimDesktop(ALICE, started.id, DEVICE);
    expect(claimed.capture).toMatchObject({ state: "connecting", attempt: 1 });
    await rejectsWith(service.claimDesktop(ALICE, started.id, DEVICE), "stale_attempt");
    await rejectsWith(
      service.reportDesktop(ALICE, started.id, { deviceId: "other-device-9", attempt: 1, state: "recording", error: null }),
      "stale_attempt",
    );
    await rejectsWith(
      service.reportDesktop(ALICE, started.id, { deviceId: DEVICE, attempt: 0, state: "recording", error: null }),
      "stale_attempt",
    );
    const recording = await service.reportDesktop(ALICE, started.id, { deviceId: DEVICE, attempt: 1, state: "recording", error: null });
    expect(recording.capture.state).toBe("recording");

    await service.stop(ALICE, started.id);
    expect((await service.assignments(ALICE, DEVICE))[0]?.command).toBe("stop");

    const uploadId = "33333333-3333-4333-8333-333333333333";
    const done = await service.completeDesktop(ALICE, started.id, { deviceId: DEVICE, attempt: 1, uploadId });
    expect(done).toMatchObject({ capture: { state: "captured" }, processing: { state: "queued" } });
    expect(processing.enqueued[0]).toMatchObject({
      jobId: processingJobIdFor(started.id, 1),
      data: { audioPath: `/tmp/${uploadId}/a.m4a`, durationMs: 60_000, resultTtlMs: config.resultTtlMs },
    });
    await rejectsWith(service.completeDesktop(ALICE, started.id, { deviceId: DEVICE, attempt: 1, uploadId }), "stale_attempt");
  });

  it("settles a session whose job finished while nobody was looking", async () => {
    await registerDesktop();
    const started = await desktop();
    await service.claimDesktop(ALICE, started.id, DEVICE);
    await service.completeDesktop(ALICE, started.id, { deviceId: DEVICE, attempt: 1, uploadId: "33333333-3333-4333-8333-333333333333" });
    const jobId = processingJobIdFor(started.id, 1);

    // A view while the job runs moves the row to "processing"; then nobody views it again.
    processing.jobs.set(jobId, { status: "processing", jobId, progress: 40 } as ProcessingJobState);
    await service.get(ALICE, started.id);
    expect((await store.getSession(started.id))?.processingState).toBe("processing");

    processing.complete(jobId);
    at("2026-11-11T10:05:00.000Z");
    await service.recoverProcessing();
    expect((await store.getSession(started.id))?.processingState).toBe("complete");
  });

  it("asks the computer to re-upload after a processing failure", async () => {
    await registerDesktop();
    const started = await desktop();
    await service.claimDesktop(ALICE, started.id, DEVICE);
    await service.completeDesktop(ALICE, started.id, { deviceId: DEVICE, attempt: 1, uploadId: "33333333-3333-4333-8333-333333333333" });
    processing.fail(processingJobIdFor(started.id, 1));
    await service.get(ALICE, started.id);
    await service.retryProcessing(ALICE, started.id);
    expect((await service.assignments(ALICE, DEVICE))[0]?.command).toBe("upload");
    const again = await service.completeDesktop(ALICE, started.id, { deviceId: DEVICE, attempt: 1, uploadId: "44444444-4444-4444-8444-444444444444" });
    expect(again.processing.jobId).toBe(processingJobIdFor(started.id, 2));
  });

  it("shows an offline computer honestly and fails a start it missed", async () => {
    await registerDesktop();
    const live = await desktop();
    await service.claimDesktop(ALICE, live.id, DEVICE);
    at("2026-11-11T10:10:00.000Z");
    await service.superviseDesktop();
    expect(await service.get(ALICE, live.id)).toMatchObject({
      deviceOnline: false,
      capture: { state: "connecting", error: "desktop_offline" },
    });
    expect(provider.bots.size).toBe(0);

    store.sessions.clear();
    at("2026-11-11T10:10:00.000Z");
    await registerDesktop();
    await service.setPreference(ALICE, meeting, { method: "desktop", video: false, deviceId: DEVICE });
    at("2026-11-11T12:00:00.000Z");
    await service.superviseDesktop();
    expect(await onlySession()).toMatchObject({ captureState: "failed", captureError: "desktop_offline" });
  });
});

describe("delivery target", () => {
  const PHONE = "phone-0123456789abcdef";

  it("sends a bot recording to the device that asked for it", async () => {
    const view = await service.start(ALICE, meeting, {
      method: "bot", video: false, deviceId: null, requestingDeviceId: PHONE, idempotencyKey: "bot-target-1",
    });
    expect(view.deliverToDeviceId).toBe(PHONE);
    expect((await onlySession()).deliverTo).toBe(PHONE);
  });

  it("sends a scheduled bot to the device that made the choice", async () => {
    const { session } = await service.setPreference(ALICE, meeting, {
      method: "bot", video: false, deviceId: null, requestingDeviceId: PHONE,
    });
    expect(session?.deliverToDeviceId).toBe(PHONE);
  });

  it("keeps a computer's recording on that computer, whoever asked", async () => {
    await registerDesktop();
    const view = await service.start(ALICE, meeting, {
      method: "desktop", video: false, deviceId: DEVICE, requestingDeviceId: PHONE, idempotencyKey: "desk-target-1",
    });
    expect(view.deliverToDeviceId).toBe(DEVICE);
  });

  it("opens an unsaved recording to any device after the grace period", async () => {
    await service.start(ALICE, meeting, {
      method: "bot", video: false, deviceId: null, requestingDeviceId: PHONE, idempotencyKey: "bot-grace-1",
    });
    const session = await onlySession();
    await service.handleProviderEvent(event(session, "recording", "e1"));
    provider.artifacts.set(session.botId!, { kind: "transcript", transcript: SimulatedBotProvider.sampleTranscript("x"), expiresAt: null });
    await service.handleProviderEvent(event(session, "ended", "e2"));
    processing.complete(processingJobIdFor(session.id, 1));
    expect((await service.get(ALICE, session.id)).deliverToDeviceId).toBe(PHONE); // settles "complete"

    at(new Date(clock.getTime() + config.deliveryGraceMs - 1_000).toISOString());
    expect((await service.get(ALICE, session.id)).deliverToDeviceId).toBe(PHONE);
    at(new Date(clock.getTime() + 2_000).toISOString());
    expect((await service.list(ALICE)).find((item) => item.id === session.id)?.deliverToDeviceId).toBeNull();

    await service.acknowledge(ALICE, session.id, processingJobIdFor(session.id, 1));
    expect((await service.get(ALICE, session.id)).deliverToDeviceId).toBe(PHONE); // saved: back to the record
  });

  it("leaves older clients' recordings for any device", async () => {
    expect((await startBot()).deliverToDeviceId).toBeNull();
  });
});

describe("recording helpers", () => {
  it("never moves backwards or out of a terminal state", () => {
    expect(canAdvance("connecting", "recording")).toBe(true);
    expect(canAdvance("recording", "connecting")).toBe(false);
    expect(canAdvance("recording", "failed")).toBe(true);
    expect(canAdvance("cancelled", "recording")).toBe(false);
    expect(canAdvance("captured", "failed")).toBe(false);
  });

  it("derives stable processing job ids the existing endpoints accept", () => {
    const id = processingJobIdFor("55555555-5555-4555-8555-555555555555", 1);
    expect(isProcessingJobId(id)).toBe(true);
    expect(processingJobIdFor("55555555-5555-4555-8555-555555555555", 1)).toBe(id);
    expect(processingJobIdFor("55555555-5555-4555-8555-555555555555", 2)).not.toBe(id);
  });

  it("validates Meet links, manual meetings and artifact hosts", () => {
    expect(parseMeetUrl("https://meet.google.com/ABC-defg-hij?authuser=0")).toEqual({
      meetCode: "abc-defg-hij",
      url: "https://meet.google.com/abc-defg-hij",
    });
    expect(parseMeetUrl("https://evil.example/meet.google.com/abc-defg-hij")).toBeNull();
    expect(parseMeetUrl("http://meet.google.com/abc-defg-hij")).toBeNull();
    expect(() => resolveManualMeeting({ kind: "manual", meetingUrl: "https://zoom.us/j/1" })).toThrow();
    expect(() =>
      resolveManualMeeting({ kind: "manual", meetingUrl: "https://meet.google.com/abc-defg-hij", startAt: "2026-11-11T10:00:00Z", endAt: "2026-11-11T09:00:00Z" }),
    ).toThrow();
    expect(
      resolveManualMeeting({ kind: "manual", meetingUrl: "https://meet.google.com/abc-defg-hij", startAt: "2026-11-11T10:00:30Z" }).occurrenceKey,
    ).toBe("manual:abc-defg-hij:2026-11-11T10:00");

    expect(artifactHostAllowed("https://cdn.provider.example/a.mp4", ["provider.example"])).toBe(true);
    expect(artifactHostAllowed("https://provider.example.evil.com/a.mp4", ["provider.example"])).toBe(false);
    expect(artifactHostAllowed("http://provider.example/a.mp4", ["provider.example"])).toBe(false);
    expect(artifactHostAllowed("https://169.254.169.254/latest", [])).toBe(false);
  });

  it("allows plain http only from exact internal service names", () => {
    expect(artifactHostAllowed("http://seaweedfs:8333/bucket/a.mp3?X-Amz-Signature=x", [], false, ["seaweedfs"])).toBe(true);
    expect(artifactHostAllowed("http://seaweedfs.evil.com/a.mp3", [], false, ["seaweedfs"])).toBe(false);
    expect(artifactHostAllowed("http://other:8333/a.mp3", [], false, ["seaweedfs"])).toBe(false);
    expect(artifactHostAllowed("http://provider.example/a.mp4", ["provider.example"], false, ["seaweedfs"])).toBe(false);
  });

  it("parses generic webhook events and drops malformed ones", () => {
    const events = parseGenericWebhook({
      events: [
        { id: "e1", botId: "b1", status: "recording", occurredAt: "2026-11-11T10:00:00Z" },
        { id: "e2", botId: "b1", status: "teleported" },
        { botId: "b1", status: "ended" },
      ],
    });
    expect(events).toEqual([
      { eventId: "e1", botId: "b1", externalKey: null, status: "recording", reason: null, occurredAt: "2026-11-11T10:00:00.000Z" },
    ]);
  });

  it("round-trips sessions through Supabase rows", async () => {
    await startBot();
    const session = await onlySession();
    const row = sessionToRow(session);
    expect(row).toMatchObject({ user_id: ALICE, capture_state: "connecting", processing_state: "not_started", deliver_to_device_id: null });
    expect(rowToSession({ ...row, start_at: "2026-11-11T10:30:00+00:00" })).toEqual(session);
  });
});

describe("meeting bot name", () => {
  it("joins as Reweave Notes, the bot account's name", async () => {
    expect(recordingConfig({}).botName).toBe("Reweave Notes");
    await startBot();
    expect([...provider.bots.values()][0]?.botName).toBe("Reweave Notes");
  });
});

describe("Pro gates on the meeting bot", () => {
  let pro: Set<string>;
  beforeEach(() => {
    pro = new Set();
    build({}, { can: async (userId, feature) => feature === "bot" && pro.has(userId) });
  });

  it("refuses to send or schedule a bot on Free", async () => {
    await rejectsWith(service.start(ALICE, meeting, { method: "bot", video: false, deviceId: null, idempotencyKey: "free-1" }), "pro_required");
    await rejectsWith(service.setPreference(ALICE, meeting, { method: "bot", video: false, deviceId: null }), "pro_required");
    await rejectsWith(service.setDefaultPreference(ALICE, { method: "bot", video: false, deviceId: null }), "pro_required");
    expect(provider.bots.size).toBe(0);
  });

  it("keeps skip available on Free", async () => {
    const { session } = await service.setPreference(ALICE, meeting, { method: "skip", video: false, deviceId: null });
    expect(session).toBeNull();
  });

  it("allows the bot on Pro", async () => {
    pro.add(ALICE);
    await service.start(ALICE, meeting, { method: "bot", video: false, deviceId: null, idempotencyKey: "pro-1" });
    await service.dispatchDue();
    expect(provider.bots.size).toBe(1);
  });

  it("doesn't send a scheduled bot after Pro ends", async () => {
    pro.add(ALICE);
    await service.setPreference(ALICE, meeting, { method: "bot", video: false, deviceId: null });
    pro.delete(ALICE);
    at("2026-11-11T10:29:05.000Z");
    await service.dispatchDue();
    expect(provider.bots.size).toBe(0);
    const session = await onlySession();
    expect(session.captureState).toBe("failed");
    expect(session.captureError).toBe("pro_required");
  });

});

describe("bot meeting limits", () => {
  let counted: Map<string, number>;
  let limit: number;
  beforeEach(() => {
    counted = new Map();
    limit = 1;
    build({}, {
      can: async () => true,
      assertUsage: async (_userId, metric, adding) => {
        if (counted.size + adding > limit) throw new LimitReachedException(metric, counted.size, limit);
      },
      recordUsage: async (_userId, _metric, amount, key) => { counted.set(key, amount); },
    });
  });

  it("refuses a bot past the plan's bot_meetings", async () => {
    await service.start(ALICE, meeting, { method: "bot", video: false, deviceId: null, idempotencyKey: "lim-1" });
    await service.dispatchDue();
    expect(counted.size).toBe(1);
    await rejectsWith(service.setDefaultPreference(ALICE, { method: "bot", video: false, deviceId: null }), "limit_reached");
  });

  it("counts a bot once even if the request is retried", async () => {
    limit = 5;
    await service.start(ALICE, meeting, { method: "bot", video: false, deviceId: null, idempotencyKey: "lim-2" });
    await service.start(ALICE, meeting, { method: "bot", video: false, deviceId: null, idempotencyKey: "lim-2" });
    await service.dispatchDue();
    await service.dispatchDue();
    expect(counted.size).toBe(1);
  });

  it("doesn't send a scheduled bot once the limit is used up", async () => {
    await service.setPreference(ALICE, meeting, { method: "bot", video: false, deviceId: null });
    counted.set("bot:elsewhere", 1);
    at("2026-11-11T10:29:05.000Z");
    await service.dispatchDue();
    expect(provider.bots.size).toBe(0);
    const session = await onlySession();
    expect(session.captureState).toBe("failed");
    expect(session.captureError).toBe("limit_reached");
  });

  it("never limits recordings on this computer", async () => {
    limit = 0;
    await registerDesktop();
    await expect(service.start(ALICE, { kind: "adhoc", title: "Now" }, { method: "desktop", video: false, deviceId: DEVICE, idempotencyKey: "desk-lim" })).resolves.toMatchObject({ method: "desktop" });
  });
});

describe("steering a bot that is in the meeting", () => {
  async function recordingBot() {
    const view = await service.start(ALICE, meeting, { method: "bot", video: false, deviceId: null, idempotencyKey: "steer-1" });
    await service.dispatchDue();
    const session = await onlySession();
    await service.handleProviderEvent(event(session, "recording", "ev-rec"));
    return view.id;
  }

  it("pauses and resumes a recording bot, and reports it live", async () => {
    const id = await recordingBot();
    await expect(service.setBotPaused(ALICE, id, true)).resolves.toEqual({ paused: true });
    await expect(service.botLive(ALICE, id)).resolves.toEqual({ paused: true });
    await expect(service.setBotPaused(ALICE, id, false)).resolves.toEqual({ paused: false });
    await expect(service.botLive(ALICE, id)).resolves.toEqual({ paused: false });
  });

  it("refuses to pause a bot that isn't recording, or someone else's", async () => {
    const view = await service.start(ALICE, meeting, { method: "bot", video: false, deviceId: null, idempotencyKey: "steer-2" });
    await rejectsWith(service.setBotPaused(ALICE, view.id, true), "invalid_state");
    await rejectsWith(service.setBotPaused(MALLORY, view.id, true), "recording_not_found");
  });
});
