import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { RawBodyRequest } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { CurrentUser, RequireUser } from "../auth/auth.decorators.js";
import type { AuthUser } from "../auth/supabase-jwt.js";
import { verifyWebhook } from "../payments/webhook-verify.js";
import { BOT_PROVIDER } from "./recording.tokens.js";
import type { BotProvider } from "./bot-provider.js";
import { MeetingRecordingService } from "./meeting-recording.service.js";

const id = z.string().trim().min(1).max(200);
const meeting = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("calendar"), eventId: id }),
  z.object({
    kind: z.literal("manual"),
    meetingUrl: z.string().trim().max(4000),
    title: z.string().max(200).optional(),
    startAt: z.string().max(40).optional(),
    endAt: z.string().max(40).optional(),
  }),
  z.object({ kind: z.literal("adhoc"), title: z.string().max(200).optional() }),
]);
const deviceId = z.string().trim().regex(/^[A-Za-z0-9_-]{8,100}$/, "deviceId must be 8-100 letters, digits, _ or -");
const choice = {
  video: z.boolean().default(false),
  deviceId: deviceId.nullable().default(null),
  /** The phone or computer asking; finished recordings are delivered to it. */
  requestingDeviceId: deviceId.nullable().default(null),
};

export const schemas = {
  preferenceQuery: z.object({ meeting }),
  preference: z.object({ meeting, method: z.enum(["bot", "desktop", "skip"]), ...choice }),
  defaultPreference: z.object({ method: z.enum(["bot", "desktop", "skip"]), ...choice }),
  start: z.object({
    meeting,
    method: z.enum(["bot", "desktop"]),
    ...choice,
    idempotencyKey: z.string().trim().min(8).max(200).optional(),
  }),
  ack: z.object({ jobId: z.string().uuid() }),
  /** null or "" resets to the default name; the service validates the rest. */
  heartbeat: z.object({
    name: z.string().trim().min(1).max(100),
    platform: z.enum(["macos", "windows", "linux"]),
    appVersion: z.string().trim().max(40).nullable().default(null),
    permissions: z.object({
      microphone: z.boolean(),
      systemAudio: z.boolean(),
      screen: z.boolean(),
    }),
  }),
  claim: z.object({ deviceId }),
  report: z.object({
    deviceId,
    attempt: z.number().int().positive(),
    state: z.enum(["recording", "failed"]),
    error: z.string().max(200).nullable().default(null),
  }),
  complete: z.object({ deviceId, attempt: z.number().int().positive(), uploadId: z.string().uuid() }),
  simulate: z.object({
    status: z.enum(["joining", "waiting_admission", "recording", "ended", "failed"]),
    reason: z.string().max(200).nullable().default(null),
  }),
};

export function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new BadRequestException(issue ? `${issue.path.join(".") || "body"}: ${issue.message}` : "Invalid request");
  }
  return result.data;
}

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sessionId(raw: string): string {
  if (!SESSION_ID.test(raw)) throw new NotFoundException("Recording not found");
  return raw;
}

/** Recording choice, sessions, delivery and desktop recorders for a signed-in account. */
@Controller("v1/recording")
@RequireUser()
export class RecordingController {
  constructor(@Inject(MeetingRecordingService) private readonly recordings: MeetingRecordingService) {}

  @Get("preferences/default")
  defaultPreference(@CurrentUser() user: AuthUser) {
    return this.recordings.getDefaultPreference(user.id);
  }

  @Put("preferences/default")
  setDefaultPreference(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.recordings.setDefaultPreference(user.id, parse(schemas.defaultPreference, body));
  }

  /** POST because the meeting reference is structured (calendar event or manual link). */
  @Post("preferences/query")
  @HttpCode(200)
  preference(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.recordings.getPreference(user.id, parse(schemas.preferenceQuery, body).meeting);
  }

  @Put("preferences")
  setPreference(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { meeting: ref, ...input } = parse(schemas.preference, body);
    return this.recordings.setPreference(user.id, ref, input);
  }

  @Post("sessions")
  @HttpCode(202)
  start(
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
    @Headers("idempotency-key") headerKey: string | undefined,
  ) {
    const { meeting: ref, idempotencyKey, ...input } = parse(schemas.start, body);
    const key = (idempotencyKey ?? headerKey)?.trim();
    if (!key || key.length < 8 || key.length > 200) {
      throw new BadRequestException("An idempotencyKey (8-200 chars) is required to start a recording");
    }
    return this.recordings.start(user.id, ref, { ...input, idempotencyKey: key });
  }

  @Get("sessions")
  list(@CurrentUser() user: AuthUser, @Query("limit") limit?: string) {
    return this.recordings.list(user.id, Number(limit) || 50);
  }

  @Get("sessions/:id")
  get(@CurrentUser() user: AuthUser, @Param("id") raw: string) {
    return this.recordings.get(user.id, sessionId(raw));
  }

  @Post("sessions/:id/stop")
  @HttpCode(200)
  stop(@CurrentUser() user: AuthUser, @Param("id") raw: string) {
    return this.recordings.stop(user.id, sessionId(raw));
  }

  @Post("sessions/:id/pause")
  @HttpCode(200)
  pause(@CurrentUser() user: AuthUser, @Param("id") raw: string) {
    return this.recordings.setBotPaused(user.id, sessionId(raw), true);
  }

  @Post("sessions/:id/resume")
  @HttpCode(200)
  resume(@CurrentUser() user: AuthUser, @Param("id") raw: string) {
    return this.recordings.setBotPaused(user.id, sessionId(raw), false);
  }

