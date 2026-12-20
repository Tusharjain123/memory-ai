import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  BotProviderRejectedError,
  BotProviderUncertainError,
  type BotArtifact,
  type BotEvent,
  type BotProvider,
  type BotSnapshot,
  type BotStatus,
  type CreateBotInput,
} from "./bot-provider.js";
import type { SpeakerTurn } from "../processing/speaker-timeline.js";
import { meetingPlatformOf } from "./meeting-link.js";

/**
 * Adapter for a self-hosted Attendee (https://github.com/attendee-labs/attendee).
 * Attendee joins Google Meet / Teams / Zoom as a guest bot, records, and serves
 * the file from its S3-compatible storage via a short-lived presigned URL.
 */
type BotImage = { type: "image/png" | "image/jpeg"; data: string };

export type AttendeeConfig = {
  /** e.g. http://localhost:8000 (no trailing slash). */
  apiUrl: string;
  apiKey: string;
  /** Project webhook secret from Attendee Settings → Webhooks (base64). */
  webhookSecret: string;
  /** Where Attendee should POST bot.state_change callbacks for each bot. */
  webhookUrl: string;
  /** Shown as the bot's camera in the call (Attendee bot_image), e.g. the Reweave logo. */
  botImage?: BotImage;
  /** Shown instead of botImage while recording is paused, so the call can see it isn't recording. */
  botPausedImage?: BotImage;
  /** Hard stop for one bot, so a meeting that never "ends" can't run forever. */
  maxUptimeSeconds?: number;
  /**
   * Join Google Meet signed in as the bot's Workspace account (Attendee "bot login",
   * SAML SSO). Google turns away anonymous guests from datacenter IPs far more often.
   */
  googleLogin?: boolean;
  timeoutMs?: number;
};

/**
 * When a bot leaves on its own. Attendee's defaults wait 20 minutes before
 * even checking for silence and have no time limit; a note-taker should leave
 * an empty or dead call quickly, and never run for hours by mistake.
 */
export function botLeaveRules(maxUptimeSeconds: number): Record<string, number> {
  return {
    only_participant_in_meeting_timeout_seconds: 60,
    silence_activate_after_seconds: 120,
    silence_timeout_seconds: 600,
    waiting_room_timeout_seconds: 600,
    wait_for_host_to_start_meeting_timeout_seconds: 600,
    max_uptime_seconds: maxUptimeSeconds,
  };
}

/** RECORDING_BOT_MAX_HOURS (default 3, between 0.25 and 12). */
export function botMaxUptimeSeconds(env: NodeJS.ProcessEnv = process.env): number {
  const hours = Number(env.RECORDING_BOT_MAX_HOURS ?? 3);
  const clamped = Number.isFinite(hours) ? Math.min(12, Math.max(0.25, hours)) : 3;
  return Math.round(clamped * 3600);
}

/** The bundled Reweave card (1280×720, logo on the brand's dark tile). */
const DEFAULT_BOT_IMAGE = "assets/reweave-bot.png";
/** The same card saying "Reweave is paused · Not recording". */
const DEFAULT_BOT_PAUSED_IMAGE = "assets/reweave-bot-paused.png";

/**
 * ATTENDEE_BOT_IMAGE: a PNG/JPEG path (relative to the backend folder) shown as
 * the bot's camera, or "off". Unset uses the bundled Reweave card when present.
 * Google shows a guest's initial in the participant list whatever this is; only a
 * signed-in bot account can have a profile photo there.
 */
export function loadBotImage(
  env: NodeJS.ProcessEnv = process.env,
  read: (file: string) => Buffer = readFileSync,
  exists: (file: string) => boolean = existsSync,
): BotImage | undefined {
  return loadImage("ATTENDEE_BOT_IMAGE", env.ATTENDEE_BOT_IMAGE, DEFAULT_BOT_IMAGE, read, exists);
}

