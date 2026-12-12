import { randomUUID } from "node:crypto";
import type { DeepgramResult } from "../processing/deepgram.service.js";
import type { SpeakerTurn } from "../processing/speaker-timeline.js";

/** Normalised bot lifecycle reported by any provider. */
export type BotStatus =
  | "joining"
  | "waiting_admission"
  | "recording"
  | "ended"
  | "failed";

export type BotEvent = {
  /** Provider's unique delivery id, used to drop duplicate callbacks. */
  eventId: string;
  botId: string;
  /** Our key for the attempt, when the provider echoes it back. */
  externalKey: string | null;
  status: BotStatus;
  /** Why a bot failed or ended, e.g. admission_denied, removed_by_host, lobby_timeout. */
  reason: string | null;
  occurredAt: string;
};

export type BotArtifact =
  | { kind: "transcript"; transcript: DeepgramResult; expiresAt: string | null }
  | {
      kind: "audio";
      url: string;
      mimetype: string;
      expiresAt: string | null;
      /** Who spoke when (from the platform's captions), to name diarized speakers. */
      speakerTurns?: SpeakerTurn[];
    };

/** A bot's state read straight from the provider, for when callbacks were lost. */
export type BotSnapshot = {
  /** Null while the provider is between reportable states (leaving, post-processing). */
  status: BotStatus | null;
  /** The bot recorded at some point, so an "ended" bot has media to process. */
  recorded: boolean;
  reason: string | null;
};

export type CreateBotInput = {
  externalKey: string;
  meetingUrl: string;
  botName: string;
  video: boolean;
};

/** The provider may or may not have created the bot (timeout, dropped connection). */
export class BotProviderUncertainError extends Error {
  override readonly name = "BotProviderUncertainError";
}

/** The provider definitely refused; retrying the same request will not help. */
export class BotProviderRejectedError extends Error {
  override readonly name = "BotProviderRejectedError";
  constructor(readonly reason: string, message = reason) {
    super(message);
  }
}

/**
 * Replaceable boundary for meeting bots. A real provider adapter maps its API
 * and webhook payloads onto these calls; the rest of the flow never sees it.
 */
export interface BotProvider {
  readonly name: string;
  createBot(input: CreateBotInput): Promise<{ botId: string }>;
  /** Reconciles an uncertain create without sending a second bot. */
  findBotByExternalKey(externalKey: string): Promise<{ botId: string } | null>;
  leave(botId: string): Promise<void>;
  /** Pause or resume capture while the bot stays in the call (optional per provider). */
  setRecordingPaused?(botId: string, paused: boolean): Promise<void>;
  /** Whether capture is paused right now, read live from the provider. */
  isRecordingPaused?(botId: string): Promise<boolean>;
  /** Current state from the provider (null: unknown bot). Used to recover from lost callbacks. */
  getBotStatus?(botId: string): Promise<BotSnapshot | null>;
  /** Null while the provider is still preparing media. */
  getArtifact(botId: string): Promise<BotArtifact | null>;
  deleteMedia(botId: string): Promise<void>;
  /** Parses a verified webhook body into events; unknown events are dropped. */
  parseWebhook(body: unknown): BotEvent[];
  /**
   * Provider-specific signature check. Providers without one are verified with
   * Standard Webhooks and RECORDING_BOT_WEBHOOK_SECRET.
   */
  verifyWebhook?(headers: Record<string, string | undefined>, raw: Buffer): { ok: true } | { ok: false; reason: string };
}

export const BOT_STATUSES: ReadonlySet<BotStatus> = new Set([
  "joining",
  "waiting_admission",
  "recording",
  "ended",
  "failed",
]);

/**
 * Generic webhook shape, used by the simulated provider and by controlled
 * dependency simulations: { events: [{ id, botId, externalKey?, status, reason?, occurredAt? }] }.
 */
