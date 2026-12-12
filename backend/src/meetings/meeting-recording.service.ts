import { LimitReachedException, ProRequiredException } from "../plan/plan.service.js";
import { Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import type {
  DesktopAssignment,
  ProcessedConversation,
  ProcessingJobState,
  RecordingDeviceView,
  RecordingMeetingRef,
  RecordingMethod,
  RecordingPreferenceView,
  RecordingSessionView,
} from "../contracts";
import type { ProcessingJob } from "../processing/processing-queue.service.js";
import {
  BotProviderRejectedError,
  SimulatedBotProvider,
  type BotEvent,
  type BotProvider,
} from "./bot-provider.js";
import { recordingErrors } from "./recording-errors.js";
import {
  botExternalKey,
  canAdvance,
  DEFAULT_PREFERENCE_KEY,
  deliveryTarget,
  isPending,
  isTerminal,
  parseBotExternalKey,
  processingJobIdFor,
  type CaptureMethod,
  type RecordingDevice,
  type RecordingPreference,
  type RecordingSession,
} from "./recording-session.js";
import type { RecordingStore, SessionPatch } from "./recording.store.js";

export type ResolvedMeeting = {
  occurrenceKey: string;
  title: string;
  meetingUrl: string | null;
  startAt: string;
  endAt: string | null;
};

export interface MeetingResolver {
  resolve(userId: string, ref: RecordingMeetingRef): Promise<ResolvedMeeting>;
}

export type RecordingConfig = {
  botEnabled: boolean;
  desktopEnabled: boolean;
  /** Bots are sent this long before the scheduled start. */
  joinLeadMs: number;
  /** How long a finished memory waits for a device to save it. */
  resultTtlMs: number;
  botName: string;
  leaseMs: number;
  maxDispatchTries: number;
  deviceOnlineMs: number;
  /** Assumed length when the calendar gives no end time. */
  defaultMeetingMs: number;
  /** How long the result and bot media are kept after a device acknowledges. */
  ackRetentionMs: number;
  /** After this long unsaved, a finished recording may go to any of the user's devices. */
  deliveryGraceMs: number;
  /** A bot session this long without an update is checked with the provider directly. */
  botReconcileAfterMs: number;
};

/**
 * The name the bot joins with. Bots sign in to Google Meet as one Workspace account,
 * and Meet shows a signed-in participant under that account's name, so this matches
 * it ("Reweave Notes"); it only shows when a bot joins as a guest.
 */
export const DEFAULT_BOT_NAME = "Reweave Notes";

export function recordingConfig(env: NodeJS.ProcessEnv = process.env): RecordingConfig {
  const num = (raw: string | undefined, fallback: number) => {
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  const provider = env.RECORDING_BOT_PROVIDER?.trim().toLowerCase() || "off";
  return {
    botEnabled: provider !== "off",
    desktopEnabled: env.RECORDING_DESKTOP?.trim().toLowerCase() === "on",
    joinLeadMs: num(env.RECORDING_BOT_JOIN_LEAD_SEC, 60) * 1_000,
    resultTtlMs: num(env.RECORDING_RESULT_TTL_HOURS, 72) * 60 * 60_000,
    botName: env.RECORDING_BOT_NAME?.trim() || DEFAULT_BOT_NAME,
    leaseMs: 60_000,
    maxDispatchTries: 5,
    deviceOnlineMs: 90_000,
    defaultMeetingMs: 2 * 60 * 60_000,
    ackRetentionMs: num(env.RECORDING_ACK_RETENTION_HOURS, 24) * 60 * 60_000,
    deliveryGraceMs: num(env.RECORDING_DELIVERY_GRACE_MIN, 15) * 60_000,
    botReconcileAfterMs: num(env.RECORDING_BOT_RECONCILE_MIN, 10) * 60_000,
  };
}

export type RecordingDeps = {
  store: RecordingStore;
  provider: BotProvider | null;
  processing: {
    enqueue(data: ProcessingJob, payer: { userId: string }, options: { jobId: string }): Promise<string>;
    peekState(jobId: string): Promise<ProcessingJobState>;
  };
  results: { remove(jobId: string): Promise<void> };
  meetings: MeetingResolver;
  artifacts: { downloadAudio(url: string, mimetype: string): Promise<{ audioPath: string; directory: string }> };
  uploads: {
    assemble(uploadId: string): Promise<{ audioPath: string; directory: string; mimetype: string; durationMs: number | null }>;
  };
  config: RecordingConfig;
  /** Pro checks; omitted in tests that don't care about plans. */
  plans?: {
    can(userId: string, feature: "bot"): Promise<boolean>;
    /** Throws LimitReachedException when the plan's bot meetings are used up. */
    assertUsage?(userId: string, metric: "bot_meetings", adding: number): Promise<void>;
    /** Counts a sent bot once per key. */
    recordUsage?(userId: string, metric: "bot_meetings", amount: number, key: string): Promise<void>;
  };
  now?: () => Date;
};

export type DesktopPermissions = RecordingDevice["permissions"];

const CAS_RETRIES = 5;
/** A processing intent this old without a job is not re-enqueued (its result window may be gone). */
const PROCESSING_RECOVERY_WINDOW_MS = 60 * 60_000;
const EXPIRED_JOB = /expired or was not found/;
/** Per session, the provider is asked at most this often while a bot stays quiet. */
const BOT_RECONCILE_EVERY_MS = 5 * 60_000;

/**
 * One flow for every recording method: preference → session → capture
 * (bot or desktop) → artifact → existing processing pipeline → device save →
 * acknowledgement. Capture, processing and delivery states move independently.
 */
export class MeetingRecordingService {
  private readonly logger = new Logger(MeetingRecordingService.name);
  private readonly store: RecordingStore;
  private readonly provider: BotProvider | null;
  private readonly config: RecordingConfig;
  private readonly now: () => Date;
  readonly workerId = `worker_${randomUUID()}`;
  /** Last provider check per session (this instance only; it just spaces out polling). */
  private readonly lastBotCheck = new Map<string, number>();

  constructor(private readonly deps: RecordingDeps) {
    this.store = deps.store;
    this.provider = deps.config.botEnabled ? deps.provider : null;
    this.config = deps.config;
    this.now = deps.now ?? (() => new Date());
  }

  // --- Preferences -------------------------------------------------------

  async getPreference(userId: string, ref: RecordingMeetingRef): Promise<RecordingPreferenceView> {
    if (ref.kind === "adhoc") throw recordingErrors.recordNowOnly();
    const meeting = await this.deps.meetings.resolve(userId, ref);
    return this.effectivePreference(userId, meeting.occurrenceKey);
  }

  async getDefaultPreference(userId: string): Promise<RecordingPreferenceView> {
    return this.effectivePreference(userId, DEFAULT_PREFERENCE_KEY);
  }

  async setDefaultPreference(
    userId: string,
    input: { method: RecordingMethod; video: boolean; deviceId: string | null; requestingDeviceId?: string | null },
  ): Promise<RecordingPreferenceView> {
    await this.assertMethodUsable(userId, input.method, input.deviceId);
    const saved = await this.store.putPreference({
      userId,
      occurrenceKey: DEFAULT_PREFERENCE_KEY,
      method: input.method,
      video: input.video,
      deviceId: input.method === "desktop" ? input.deviceId : null,
      requestedBy: input.requestingDeviceId ?? null,
      updatedAt: this.now().toISOString(),
    });
    return preferenceView(saved, false);
  }

  /**
   * Saves the per-meeting choice and makes the schedule match it: a pending
   * capture with another method is cancelled; a running one must be stopped
   * explicitly (we never swap recorders behind the user's back).
   */
  async setPreference(
    userId: string,
    ref: RecordingMeetingRef,
    input: { method: RecordingMethod; video: boolean; deviceId: string | null; requestingDeviceId?: string | null },
  ): Promise<{ preference: RecordingPreferenceView; session: RecordingSessionView | null }> {
    if (ref.kind === "adhoc") throw recordingErrors.recordNowOnly();
    await this.assertMethodUsable(userId, input.method, input.deviceId);
    const meeting = await this.deps.meetings.resolve(userId, ref);
    if (input.method === "bot" && !meeting.meetingUrl) throw recordingErrors.unsupportedMeeting();
    const preference = await this.store.putPreference({
      userId,
      occurrenceKey: meeting.occurrenceKey,
      method: input.method,
      video: input.video,
      deviceId: input.method === "desktop" ? input.deviceId : null,
      requestedBy: input.requestingDeviceId ?? null,
      updatedAt: this.now().toISOString(),
    });
    const session = await this.reconcileSchedule(userId, meeting, preference);
    return { preference: preferenceView(preference, false), session: session ? await this.view(session) : null };
  }

  private async effectivePreference(userId: string, occurrenceKey: string): Promise<RecordingPreferenceView> {
    const own = await this.store.getPreference(userId, occurrenceKey);
    if (own) return preferenceView(own, false);
    const fallback = occurrenceKey === DEFAULT_PREFERENCE_KEY
      ? null
      : await this.store.getPreference(userId, DEFAULT_PREFERENCE_KEY);
    // Bot auto-join stays off until the user explicitly picks a default.
    return {
      occurrenceKey,
      method: fallback?.method ?? "skip",
      video: fallback?.video ?? false,
      deviceId: fallback?.deviceId ?? null,
      inherited: true,
    };
  }

  private async reconcileSchedule(
    userId: string,
    meeting: ResolvedMeeting,
    preference: RecordingPreference,
  ): Promise<RecordingSession | null> {
    for (let i = 0; i < CAS_RETRIES; i += 1) {
      const active = await this.store.findActiveForOccurrence(userId, meeting.occurrenceKey);
      if (active) {
        if (sameCapture(active, preference)) return active;
        if (!isPending(active.captureState)) {
          if (preference.method === "skip") return active; // Skip affects future capture only.
          throw recordingErrors.inProgress(active.method);
        }
        const cancelled = await this.store.update(active.id, active.version, {
          captureState: "cancelled",
          captureError: "method_changed",
          leaseOwner: null,
          leaseUntil: null,
        });
        if (!cancelled) continue;
        await this.leaveOrphanBot(cancelled);
      }
      if (preference.method === "skip" || this.meetingOver(meeting)) return null;
      const now = this.now();
      const dispatchAt = new Date(
        Math.max(now.getTime(), Date.parse(meeting.startAt) - (preference.method === "bot" ? this.config.joinLeadMs : 0)),
      );
      const inserted = await this.store.insertSession(
        this.newSession(userId, meeting, {
          method: preference.method,
          video: preference.video,
          deviceId: preference.deviceId,
          requestingDeviceId: preference.requestedBy,
          idempotencyKey: null,
          dispatchAt,
        }),
      );
      if (inserted.created || sameCapture(inserted.session, preference)) return inserted.session;
    }
    throw recordingErrors.conflict();
  }

  // --- Sessions ----------------------------------------------------------

  /** Record this meeting now. Repeating the same idempotency key returns the same session. */
  async start(
    userId: string,
    ref: RecordingMeetingRef,
    input: {
      method: CaptureMethod;
      video: boolean;
      deviceId: string | null;
      requestingDeviceId?: string | null;
      idempotencyKey: string;
    },
  ): Promise<RecordingSessionView> {
    // Without a meeting there's nothing for a bot to join: only this computer can record it.
    if (ref.kind === "adhoc" && input.method !== "desktop") throw recordingErrors.recordNowOnly();
    await this.assertMethodUsable(userId, input.method, input.deviceId);
    const meeting = await this.deps.meetings.resolve(userId, ref);
    if (input.method === "bot" && !meeting.meetingUrl) throw recordingErrors.unsupportedMeeting();
    if (this.meetingOver(meeting)) throw recordingErrors.meetingEnded();
    if (input.method === "desktop") await this.assertDeviceReady(userId, input.deviceId, input.video);

    for (let i = 0; i < CAS_RETRIES; i += 1) {
      const inserted = await this.store.insertSession(
        this.newSession(userId, meeting, { ...input, dispatchAt: this.now() }),
      );
      let session = inserted.session;
      if (!inserted.created && session.idempotencyKey !== input.idempotencyKey) {
        if (!sameCapture(session, input)) {
          if (!isPending(session.captureState)) throw recordingErrors.inProgress(session.method);
          const cancelled = await this.store.update(session.id, session.version, {
            captureState: "cancelled",
            captureError: "method_changed",
          });
          if (cancelled) await this.leaveOrphanBot(cancelled);
          continue;
        }
        // Same method already scheduled for later: start it now instead of creating a second one.
        if (session.captureState === "scheduled" && session.dispatchAt > this.now().toISOString()) {
          const moved = await this.store.update(session.id, session.version, { dispatchAt: this.now().toISOString() });
          if (!moved) continue;
          session = moved;
        }
      }
      if (session.method === "bot" && session.captureState === "scheduled") {
        session = (await this.dispatch(session)) ?? session;
      }
      return this.view(session);
    }
    throw recordingErrors.conflict();
  }

  async get(userId: string, sessionId: string): Promise<RecordingSessionView> {
    return this.view(await this.owned(userId, sessionId));
  }

  async list(userId: string, limit = 50): Promise<RecordingSessionView[]> {
    const sessions = await this.store.listForUser(userId, Math.min(Math.max(limit, 1), 100));
    const devices = new Map((await this.store.listDevices(userId)).map((device) => [device.deviceId, device]));
    return Promise.all(sessions.map((session) => this.view(session, devices)));
  }

  /**
   * Stops capture. Pending work is cancelled outright; a running recorder is
   * asked to stop and keeps what it captured so far.
   */
  async stop(userId: string, sessionId: string): Promise<RecordingSessionView> {
    for (let i = 0; i < CAS_RETRIES; i += 1) {
      const session = await this.owned(userId, sessionId);
      if (isTerminal(session.captureState) || session.captureState === "stopping") return this.view(session);
      const pending = isPending(session.captureState);
      const updated = await this.store.update(session.id, session.version, pending
        ? { captureState: "cancelled", captureError: "stopped_by_user", leaseOwner: null, leaseUntil: null }
        : { captureState: "stopping" });
      if (!updated) continue;
      if (pending) await this.leaveOrphanBot(updated);
      else if (updated.method === "bot" && updated.botId) await this.safely("leave bot", () => this.provider?.leave(updated.botId!));
      return this.view(updated);
    }
    throw recordingErrors.conflict();
  }

  /** A live bot session the user can still steer (pause, resume, make it leave). */
  private async liveBot(userId: string, sessionId: string): Promise<RecordingSession & { botId: string }> {
    const session = await this.owned(userId, sessionId);
    if (session.method !== "bot" || !session.botId || session.captureState !== "recording") {
      throw recordingErrors.invalidState("The bot isn't recording in this meeting right now");
    }
    return session as RecordingSession & { botId: string };
  }

  /** Pauses or resumes the bot's recording; it stays in the call. */
  async setBotPaused(userId: string, sessionId: string, paused: boolean): Promise<{ paused: boolean }> {
    const session = await this.liveBot(userId, sessionId);
    if (!this.provider?.setRecordingPaused) throw recordingErrors.botUnavailable();
    await this.provider.setRecordingPaused(session.botId, paused);
    return { paused };
  }

  /** Live bot state the stored session doesn't track (paused). */
  async botLive(userId: string, sessionId: string): Promise<{ paused: boolean }> {
    const session = await this.owned(userId, sessionId);
    if (session.method !== "bot" || !session.botId || session.captureState !== "recording" || !this.provider?.isRecordingPaused) {
      return { paused: false };
    }
    return { paused: await this.provider.isRecordingPaused(session.botId).catch(() => false) };
  }

  /** Deletes the session and its retained media/results; late callbacks can't recreate it. */
  async remove(userId: string, sessionId: string): Promise<void> {
    for (let i = 0; i < CAS_RETRIES; i += 1) {
      const session = await this.owned(userId, sessionId);
      const updated = await this.store.update(session.id, session.version, {
        deletedAt: this.now().toISOString(),
        ...(isTerminal(session.captureState) ? {} : { captureState: "cancelled" as const, captureError: "deleted" }),
        leaseOwner: null,
        leaseUntil: null,
      });
      if (!updated) continue;
      if (updated.method === "bot") {
        if (updated.botId) {
          const botId = updated.botId;
          await this.safely("leave bot", () => this.provider?.leave(botId));
          await this.safely("delete bot media", () => this.provider?.deleteMedia(botId));
        } else {
          await this.leaveOrphanBot(updated);
        }
      }
      if (updated.processingJobId) {
        const jobId = updated.processingJobId;
        await this.safely("delete result", () => this.deps.results.remove(jobId));
      }
      return;
    }
    throw recordingErrors.conflict();
  }

  // --- Delivery ----------------------------------------------------------

  /** Reads the memory without consuming it; the device acknowledges after saving. */
  async result(userId: string, sessionId: string): Promise<{ jobId: string; result: ProcessedConversation }> {
    const session = await this.owned(userId, sessionId);
    // Still readable after an acknowledgement until the retention sweep deletes it,
    // so a device whose save went wrong (or another device) can fetch it again.
    if (session.deliveryState === "acknowledged" && session.mediaPurgedAt) throw recordingErrors.resultExpired();
    if (!session.processingJobId) throw recordingErrors.resultNotReady();
    const state = await this.deps.processing.peekState(session.processingJobId);
    await this.syncProcessing(session, state);
    if (state.status === "complete") return { jobId: state.jobId, result: state.result };
    if (state.status === "failed" && EXPIRED_JOB.test(state.error) && session.processingState === "complete") {
      throw recordingErrors.resultExpired();
    }
    throw recordingErrors.resultNotReady();
  }

  /** Idempotent: repeating it (or acking after a lost response) is harmless. */
  async acknowledge(userId: string, sessionId: string, jobId: string): Promise<RecordingSessionView> {
    for (let i = 0; i < CAS_RETRIES; i += 1) {
      const session = await this.owned(userId, sessionId);
      if (!session.processingJobId || session.processingJobId !== jobId) throw recordingErrors.staleAttempt();
      if (session.deliveryState === "acknowledged") return this.view(session);
      // The result and bot media stay until purgeAcknowledged(): one device saying
      // "saved" is not proof the memory reached the user's other devices.
      const updated = await this.store.update(session.id, session.version, {
        deliveryState: "acknowledged",
        processingState: "complete",
      });
      if (updated) return this.view(updated);
    }
    throw recordingErrors.conflict();
  }

  /** Re-runs AI processing on the retained recording; never re-records. */
  async retryProcessing(userId: string, sessionId: string): Promise<RecordingSessionView> {
    for (let i = 0; i < CAS_RETRIES; i += 1) {
      const session = await this.owned(userId, sessionId);
      if (session.processingJobId && (session.processingState === "queued" || session.processingState === "processing")) {
        await this.syncProcessing(session, await this.deps.processing.peekState(session.processingJobId));
        const fresh = await this.owned(userId, sessionId);
        if (fresh.version !== session.version) continue;
      }
      if (session.captureState !== "captured" || session.processingState !== "failed") {
        throw recordingErrors.invalidState("Only a captured recording whose processing failed can be retried");
      }
      const reset = await this.store.update(session.id, session.version, {
        processingState: "not_started",
        processingError: null,
        deliveryState: "pending",
      });
      if (!reset) continue;
      // Desktop recordings re-upload from the computer's retained segments.
      if (reset.method === "bot") return this.view((await this.startProcessing(reset)) ?? reset);
      return this.view(reset);
    }
    throw recordingErrors.conflict();
  }

  /** Scheduler entry: deletes results and bot media whose post-acknowledgement retention ended. */
  async purgeAcknowledged(limit = 20): Promise<number> {
    const before = new Date(this.now().getTime() - this.config.ackRetentionMs);
    const expired = await this.store.listRetentionExpired(before, limit);
    for (const session of expired) {
      const botId = session.botId;
      // A backend without the bot provider (e.g. a dev machine sharing the
      // database) can't delete bot media, so it must leave these to one that can.
      if (session.method === "bot" && botId && !this.provider) continue;
      if (session.method === "bot" && botId && this.provider) {
        try {
          await this.provider.deleteMedia(botId);
        } catch (error) {
          this.logger.warn(`Could not delete bot media for ${session.id}: ${message(error)}`);
          continue; // Try again next pass rather than marking it purged.
        }
      }
      if (session.processingJobId) {
        const jobId = session.processingJobId;
        await this.safely("delete result", () => this.deps.results.remove(jobId));
      }
      await this.store.update(session.id, session.version, { mediaPurgedAt: this.now().toISOString() });
    }
    return expired.length;
  }

  /**
   * Scheduler entry: bot sessions that went quiet are checked with the provider,
   * so a lost callback (e.g. the provider's webhook queue stalled) can't leave a
   * recording stuck before processing. Applied through the same state machine
   * as callbacks, with deterministic event ids.
   */
  async reconcileBots(limit = 20): Promise<number> {
    const provider = this.provider;
    if (!provider?.getBotStatus) return 0;
    const nowMs = this.now().getTime();
    const quiet = await this.store.listBotsInFlight(new Date(nowMs - this.config.botReconcileAfterMs), limit);
    let applied = 0;
    for (const session of quiet) {
      const botId = session.botId;
      if (!botId) continue;
      const last = this.lastBotCheck.get(session.id);
      if (last !== undefined && nowMs - last < BOT_RECONCILE_EVERY_MS) continue;
      this.lastBotCheck.set(session.id, nowMs);
      try {
        const snapshot = await provider.getBotStatus(botId);
        if (!snapshot?.status) continue;
        const base = { botId, externalKey: botExternalKey(session.id, session.attempt), occurredAt: new Date(nowMs).toISOString() };
        // The "recording" callback may be the one that was lost; without it an
        // ended bot would look like it never recorded and its media would be dropped.
        if (snapshot.recorded && (snapshot.status === "ended" || snapshot.status === "recording")) {
          const outcome = await this.handleProviderEvent({ ...base, eventId: `reconcile:${botId}:recording`, status: "recording", reason: null });
          if (outcome === "applied") applied += 1;
        }
        if (snapshot.status !== "recording") {
          const outcome = await this.handleProviderEvent({
            ...base,
            eventId: `reconcile:${botId}:${snapshot.status}`,
            status: snapshot.status,
            reason: snapshot.reason,
          });
          if (outcome === "applied") applied += 1;
        }
      } catch (error) {
        this.logger.warn(`Could not reconcile bot ${botId} for ${session.id}: ${message(error)}`);
      }
    }
    // Forget sessions that are no longer candidates so the map stays small.
    const live = new Set(quiet.map((item) => item.id));
    for (const id of this.lastBotCheck.keys()) if (!live.has(id)) this.lastBotCheck.delete(id);
    if (applied > 0) this.logger.log(`Reconciled ${applied} bot state change(s) from the provider`);
    return applied;
  }

  // --- Bot dispatch ------------------------------------------------------

  /** Scheduler entry: dispatch due bots and reconcile uncertain ones. */
  async dispatchDue(limit = 20): Promise<number> {
    if (!this.provider) return 0;
    const due = await this.store.listDispatchable(this.now(), limit);
    for (const session of due) {
      await this.dispatch(session).catch((error: unknown) => {
        this.logger.error(`Dispatch of ${session.id} failed: ${message(error)}`);
      });
    }
    return due.length;
  }

  /**
   * Sends (or reconciles) the bot for one attempt. A create that times out
   * may still have produced a bot, so the attempt keeps its external key and
   * the next pass looks it up before ever creating another.
   */
  async dispatch(session: RecordingSession): Promise<RecordingSession | null> {
    const provider = this.provider;
    if (!provider || session.method !== "bot" || session.deletedAt) return null;
    const now = this.now();
    const reconciling = session.captureState === "dispatching";
    if (!reconciling && session.captureState !== "scheduled") return null;
    if (this.meetingOver(session)) {
      const missed = await this.store.update(session.id, session.version, {
        captureState: "failed",
        captureError: "missed_start",
        leaseOwner: null,
        leaseUntil: null,
      });
      if (missed && reconciling) await this.leaveOrphanBot(missed);
      return missed;
    }
    // A bot scheduled while on Pro doesn't join after Pro ends.
    if (!reconciling && this.deps.plans && !(await this.deps.plans.can(session.userId, "bot"))) {
      return this.store.update(session.id, session.version, {
        captureState: "failed",
        captureError: "pro_required",
        leaseOwner: null,
        leaseUntil: null,
      });
    }
    // Nor once the plan's bot meetings for this period are used up.
    if (!reconciling && this.deps.plans?.assertUsage) {
      const limited = await this.deps.plans.assertUsage(session.userId, "bot_meetings", 1).then(() => false, (error: unknown) => {
        if (error instanceof LimitReachedException) return true;
        throw error;
      });
      if (limited) {
        return this.store.update(session.id, session.version, {
          captureState: "failed",
          captureError: "limit_reached",
          leaseOwner: null,
          leaseUntil: null,
        });
      }
    }
    const leased = await this.store.update(session.id, session.version, {
      captureState: "dispatching",
      attempt: reconciling ? session.attempt : session.attempt + 1,
      dispatchTries: reconciling ? session.dispatchTries + 1 : 1,
      leaseOwner: this.workerId,
      leaseUntil: new Date(now.getTime() + this.config.leaseMs).toISOString(),
    });
    if (!leased) return null; // Another worker or a user action got there first.
    const externalKey = botExternalKey(leased.id, leased.attempt);

    if (reconciling) {
      const existing = await provider.findBotByExternalKey(externalKey);
      if (existing) return this.adoptBot(leased, existing.botId);
      if (leased.dispatchTries > this.config.maxDispatchTries) {
        return this.store.update(leased.id, leased.version, {
          captureState: "failed",
          captureError: "dispatch_failed",
          leaseOwner: null,
          leaseUntil: null,
        });
      }
    }
    try {
      const { botId } = await provider.createBot({
        externalKey,
        meetingUrl: leased.meetingUrl ?? "",
        botName: this.config.botName,
        video: leased.video,
      });
      return await this.adoptBot(leased, botId);
    } catch (error) {
      if (error instanceof BotProviderRejectedError) {
        return this.store.update(leased.id, leased.version, {
          captureState: "failed",
          captureError: error.reason,
          leaseOwner: null,
          leaseUntil: null,
        });
      }
      // Unknown outcome: keep the attempt and reconcile after a short lease.
      this.logger.warn(`Bot create for ${leased.id} uncertain: ${message(error)}`);
      return this.store.update(leased.id, leased.version, {
        captureError: "dispatch_uncertain",
        leaseUntil: new Date(this.now().getTime() + Math.min(this.config.leaseMs, 30_000)).toISOString(),
      });
    }
  }

  private async adoptBot(session: RecordingSession, botId: string): Promise<RecordingSession | null> {
    let current: RecordingSession | null = session;
    for (let i = 0; i < CAS_RETRIES && current; i += 1) {
      if (current.deletedAt || isTerminal(current.captureState)) {
        // Cancelled while the bot was being created: make sure it leaves.
        await this.safely("leave cancelled bot", () => this.provider?.leave(botId));
        return current;
      }
      if (current.botId === botId && current.captureState !== "dispatching") return current;
      const updated: RecordingSession | null = await this.store.update(current.id, current.version, {
        botId,
        captureState: canAdvance(current.captureState, "connecting") ? "connecting" : current.captureState,
        captureError: null,
        leaseOwner: null,
        leaseUntil: null,
      });
      if (updated) {
        // One bot meeting per session, however many attempts it took.
        await this.deps.plans?.recordUsage?.(updated.userId, "bot_meetings", 1, `bot:${updated.id}`);
        return updated;
      }
      current = await this.store.getSession(current.id);
    }
    return current;
  }

  /** Best effort: a pending attempt may have an uncertain bot that must not stay in the call. */
  private async leaveOrphanBot(session: RecordingSession): Promise<void> {
    const provider = this.provider;
    if (!provider || session.method !== "bot" || session.attempt < 1) return;
    await this.safely("leave orphan bot", async () => {
      const botId = session.botId ?? (await provider.findBotByExternalKey(botExternalKey(session.id, session.attempt)))?.botId;
      if (botId) await provider.leave(botId);
    });
  }

  // --- Provider events ---------------------------------------------------

  /**
   * Applies verified provider callbacks. Each event is applied through the
   * state machine (so replays and out-of-order delivery are no-ops), then
   * recorded durably for audit and duplicate accounting.
   */
  async handleProviderEvents(events: BotEvent[]): Promise<Array<{ eventId: string; outcome: string }>> {
    const outcomes: Array<{ eventId: string; outcome: string }> = [];
    for (const event of events) outcomes.push({ eventId: event.eventId, outcome: await this.handleProviderEvent(event) });
    return outcomes;
  }

  async handleProviderEvent(event: BotEvent): Promise<string> {
    const provider = this.provider;
    if (!provider) return "disabled";
    const outcome = await this.applyProviderEvent(provider, event);
    const fresh = await this.store.recordProviderEvent(provider.name, event.eventId, event);
    if (fresh && outcome !== "applied") {
      this.logger.log(`Provider event ${event.eventId} (bot ${event.botId}, ${event.status}) not applied: ${outcome}`);
    }
    return fresh ? outcome : "duplicate";
  }

  private async applyProviderEvent(provider: BotProvider, event: BotEvent): Promise<string> {
    for (let i = 0; i < CAS_RETRIES; i += 1) {
      const session = await this.sessionForEvent(event);
      if (!session) return "unknown_bot";
      if (session.deletedAt || isTerminal(session.captureState)) {
        if ((session.deletedAt || session.captureState === "cancelled") && event.status !== "ended" && event.status !== "failed") {
          await this.safely("leave late bot", () => provider.leave(event.botId));
        }
        return "ignored_terminal";
      }
      const target = eventTarget(session, event);
      if (!canAdvance(session.captureState, target.state)) return "stale";
      const updated = await this.store.update(session.id, session.version, {
        captureState: target.state,
        captureError: target.error,
        botId: session.botId ?? event.botId,
        leaseOwner: null,
        leaseUntil: null,
      });
      if (!updated) continue;
      if (updated.captureState === "captured") await this.startProcessing(updated);
      return "applied";
    }
    throw recordingErrors.conflict();
  }

  private async sessionForEvent(event: BotEvent): Promise<RecordingSession | null> {
    const byBot = await this.store.findByBotId(event.botId);
    if (byBot) return byBot;
    // The event can beat our own record of the bot id (uncertain create).
    const key = parseBotExternalKey(event.externalKey);
    if (!key) return null;
    const session = await this.store.getSession(key.sessionId);
    return session && session.method === "bot" && session.attempt === key.attempt && !session.botId ? session : null;
  }

  // --- Processing --------------------------------------------------------

  /** Claims processing for a captured bot session exactly once, then enqueues it. */
  async startProcessing(session: RecordingSession): Promise<RecordingSession | null> {
    if (session.deletedAt || session.captureState !== "captured" || session.processingState !== "not_started") {
      return session;
    }
    const attempt = session.processingAttempt + 1;
    const claimed = await this.store.update(session.id, session.version, {
      processingState: "queued",
      processingAttempt: attempt,
      processingJobId: processingJobIdFor(session.id, attempt),
      processingError: null,
      deliveryState: "pending",
    });
    if (!claimed) return null;
    return this.enqueueBotProcessing(claimed);
  }

  private async enqueueBotProcessing(session: RecordingSession): Promise<RecordingSession | null> {
    const jobId = session.processingJobId;
    if (!jobId || !session.botId || !this.provider) return session;
    try {
      const artifact = await this.provider.getArtifact(session.botId);
      if (!artifact) return session; // Media still preparing; the recovery pass retries.
      const job: ProcessingJob = artifact.kind === "transcript"
        ? { kind: "transcript", transcript: artifact.transcript, title: session.title, resultTtlMs: this.config.resultTtlMs }
        : {
            ...(await this.deps.artifacts.downloadAudio(artifact.url, artifact.mimetype)),
            mimetype: artifact.mimetype,
            resultTtlMs: this.config.resultTtlMs,
            ...(artifact.speakerTurns?.length ? { speakerTurns: artifact.speakerTurns } : {}),
          };
      await this.deps.processing.enqueue(job, { userId: session.userId }, { jobId });
      return session;
    } catch (error) {
      this.logger.warn(`Processing for ${session.id} could not start: ${message(error)}`);
      return this.store.update(session.id, session.version, {
        processingState: "failed",
        processingError: processingErrorMessage(error),
      });
    }
  }

  /**
   * Recovery pass for processing intents that never reached the queue (crash
   * between claim and enqueue, or media that was still being prepared).
   */
  async recoverProcessing(limit = 20): Promise<void> {
    const now = this.now();
    const stuck = await this.store.listProcessingStuck(new Date(now.getTime() - 2 * 60_000), limit);
    for (const session of stuck) {
      if (!session.processingJobId) continue;
      const state = await this.deps.processing.peekState(session.processingJobId).catch(() => null);
      if (!state) continue;
      if (state.status !== "failed" || !EXPIRED_JOB.test(state.error)) {
        await this.syncProcessing(session, state);
        continue;
      }
      const fresh = now.getTime() - Date.parse(session.updatedAt) < PROCESSING_RECOVERY_WINDOW_MS;
      if (session.method === "bot" && fresh) {
        // Same job id: if it did reach the queue, BullMQ and the wallet ignore the repeat.
        await this.enqueueBotProcessing(session);
      } else {
        await this.store.update(session.id, session.version, {
          processingState: "failed",
          processingError: "Processing was interrupted. Retry to process the recording again.",
        });
      }
    }
  }

  private async syncProcessing(session: RecordingSession, state: ProcessingJobState): Promise<void> {
    let patch: SessionPatch | null = null;
    if (state.status === "complete" && session.processingState !== "complete") patch = { processingState: "complete" };
    else if (state.status === "processing" && session.processingState === "queued") patch = { processingState: "processing" };
    else if (state.status === "failed" && session.processingState !== "failed" && session.processingState !== "complete") {
      if (EXPIRED_JOB.test(state.error) && session.processingState === "queued") return; // Recovery pass decides.
      patch = { processingState: "failed", processingError: state.error };
    }
    if (patch) await this.store.update(session.id, session.version, patch);
  }

  // --- Desktop recorder --------------------------------------------------

  async heartbeat(
    userId: string,
    deviceId: string,
    input: { name: string; platform: string; appVersion: string | null; permissions: DesktopPermissions },
  ): Promise<RecordingDeviceView> {
    const device = await this.store.upsertDevice({
      userId,
      deviceId,
      ...input,
      lastSeenAt: this.now().toISOString(),
    });
    return this.deviceView(device);
  }

  async devices(userId: string): Promise<RecordingDeviceView[]> {
    return (await this.store.listDevices(userId)).map((device) => this.deviceView(device));
  }

  /** What this computer should do now. Polling also counts as a heartbeat. */
  async assignments(userId: string, deviceId: string): Promise<DesktopAssignment[]> {
    const device = await this.store.getDevice(userId, deviceId);
    if (!device) throw recordingErrors.deviceUnknown();
    await this.store.upsertDevice({ ...device, lastSeenAt: this.now().toISOString() });
    const sessions = await this.store.listForDevice(userId, deviceId);
    const devices = new Map([[deviceId, { ...device, lastSeenAt: this.now().toISOString() }]]);
    return Promise.all(
      sessions.map(async (session) => ({ session: await this.view(session, devices), command: desktopCommand(session) })),
    );
  }

  /** The computer takes a scheduled session; the returned attempt fences later reports. */
  async claimDesktop(userId: string, sessionId: string, deviceId: string): Promise<RecordingSessionView> {
    for (let i = 0; i < CAS_RETRIES; i += 1) {
      const session = await this.ownedDesktop(userId, sessionId, deviceId);
      if (session.captureState !== "scheduled") throw recordingErrors.staleAttempt();
      const updated = await this.store.update(session.id, session.version, {
        captureState: "connecting",
        attempt: session.attempt + 1,
        captureError: null,
      });
      if (updated) return this.view(updated);
    }
    throw recordingErrors.conflict();
  }

  async reportDesktop(
    userId: string,
    sessionId: string,
    input: { deviceId: string; attempt: number; state: "recording" | "failed"; error: string | null },
  ): Promise<RecordingSessionView> {
    for (let i = 0; i < CAS_RETRIES; i += 1) {
      const session = await this.ownedDesktop(userId, sessionId, input.deviceId);
      if (session.attempt !== input.attempt || isTerminal(session.captureState)) throw recordingErrors.staleAttempt();
      if (input.state === "recording" && !canAdvance(session.captureState, "recording")) {
        // Already stopping: keep the stop command; just clear an offline marker.
        if (session.captureError === "desktop_offline") {
          const cleared = await this.store.update(session.id, session.version, { captureError: null });
          if (!cleared) continue;
          return this.view(cleared);
        }
        return this.view(session);
      }
      const updated = await this.store.update(session.id, session.version, input.state === "recording"
        ? { captureState: "recording", captureError: null }
        : { captureState: "failed", captureError: (input.error ?? "desktop_failed").slice(0, 200) });
      if (updated) return this.view(updated);
    }
    throw recordingErrors.conflict();
  }

  /**
   * The computer finished (or re-sent) its upload through the resumable
   * upload API. The recording is captured and handed to processing.
   */
  async completeDesktop(
    userId: string,
    sessionId: string,
    input: { deviceId: string; attempt: number; uploadId: string },
  ): Promise<RecordingSessionView> {
    const initial = await this.ownedDesktop(userId, sessionId, input.deviceId);
    if (initial.attempt !== input.attempt) throw recordingErrors.staleAttempt();
    const capturing = ["connecting", "recording", "stopping"].includes(initial.captureState);
    const reupload = initial.captureState === "captured" && initial.processingState === "not_started";
    if (!capturing && !reupload) throw recordingErrors.staleAttempt();

    const upload = await this.deps.uploads.assemble(input.uploadId);
    for (let i = 0; i < CAS_RETRIES; i += 1) {
      const session = await this.ownedDesktop(userId, sessionId, input.deviceId).catch(() => null);
      const stillValid = session && session.attempt === input.attempt &&
        (["connecting", "recording", "stopping"].includes(session.captureState) ||
          (session.captureState === "captured" && session.processingState === "not_started"));
      if (!session || !stillValid) {
        await this.safely("remove upload", () => rm(upload.directory, { recursive: true, force: true }));
        throw recordingErrors.staleAttempt();
      }
      const attempt = session.processingAttempt + 1;
      const jobId = processingJobIdFor(session.id, attempt);
      const claimed = await this.store.update(session.id, session.version, {
        captureState: "captured",
        captureError: null,
        processingState: "queued",
        processingAttempt: attempt,
        processingJobId: jobId,
        processingError: null,
        deliveryState: "pending",
      });
      if (!claimed) continue;
      try {
        await this.deps.processing.enqueue(
          {
            audioPath: upload.audioPath,
            directory: upload.directory,
            mimetype: upload.mimetype,
            ...(upload.durationMs ? { durationMs: upload.durationMs } : {}),
            resultTtlMs: this.config.resultTtlMs,
          },
          { userId },
          { jobId },
        );
        return this.view(claimed);
      } catch (error) {
        const failed = await this.store.update(claimed.id, claimed.version, {
          processingState: "failed",
          processingError: processingErrorMessage(error),
        });
        return this.view(failed ?? claimed);
      }
    }
    throw recordingErrors.conflict();
  }

  /**
   * Scheduler pass for desktop sessions: mark offline recorders honestly and
   * fail scheduled sessions whose meeting ended without the computer. Never
   * falls back to a bot.
   */
  async superviseDesktop(limit = 100): Promise<void> {
    const sessions = await this.store.listDesktopInFlight(limit);
    for (const session of sessions) {
      if (!session.deviceId) continue;
      const device = await this.store.getDevice(session.userId, session.deviceId);
      const online = device ? this.isOnline(device) : false;
      if (session.captureState === "scheduled" && this.meetingOver(session)) {
        await this.store.update(session.id, session.version, {
          captureState: "failed",
          captureError: online ? "missed_start" : "desktop_offline",
        });
      } else if (!online && session.captureState !== "scheduled" && session.captureError !== "desktop_offline") {
        await this.store.update(session.id, session.version, { captureError: "desktop_offline" });
      }
    }
  }

  // --- Simulation --------------------------------------------------------

  /** Drives the simulated bot for a session (local development and failure drills only). */
  async simulateBot(
    userId: string,
    sessionId: string,
    status: BotEvent["status"],
    reason: string | null,
  ): Promise<RecordingSessionView> {
    if (!(this.provider instanceof SimulatedBotProvider)) throw recordingErrors.notFound();
    const session = await this.owned(userId, sessionId);
    if (!session.botId) throw recordingErrors.invalidState("The bot has not been dispatched yet");
    if (status === "ended" && !this.provider.artifacts.has(session.botId)) {
      this.provider.artifacts.set(session.botId, {
        kind: "transcript",
        transcript: SimulatedBotProvider.sampleTranscript(session.title),
        expiresAt: null,
      });
    }
    await this.handleProviderEvent({
      eventId: `sim_${randomUUID()}`,
      botId: session.botId,
      externalKey: botExternalKey(session.id, session.attempt),
      status,
      reason,
      occurredAt: this.now().toISOString(),
    });
    return this.get(userId, sessionId);
  }

  // --- Helpers -----------------------------------------------------------

  private newSession(
    userId: string,
    meeting: ResolvedMeeting,
    input: {
      method: CaptureMethod;
      video: boolean;
      deviceId: string | null;
      requestingDeviceId?: string | null;
      idempotencyKey: string | null;
      dispatchAt: Date;
    },
  ) {
    const deviceId = input.method === "desktop" ? input.deviceId : null;
    const now = this.now().toISOString();
    return {
      id: randomUUID(),
      userId,
      occurrenceKey: meeting.occurrenceKey,
      idempotencyKey: input.idempotencyKey,
      method: input.method,
      title: meeting.title,
      meetingUrl: meeting.meetingUrl,
      startAt: meeting.startAt,
      endAt: meeting.endAt,
      video: input.video,
      deviceId,
      deliverTo: deliveryTarget(input.method, deviceId, input.requestingDeviceId ?? null),
      captureState: "scheduled" as const,
      captureError: null,
      dispatchAt: input.dispatchAt.toISOString(),
      attempt: 0,
      dispatchTries: 0,
      botId: null,
      leaseOwner: null,
      leaseUntil: null,
      processingState: "not_started" as const,
      processingAttempt: 0,
      processingJobId: null,
      processingError: null,
      deliveryState: "pending" as const,
      mediaPurgedAt: null,
      createdAt: now,
      deletedAt: null,
    };
  }

  private async owned(userId: string, sessionId: string): Promise<RecordingSession> {
    const session = await this.store.getSession(sessionId);
    // Someone else's session looks exactly like a missing one.
    if (!session || session.userId !== userId || session.deletedAt) throw recordingErrors.notFound();
    return session;
  }

  private async ownedDesktop(userId: string, sessionId: string, deviceId: string): Promise<RecordingSession> {
    const session = await this.owned(userId, sessionId);
    if (session.method !== "desktop") throw recordingErrors.notFound();
    if (session.deviceId !== deviceId) throw recordingErrors.staleAttempt();
    return session;
  }

  private async assertMethodUsable(userId: string, method: RecordingMethod, deviceId: string | null): Promise<void> {
    if (method === "bot" && !this.provider) throw recordingErrors.botUnavailable();
    if (method === "bot" && this.deps.plans && !(await this.deps.plans.can(userId, "bot"))) throw new ProRequiredException("bot");
    if (method === "bot") await this.deps.plans?.assertUsage?.(userId, "bot_meetings", 1);
    if (method === "desktop") {
      if (!this.config.desktopEnabled) throw recordingErrors.desktopUnavailable();
      if (!deviceId) throw recordingErrors.deviceRequired();
      if (!(await this.store.getDevice(userId, deviceId))) throw recordingErrors.deviceUnknown();
    }
  }

  private async assertDeviceReady(userId: string, deviceId: string | null, video: boolean): Promise<void> {
    const device = deviceId ? await this.store.getDevice(userId, deviceId) : null;
    if (!device) throw recordingErrors.deviceUnknown();
    if (!this.isOnline(device)) throw recordingErrors.deviceOffline();
    if (!device.permissions.microphone) throw recordingErrors.devicePermission("microphone");
    if (!device.permissions.systemAudio) throw recordingErrors.devicePermission("system audio");
    if (video && !device.permissions.screen) throw recordingErrors.devicePermission("screen recording");
  }

  private isOnline(device: RecordingDevice): boolean {
    return this.now().getTime() - Date.parse(device.lastSeenAt) <= this.config.deviceOnlineMs;
  }

  private meetingOver(meeting: { startAt: string; endAt: string | null }): boolean {
    const end = meeting.endAt ? Date.parse(meeting.endAt) : Date.parse(meeting.startAt) + this.config.defaultMeetingMs;
    return this.now().getTime() > end;
  }

  private deviceView(device: RecordingDevice): RecordingDeviceView {
    return {
      deviceId: device.deviceId,
      name: device.name,
      platform: device.platform,
      appVersion: device.appVersion,
      permissions: device.permissions,
      lastSeenAt: device.lastSeenAt,
      online: this.isOnline(device),
    };
  }

  private async view(session: RecordingSession, devices?: Map<string, RecordingDevice>): Promise<RecordingSessionView> {
    let processing: RecordingSessionView["processing"] = {
      state: session.processingState,
      jobId: session.processingJobId,
      progress: null,
      error: session.processingError,
    };
    if (session.processingJobId && (session.processingState === "queued" || session.processingState === "processing")) {
      const state = await this.deps.processing.peekState(session.processingJobId).catch(() => null);
      if (state) {
        await this.syncProcessing(session, state).catch(() => undefined);
        if (state.status === "processing") {
          processing = { ...processing, state: "processing", progress: state.progress, ...(state.preview ? { preview: state.preview } : {}) };
        } else if (state.status === "complete") {
          processing = { ...processing, state: "complete", progress: 100 };
        } else if (state.status === "failed" && !EXPIRED_JOB.test(state.error)) {
          processing = { ...processing, state: "failed", error: state.error };
        }
      }
    }
    let deviceOnline: boolean | null = null;
    if (session.method === "desktop" && session.deviceId) {
      const device = devices?.get(session.deviceId) ?? (await this.store.getDevice(session.userId, session.deviceId));
      deviceOnline = device ? this.isOnline(device) : false;
    }
    return {
      id: session.id,
      occurrenceKey: session.occurrenceKey,
      method: session.method,
      title: session.title,
      meetingUrl: session.meetingUrl,
      startAt: session.startAt,
      endAt: session.endAt,
      video: session.video,
      deviceId: session.deviceId,
      deviceOnline,
      deliverToDeviceId: this.currentDeliveryTarget(session),
      capture: {
        state: session.captureState,
        error: session.captureError,
        attempt: session.attempt,
        dispatchAt: session.dispatchAt,
      },
      processing,
      delivery: { state: session.deliveryState },
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    };
  }

  /**
   * The intended device gets a head start; after the grace period a finished
   * recording nobody saved goes to any of the user's devices, so one device
   * that is closed or stuck can't hold a meeting back from all the others.
   */
  private currentDeliveryTarget(session: RecordingSession): string | null {
    if (!session.deliverTo) return null;
    const waiting = session.deliveryState === "pending" && session.processingState === "complete";
    if (waiting && this.now().getTime() - Date.parse(session.updatedAt) >= this.config.deliveryGraceMs) return null;
    return session.deliverTo;
  }

  private async safely(what: string, work: () => Promise<unknown> | undefined): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.warn(`Could not ${what}: ${message(error)}`);
    }
  }
}