  @Get("sessions/:id/live")
  live(@CurrentUser() user: AuthUser, @Param("id") raw: string) {
    return this.recordings.botLive(user.id, sessionId(raw));
  }

  @Delete("sessions/:id")
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param("id") raw: string): Promise<void> {
    await this.recordings.remove(user.id, sessionId(raw));
  }

  /** Read the memory; it stays available until acknowledged (or the result window ends). */
  @Get("sessions/:id/result")
  result(@CurrentUser() user: AuthUser, @Param("id") raw: string) {
    return this.recordings.result(user.id, sessionId(raw));
  }

  /** Call after the memory is saved on the device. */
  @Post("sessions/:id/ack")
  @HttpCode(200)
  ack(@CurrentUser() user: AuthUser, @Param("id") raw: string, @Body() body: unknown) {
    return this.recordings.acknowledge(user.id, sessionId(raw), parse(schemas.ack, body).jobId);
  }

  @Post("sessions/:id/retry-processing")
  @HttpCode(200)
  retry(@CurrentUser() user: AuthUser, @Param("id") raw: string) {
    return this.recordings.retryProcessing(user.id, sessionId(raw));
  }

  // Desktop recorder ------------------------------------------------------

  /** Registers the computer and reports its permissions; call regularly while the app runs. */
  @Put("devices/:deviceId")
  heartbeat(@CurrentUser() user: AuthUser, @Param("deviceId") rawDevice: string, @Body() body: unknown) {
    return this.recordings.heartbeat(user.id, parse(deviceId, rawDevice), parse(schemas.heartbeat, body));
  }

  @Get("devices")
  devices(@CurrentUser() user: AuthUser) {
    return this.recordings.devices(user.id);
  }

  @Get("devices/:deviceId/assignments")
  assignments(@CurrentUser() user: AuthUser, @Param("deviceId") rawDevice: string) {
    return this.recordings.assignments(user.id, parse(deviceId, rawDevice));
  }

  @Post("sessions/:id/desktop/claim")
  @HttpCode(200)
  claim(@CurrentUser() user: AuthUser, @Param("id") raw: string, @Body() body: unknown) {
    return this.recordings.claimDesktop(user.id, sessionId(raw), parse(schemas.claim, body).deviceId);
  }

  @Post("sessions/:id/desktop/report")
  @HttpCode(200)
  report(@CurrentUser() user: AuthUser, @Param("id") raw: string, @Body() body: unknown) {
    return this.recordings.reportDesktop(user.id, sessionId(raw), parse(schemas.report, body));
  }

  /** Upload the recording with /v1/conversations/process/upload/{init,part} first, then complete here. */
  @Post("sessions/:id/desktop/complete")
  @HttpCode(202)
  complete(@CurrentUser() user: AuthUser, @Param("id") raw: string, @Body() body: unknown) {
    return this.recordings.completeDesktop(user.id, sessionId(raw), parse(schemas.complete, body));
  }

  /** Simulated bot only (RECORDING_BOT_PROVIDER=simulated, never in production). */
  @Post("sessions/:id/simulate")
  @HttpCode(200)
  simulate(@CurrentUser() user: AuthUser, @Param("id") raw: string, @Body() body: unknown) {
    if (process.env.NODE_ENV === "production") throw new NotFoundException();
    const input = parse(schemas.simulate, body);
    return this.recordings.simulateBot(user.id, sessionId(raw), input.status, input.reason);
  }
}

/** Bot provider callbacks, signed with Standard Webhooks (RECORDING_BOT_WEBHOOK_SECRET). */
@Controller("v1/recording/providers")
export class RecordingWebhookController {
  private readonly logger = new Logger(RecordingWebhookController.name);

  constructor(
    @Inject(MeetingRecordingService) private readonly recordings: MeetingRecordingService,
    @Inject(BOT_PROVIDER) private readonly provider: BotProvider | null,
  ) {}

  @Post("webhook")
  @HttpCode(200)
  async webhook(
    @Req() request: RawBodyRequest<FastifyRequest>,
    @Headers("webhook-id") webhookId: string | undefined,
    @Headers("webhook-timestamp") timestamp: string | undefined,
    @Headers("webhook-signature") signature: string | undefined,
    @Headers("x-webhook-signature") providerSignature: string | undefined,
  ) {
    if (!this.provider) throw new ServiceUnavailableException("Bot recording webhooks are not configured");
    const raw = request.rawBody;
    if (!raw) throw new BadRequestException("Raw body unavailable");
    let verified: { ok: true } | { ok: false; reason: string };
    if (this.provider.verifyWebhook) {
      verified = this.provider.verifyWebhook({ "x-webhook-signature": providerSignature }, raw);
    } else {
      const secret = process.env.RECORDING_BOT_WEBHOOK_SECRET?.trim();
      if (!secret) throw new ServiceUnavailableException("Bot recording webhooks are not configured");
      verified = verifyWebhook(secret, { id: webhookId, timestamp, signature }, raw);
    }
    if (!verified.ok) {
      this.logger.warn(`Rejected recording webhook ${webhookId ?? "?"}: ${verified.reason}`);
      throw new UnauthorizedException("Invalid webhook signature");
    }
    let body: unknown;
    try {
      body = JSON.parse(raw.toString("utf8"));
    } catch {
      throw new BadRequestException("Invalid JSON");
    }
    // Store/processing errors surface as 5xx so the provider retries; applying is idempotent.
    const outcomes = await this.recordings.handleProviderEvents(this.provider.parseWebhook(body));
    return { received: true, outcomes };
  }
}