/**
 * ATTENDEE_BOT_PAUSED_IMAGE: the card shown while the host has paused recording, or
 * "off" to keep the normal card. Unset uses the bundled paused card when present.
 * Off whenever the normal card is off, so a paused bot never gains a picture.
 */
export function loadBotPausedImage(
  env: NodeJS.ProcessEnv = process.env,
  read: (file: string) => Buffer = readFileSync,
  exists: (file: string) => boolean = existsSync,
): BotImage | undefined {
  if (env.ATTENDEE_BOT_IMAGE?.trim().toLowerCase() === "off") return undefined;
  return loadImage("ATTENDEE_BOT_PAUSED_IMAGE", env.ATTENDEE_BOT_PAUSED_IMAGE, DEFAULT_BOT_PAUSED_IMAGE, read, exists);
}

function loadImage(
  name: string,
  value: string | undefined,
  fallback: string,
  read: (file: string) => Buffer,
  exists: (file: string) => boolean,
): BotImage | undefined {
  const setting = value?.trim();
  if (setting?.toLowerCase() === "off") return undefined;
  const file = path.resolve(setting || fallback);
  if (!setting && !exists(file)) return undefined;
  const type = /\.jpe?g$/i.test(file) ? "image/jpeg" : /\.png$/i.test(file) ? "image/png" : null;
  if (!type) throw new Error(`${name} must be a .png or .jpg file (or "off")`);
  return { type, data: read(file).toString("base64") };
}

type AttendeeBot = {
  id: string;
  state: string;
  recording_state?: string;
  deduplication_key?: string | null;
  metadata?: Record<string, unknown> | null;
  events?: Array<{ type?: string; sub_type?: string | null }> | null;
};

/** Attendee states → our five. Null means "no change worth reporting". */
export function mapAttendeeState(state: string): BotStatus | null {
  switch (state) {
    case "scheduled":
    case "staged":
    case "ready":
    case "joining":
    case "joined_not_recording":
    case "joining_breakout_room":
    case "leaving_breakout_room":
      return "joining";
    case "waiting_room":
      return "waiting_admission";
    case "joined_recording":
    case "joined_recording_paused":
      return "recording";
    // Recording is only downloadable once post-processing finishes, so "ended"
    // is reported for that state alone; leaving/post_processing are interim.
    case "ended":
      return "ended";
    case "fatal_error":
    case "joined_recording_permission_denied":
      return "failed";
    default:
      return null; // leaving, post_processing, data_deleted, unknown future states
  }
}

/** Reason codes the rest of the flow understands (admission_denied, removed_by_host, lobby_timeout…). */
function mapReason(state: string, eventType: unknown, subType: unknown): string | null {
  const sub = typeof subType === "string" ? subType.toLowerCase() : "";
  const type = typeof eventType === "string" ? eventType.toLowerCase() : "";
  if (state === "joined_recording_permission_denied") return "recording_permission_denied";
  // Teams raises this when the organiser's tenant doesn't let anonymous guests join.
  if (sub === "login_required") return "guests_not_allowed";
  if (sub.includes("denied") || sub.includes("rejected")) return "admission_denied";
  if (sub.includes("waiting_room_timeout") || sub.includes("lobby")) return "lobby_timeout";
  if (type.includes("removed") || sub.includes("removed")) return "removed_by_host";
  if (state === "fatal_error") return (sub || type || "bot_failed").slice(0, 200);
  return sub ? sub.slice(0, 200) : null;
}

/** Same canonical form as Attendee's sample verifiers: sorted keys, compact, no ASCII escaping. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function signAttendeeWebhook(secret: string, body: unknown): string {
  return createHmac("sha256", Buffer.from(secret.trim(), "base64")).update(canonicalJson(body), "utf8").digest("base64");
}

/** Verifies `X-Webhook-Signature`: base64 HMAC-SHA256 of the canonical JSON body. */
export function verifyAttendeeWebhook(
  secret: string,
  signature: string | undefined,
  raw: Buffer,
): { ok: true; body: unknown } | { ok: false; reason: string } {
  if (!signature) return { ok: false, reason: "missing signature" };
  let body: unknown;
  try {
    body = JSON.parse(raw.toString("utf8"));
  } catch {
    return { ok: false, reason: "invalid json" };
  }
  const expected = Buffer.from(signAttendeeWebhook(secret, body));
  const given = Buffer.from(signature.trim());
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { ok: false, reason: "signature mismatch" };
  }
  return { ok: true, body };
}