function sameCapture(
  session: Pick<RecordingSession, "method" | "deviceId" | "video">,
  wanted: { method: RecordingMethod; deviceId: string | null; video: boolean },
): boolean {
  return (
    session.method === wanted.method &&
    session.video === wanted.video &&
    (session.method !== "desktop" || session.deviceId === wanted.deviceId)
  );
}

function preferenceView(preference: RecordingPreference, inherited: boolean): RecordingPreferenceView {
  return {
    occurrenceKey: preference.occurrenceKey,
    method: preference.method,
    video: preference.video,
    deviceId: preference.deviceId,
    inherited,
  };
}

function eventTarget(
  session: RecordingSession,
  event: BotEvent,
): { state: RecordingSession["captureState"]; error: string | null } {
  switch (event.status) {
    case "joining":
      return { state: "connecting", error: null };
    case "waiting_admission":
      return { state: "waiting_admission", error: null };
    case "recording":
      return { state: "recording", error: null };
    case "ended":
      // A bot that never recorded (denied, removed from the lobby, meeting ended early) has nothing to process.
      return session.captureState === "recording" || session.captureState === "stopping"
        ? { state: "captured", error: null }
        : { state: "failed", error: event.reason ?? "ended_before_recording" };
    case "failed":
      return { state: "failed", error: event.reason ?? "bot_failed" };
  }
}

function desktopCommand(session: RecordingSession): DesktopAssignment["command"] {
  if (session.captureState === "scheduled") return "start_at";
  if (session.captureState === "stopping") return "stop";
  if (session.captureState === "captured") return "upload";
  return "record";
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function processingErrorMessage(error: unknown): string {
  const status = typeof error === "object" && error !== null && "getStatus" in error
    ? (error as { getStatus(): number }).getStatus()
    : null;
  if (status === 402) return "Not enough balance to process this recording. Top up and retry.";
  return message(error).slice(0, 300) || "Processing could not start";
}