export function parseGenericWebhook(body: unknown): BotEvent[] {
  const list =
    typeof body === "object" && body !== null && Array.isArray((body as { events?: unknown }).events)
      ? ((body as { events: unknown[] }).events)
      : [body];
  const events: BotEvent[] = [];
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue;
    const raw = item as Record<string, unknown>;
    const status = raw.status as BotStatus;
    if (typeof raw.id !== "string" || !raw.id || typeof raw.botId !== "string" || !raw.botId) continue;
    if (!BOT_STATUSES.has(status)) continue;
    const occurredAt = typeof raw.occurredAt === "string" && !Number.isNaN(Date.parse(raw.occurredAt))
      ? new Date(raw.occurredAt).toISOString()
      : new Date().toISOString();
    events.push({
      eventId: raw.id.slice(0, 200),
      botId: raw.botId.slice(0, 200),
      externalKey: typeof raw.externalKey === "string" ? raw.externalKey.slice(0, 200) : null,
      status,
      reason: typeof raw.reason === "string" ? raw.reason.slice(0, 200) : null,
      occurredAt,
    });
  }
  return events;
}

type SimulatedBot = { botId: string; externalKey: string; meetingUrl: string; botName: string; video: boolean; left: boolean };

/**
 * In-process provider for local development and failure simulations. Bots
 * never join a real meeting; lifecycle events are injected through the
 * simulator endpoint (or directly in tests). Failure modes can be queued to
 * exercise reconciliation.
 */
export class SimulatedBotProvider implements BotProvider {
  readonly name = "simulated";
  readonly bots = new Map<string, SimulatedBot>();
  readonly artifacts = new Map<string, BotArtifact>();
  readonly deleted = new Set<string>();
  /** Next createBot outcome(s): "timeout_after_create" creates then throws uncertain. */
  readonly createFailures: Array<"timeout_after_create" | "timeout_before_create" | "rejected"> = [];

  async createBot(input: CreateBotInput): Promise<{ botId: string }> {
    const failure = this.createFailures.shift();
    if (failure === "rejected") throw new BotProviderRejectedError("invalid_meeting_url");
    if (failure === "timeout_before_create") throw new BotProviderUncertainError("Provider timed out");
    const existing = [...this.bots.values()].find((bot) => bot.externalKey === input.externalKey);
    const bot = existing ?? { botId: `sim_${randomUUID()}`, ...input, left: false };
    this.bots.set(bot.botId, bot);
    if (failure === "timeout_after_create") throw new BotProviderUncertainError("Provider timed out after create");
    return { botId: bot.botId };
  }

  async findBotByExternalKey(externalKey: string): Promise<{ botId: string } | null> {
    const bot = [...this.bots.values()].find((item) => item.externalKey === externalKey);
    return bot ? { botId: bot.botId } : null;
  }

  async leave(botId: string): Promise<void> {
    const bot = this.bots.get(botId);
    if (bot) bot.left = true;
  }

  readonly paused = new Set<string>();
  /** What getBotStatus reports per bot; tests set it to mimic a provider whose callbacks were lost. */
  readonly snapshots = new Map<string, BotSnapshot>();

  async getBotStatus(botId: string): Promise<BotSnapshot | null> {
    return this.snapshots.get(botId) ?? null;
  }

  async setRecordingPaused(botId: string, paused: boolean): Promise<void> {
    if (paused) this.paused.add(botId);
    else this.paused.delete(botId);
  }

  async isRecordingPaused(botId: string): Promise<boolean> {
    return this.paused.has(botId);
  }

  async getArtifact(botId: string): Promise<BotArtifact | null> {
    return this.deleted.has(botId) ? null : this.artifacts.get(botId) ?? null;
  }

  async deleteMedia(botId: string): Promise<void> {
    this.deleted.add(botId);
    this.artifacts.delete(botId);
  }

  parseWebhook(body: unknown): BotEvent[] {
    return parseGenericWebhook(body);
  }

  /** A short canned transcript so the simulated flow produces a real memory. */
  static sampleTranscript(title: string): DeepgramResult {
    const utterances = [
      { speaker: 0, startMs: 0, endMs: 4_000, text: `Let's start the ${title} sync.` },
      { speaker: 1, startMs: 4_200, endMs: 9_000, text: "I'll send the revised plan by Friday." },
      { speaker: 0, startMs: 9_300, endMs: 13_000, text: "Great, then we ship next week." },
    ];
    return {
      rawTranscript: utterances.map((item) => item.text).join(" "),
      language: "en",
      durationMs: 13_000,
      utterances,
    };
  }
}