export function attendeeConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AttendeeConfig {
  const need = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`${name} is required when RECORDING_BOT_PROVIDER=attendee`);
    return value;
  };
  const publicApi = env.PUBLIC_API_URL?.trim().replace(/\/+$/, "");
  const webhookUrl =
    env.ATTENDEE_WEBHOOK_URL?.trim() || (publicApi ? `${publicApi}/v1/recording/providers/webhook` : "");
  if (!webhookUrl) throw new Error("ATTENDEE_WEBHOOK_URL or PUBLIC_API_URL is required when RECORDING_BOT_PROVIDER=attendee");
  return {
    apiUrl: need("ATTENDEE_API_URL").replace(/\/+$/, ""),
    apiKey: need("ATTENDEE_API_KEY"),
    webhookSecret: need("ATTENDEE_WEBHOOK_SECRET"),
    webhookUrl,
    ...(() => { const image = loadBotImage(env); return image ? { botImage: image } : {}; })(),
    ...(() => { const image = loadBotPausedImage(env); return image ? { botPausedImage: image } : {}; })(),
    maxUptimeSeconds: botMaxUptimeSeconds(env),
    googleLogin: env.ATTENDEE_GOOGLE_LOGIN?.trim().toLowerCase() === "on",
  };
}

export class AttendeeBotProvider implements BotProvider {
  readonly name = "attendee";

  constructor(
    private readonly config: AttendeeConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async call(method: string, path: string, body?: unknown): Promise<Response> {
    return this.fetchImpl(`${this.config.apiUrl}${path}`, {
      method,
      headers: { Authorization: `Token ${this.config.apiKey}`, "Content-Type": "application/json" },
      body: body === undefined ? null : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 20_000),
    });
  }

  async createBot(input: CreateBotInput): Promise<{ botId: string }> {
    let response: Response;
    try {
      response = await this.call("POST", "/api/v1/bots", {
        meeting_url: input.meetingUrl,
        bot_name: input.botName,
        deduplication_key: input.externalKey,
        metadata: { externalKey: input.externalKey },
        recording_settings: { format: input.video ? "mp4" : "mp3" },
        webhooks: [{ url: this.config.webhookUrl, triggers: ["bot.state_change"] }],
        automatic_leave_settings: botLeaveRules(this.config.maxUptimeSeconds ?? botMaxUptimeSeconds({})),
        // The Workspace login is Google's; Teams bots always join as guests.
        ...(this.config.googleLogin && meetingPlatformOf(input.meetingUrl) === "google_meet" ? { google_meet_settings: { use_login: true, login_mode: "always" } } : {}),
        ...(this.config.botImage ? { bot_image: this.config.botImage } : {}),
      });
    } catch (error) {
      throw new BotProviderUncertainError(`Attendee create failed: ${(error as Error).message}`);
    }
    if (response.ok) {
      const bot = (await response.json()) as AttendeeBot;
      if (!bot?.id) throw new BotProviderUncertainError("Attendee returned no bot id");
      return { botId: bot.id };
    }
    const text = (await response.text().catch(() => "")).slice(0, 300);
    // A live bot with our key already exists: adopt it rather than sending a second one.
    if (response.status === 409 || /dedup/i.test(text)) {
      const existing = await this.findBotByExternalKey(input.externalKey);
      if (existing) return existing;
    }
    if (response.status === 400 || response.status === 422) {
      throw new BotProviderRejectedError(/meeting_url|url/i.test(text) ? "invalid_meeting_url" : "provider_rejected", text);
    }
    if (response.status === 401 || response.status === 403) {
      throw new BotProviderRejectedError("provider_unauthorized", `Attendee auth failed (${response.status})`);
    }
    throw new BotProviderUncertainError(`Attendee create returned ${response.status}`);
  }

  async findBotByExternalKey(externalKey: string): Promise<{ botId: string } | null> {
    const response = await this.call("GET", `/api/v1/bots?deduplication_key=${encodeURIComponent(externalKey)}`);
    if (!response.ok) throw new BotProviderUncertainError(`Attendee list returned ${response.status}`);
    const page = (await response.json()) as { results?: AttendeeBot[] };
    const bot = page.results?.find((item) => item.deduplication_key === externalKey || item.metadata?.externalKey === externalKey);
    return bot ? { botId: bot.id } : null;
  }

  async leave(botId: string): Promise<void> {
    const response = await this.call("POST", `/api/v1/bots/${encodeURIComponent(botId)}/leave`);
    // 400 = not in a leavable state (already left / ended); that is the outcome we wanted.
    if (!response.ok && response.status !== 400 && response.status !== 404) {
      throw new Error(`Attendee leave returned ${response.status}`);
    }
  }

  async setRecordingPaused(botId: string, paused: boolean): Promise<void> {
    const response = await this.call("POST", `/api/v1/bots/${encodeURIComponent(botId)}/${paused ? "pause_recording" : "resume_recording"}`);
    if (!response.ok) {
      const text = (await response.text().catch(() => "")).slice(0, 200);
      throw new Error(`Attendee ${paused ? "pause" : "resume"} returned ${response.status}${text ? `: ${text}` : ""}`);
    }
    await this.showPausedCard(botId, paused);
  }

  /**
   * Swaps the bot's camera card so people in the call can see when it isn't
   * recording. Best effort: the pause itself already happened, so a failed swap
   * is logged rather than reported as a failed pause.
   */
  private async showPausedCard(botId: string, paused: boolean): Promise<void> {
    const image = paused ? this.config.botPausedImage : this.config.botImage;
    if (!this.config.botPausedImage || !image) return;
    try {
      const response = await this.call("POST", `/api/v1/bots/${encodeURIComponent(botId)}/output_image`, image);
      if (!response.ok) console.warn(`Attendee output_image returned ${response.status} for bot ${botId}`);
    } catch (error) {
      console.warn(`Attendee output_image failed for bot ${botId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async isRecordingPaused(botId: string): Promise<boolean> {
    const response = await this.call("GET", `/api/v1/bots/${encodeURIComponent(botId)}`);
    if (!response.ok) return false;
    const bot = (await response.json()) as AttendeeBot;
    return bot.state === "joined_recording_paused";
  }

  async getBotStatus(botId: string): Promise<BotSnapshot | null> {
    const response = await this.call("GET", `/api/v1/bots/${encodeURIComponent(botId)}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Attendee get bot returned ${response.status}`);
    const bot = (await response.json()) as AttendeeBot;
    const events = Array.isArray(bot.events) ? bot.events : [];
    const status = mapAttendeeState(bot.state);
    const recorded =
      bot.state.startsWith("joined_recording") && bot.state !== "joined_recording_permission_denied" ||
      events.some((item) => item.type === "recording_permission_granted") ||
      bot.recording_state === "complete" ||
      bot.recording_state === "in_progress";
    const last = [...events].reverse().find((item) => item.type && item.type !== "post_processing_completed");
    return {
      status,
      recorded,
      reason: status === "failed" || status === "ended" ? mapReason(bot.state, last?.type, last?.sub_type) : null,
    };
  }

  async getArtifact(botId: string): Promise<BotArtifact | null> {
    const id = encodeURIComponent(botId);
    const botResponse = await this.call("GET", `/api/v1/bots/${id}`);
    if (botResponse.status === 404) return null;
    if (!botResponse.ok) throw new Error(`Attendee get bot returned ${botResponse.status}`);
    const bot = (await botResponse.json()) as AttendeeBot;
    if (bot.state !== "ended") return null; // still recording or post-processing
    if (bot.recording_state === "failed") throw new Error("Attendee recording failed");
    const recording = await this.call("GET", `/api/v1/bots/${id}/recording`);
    if (recording.status === 404) return null;
    if (!recording.ok) throw new Error(`Attendee recording returned ${recording.status}`);
    const { url, start_timestamp_ms: startMs } = (await recording.json()) as {
      url?: string | null;
      start_timestamp_ms?: number | null;
    };
    if (!url) return null;
    const isVideo = new URL(url).pathname.toLowerCase().endsWith(".mp4");
    const speakerTurns = typeof startMs === "number" ? await this.speakerTurns(id, startMs) : [];
    return {
      kind: "audio",
      url,
      mimetype: isVideo ? "video/mp4" : "audio/mpeg",
      expiresAt: null,
      ...(speakerTurns.length ? { speakerTurns } : {}),
    };
  }

  /**
   * Who spoke when, from the Meet live captions Attendee keeps for the bot (its default
   * for Meet), relative to the recording start. Best effort: names are a bonus, so any
   * failure just means unnamed speakers. Must be read before deleteMedia.
   */
  private async speakerTurns(botId: string, recordingStartMs: number): Promise<SpeakerTurn[]> {
    try {
      const response = await this.call("GET", `/api/v1/bots/${botId}/transcript`);
      if (!response.ok) return [];
      const entries = (await response.json()) as Array<{
        speaker_name?: string | null;
        timestamp_ms?: number | null;
        duration_ms?: number | null;
      }>;
      if (!Array.isArray(entries)) return [];
      return entries.flatMap((entry) => {
        const name = entry.speaker_name?.trim();
        if (!name || typeof entry.timestamp_ms !== "number") return [];
        const startMs = entry.timestamp_ms - recordingStartMs;
        const endMs = startMs + Math.max(0, entry.duration_ms ?? 0);
        return endMs > 0 ? [{ name, startMs, endMs }] : [];
      });
    } catch {
      return [];
    }
  }

  async deleteMedia(botId: string): Promise<void> {
    const response = await this.call("POST", `/api/v1/bots/${encodeURIComponent(botId)}/delete_data`);
    if (!response.ok && response.status !== 400 && response.status !== 404) {
      throw new Error(`Attendee delete_data returned ${response.status}`);
    }
  }

  verifyWebhook(headers: Record<string, string | undefined>, raw: Buffer): { ok: true } | { ok: false; reason: string } {
    const verified = verifyAttendeeWebhook(this.config.webhookSecret, headers["x-webhook-signature"], raw);
    return verified.ok ? { ok: true } : verified;
  }

  parseWebhook(body: unknown): BotEvent[] {
    if (!body || typeof body !== "object") return [];
    const raw = body as Record<string, unknown>;
    if (raw.trigger !== "bot.state_change") return [];
    const data = (raw.data ?? {}) as Record<string, unknown>;
    const botId = typeof raw.bot_id === "string" ? raw.bot_id : "";
    const eventId = typeof raw.idempotency_key === "string" ? raw.idempotency_key : "";
    const state = typeof data.new_state === "string" ? data.new_state : "";
    const status = mapAttendeeState(state);
    if (!botId || !eventId || !status) return [];
    const metadata = (raw.bot_metadata ?? {}) as Record<string, unknown>;
    const occurredAt =
      typeof data.created_at === "string" && !Number.isNaN(Date.parse(data.created_at))
        ? new Date(data.created_at).toISOString()
        : new Date().toISOString();
    return [
      {
        eventId: eventId.slice(0, 200),
        botId: botId.slice(0, 200),
        externalKey: typeof metadata.externalKey === "string" ? metadata.externalKey.slice(0, 200) : null,
        status,
        reason: status === "failed" || status === "ended" ? mapReason(state, data.event_type, data.event_sub_type) : null,
        occurredAt,
      },
    ];
  }
}
