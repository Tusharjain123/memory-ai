import { brandedPage } from "../common/branded-page";
import {
  BadRequestException,
  Logger,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import type { GoogleConnectionStatus, GoogleMeeting, ProcessingJobState } from "../contracts";
import { CurrentUser, RequireUser } from "../auth/auth.decorators.js";
import type { AuthUser } from "../auth/supabase-jwt.js";
import { mapWithConcurrency } from "../processing/ollama.service.js";
import { ProcessingQueueService } from "../processing/processing-queue.service.js";
import { GoogleCalendarService } from "./google-calendar.service.js";
import { GoogleApiException } from "./google-errors.js";
import { GoogleMeetService } from "./google-meet.service.js";
import { googleConfig, GoogleOAuthService } from "./google-oauth.service.js";
import { appReturnUrl, googleConsentUrl, oauthRedirectUri, readOAuthState, signOAuthState } from "./google-oauth-flow.js";

const DAY_MS = 24 * 60 * 60_000;
const MAX_RANGE_MS = 62 * DAY_MS;

export function parseMeetingRange(
  fromRaw: string | undefined,
  toRaw: string | undefined,
  now = Date.now(),
): { from: Date; to: Date } {
  const from = fromRaw ? new Date(fromRaw) : new Date(now - 14 * DAY_MS);
  const to = toRaw ? new Date(toRaw) : new Date(now + 7 * DAY_MS);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
    throw new BadRequestException("from and to must be ISO dates with from before to");
  }
  if (to.getTime() - from.getTime() > MAX_RANGE_MS) {
    throw new BadRequestException("Meeting range can be at most 62 days");
  }
  return { from, to };
}

/** Google Calendar + Meet for a connected account. Requires Connect Google. */
@Controller("v1/me/google")
@RequireUser()
export class GoogleController {
  constructor(
    private readonly oauth: GoogleOAuthService,
    private readonly calendar: GoogleCalendarService,
    private readonly meet: GoogleMeetService,
    private readonly queue: ProcessingQueueService,
  ) {}

  /**
   * Starts "Connect Calendar & Meet": returns Google's consent page for the
   * app to open in the browser. Google then calls /v1/google/oauth/callback.
   */
  @Post("oauth/start")
  @HttpCode(200)
  startOAuth(@CurrentUser() user: AuthUser, @Body() body?: { returnTo?: unknown }): { url: string } {
    const { clientId, key } = googleConfig();
    const redirectUri = oauthRedirectUri();
    if (!redirectUri) throw new ServiceUnavailableException("PUBLIC_API_URL is not configured");
    // The desktop app finishes consent in the system browser, so it asks for a result page instead of an app link.
    const returnTo = body?.returnTo === "page" ? "page" : "app";
    return { url: googleConsentUrl({ clientId, redirectUri, state: signOAuthState(user.id, key, Date.now(), returnTo), loginHint: user.email }) };
  }

  @Post("connect")
  @HttpCode(200)
  connect(@CurrentUser() user: AuthUser, @Body() body: unknown): Promise<GoogleConnectionStatus> {
    const code =
      typeof body === "object" && body !== null && "serverAuthCode" in body
        ? String(body.serverAuthCode ?? "").trim()
        : "";
    if (!code) throw new BadRequestException("serverAuthCode is required");
    return this.oauth.connect(user.id, code);
  }

  @Get("status")
  status(@CurrentUser() user: AuthUser): Promise<GoogleConnectionStatus> {
    return this.oauth.status(user.id);
  }

  @Delete()
  @HttpCode(204)
  async disconnect(@CurrentUser() user: AuthUser): Promise<void> {
    await this.oauth.disconnect(user.id);
  }

  @Get("meetings")
  async meetings(
    @CurrentUser() user: AuthUser,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ): Promise<GoogleMeeting[]> {
    const range = parseMeetingRange(from, to);
    // Every timed event is shown on the calendar; only Meet calls can have transcripts.
    const events = await this.calendar.listEvents(user.id, range.from, range.to);
    return mapWithConcurrency(events, 4, async (event) => ({
      ...event,
      ...(await this.meet.transcriptInfo(user.id, event)),
    }));
  }

  @Get("meetings/:eventId")
  async meeting(@CurrentUser() user: AuthUser, @Param("eventId") eventId: string): Promise<GoogleMeeting> {
    const event = await this.calendar.getEvent(user.id, eventId);
    if (!event) {
      throw new GoogleApiException(HttpStatus.NOT_FOUND, "google_not_found", "Meeting not found");
    }
    return { ...event, ...(await this.meet.transcriptInfo(user.id, event)) };
  }

  @Get("calendar/current")
  async currentEvent(@CurrentUser() user: AuthUser) {
    return { event: await this.calendar.currentEvent(user.id) };
  }

  @Get("calendar/next")
  async nextEvent(@CurrentUser() user: AuthUser) {
    return { event: await this.calendar.nextEvent(user.id) };
  }

  /** Starts processing a Meet transcript; poll POST v1/conversations/process/status. */
  @Post("meetings/:eventId/import")
  @HttpCode(202)
  async importMeeting(
    @CurrentUser() user: AuthUser,
    @Param("eventId") eventId: string,
  ): Promise<ProcessingJobState> {
    const event = await this.calendar.getEvent(user.id, eventId);
    if (!event) {
      throw new GoogleApiException(HttpStatus.NOT_FOUND, "no_transcript", "Meeting not found");
    }
    const transcript = await this.meet.fetchTranscript(user.id, event);
    const jobId = await this.queue.enqueue(
      { kind: "transcript", transcript, title: event.title },
      { userId: user.id },
    );
    return { status: "queued", jobId };
  }
}

/**
 * Public landing for Google's consent page. The signed `state` identifies the
 * account; the code is exchanged for a refresh token and the browser is sent
 * back into the app.
 */
@Controller("v1/google/oauth")
export class GoogleOAuthCallbackController {
  private readonly logger = new Logger(GoogleOAuthCallbackController.name);

  constructor(private readonly oauth: GoogleOAuthService) {}

  @Get("callback")
  async callback(
    @Res() reply: FastifyReply,
    @Query("code") code?: string,
    @Query("state") state?: string,
    @Query("error") googleError?: string,
  ): Promise<void> {
    let result: { connected: true } | { error: string };
    let returnTo: "app" | "page" = "app";
    try {
      const { key } = googleConfig();
      const parsed = state ? readOAuthState(state, key) : null;
      if (parsed) returnTo = parsed.returnTo;
      if (googleError) {
        result = { error: googleError === "access_denied" ? "cancelled" : googleError };
      } else if (!parsed || !code) {
        result = { error: "expired" };
      } else {
        await this.oauth.connect(parsed.userId, code, oauthRedirectUri() ?? "");
        result = { connected: true };
      }
    } catch (error) {
      const reason = error instanceof GoogleApiException
        ? String((error.getResponse() as { code?: string }).code ?? "failed")
        : error instanceof Error && /GOOGLE_CLIENT_ID|GOOGLE_TOKEN_ENCRYPTION_KEY/.test(error.message) ? "google_not_configured"
          : error instanceof Error && /SUPABASE/.test(error.message) ? "storage_not_configured" : "failed";
      this.logger.warn(`Google consent callback failed [${reason}]: ${error instanceof Error ? error.message : error}`);
      result = { error: reason };
    }
    if (returnTo === "page") {
      // Desktop: a plain result page; the app notices the connection by itself.
      void reply.status(200).type("text/html").send(resultPage("connected" in result, null));
      return;
    }
    const target = appReturnUrl(result);
    void reply
      .status(302)
      .header("Location", target)
      .type("text/html")
      .send(resultPage("connected" in result, target));
  }
}

/**
 * Shown after Google's consent page. With a target (phone), it hands the
 * browser back to the app; without one (desktop), it just reports the result.
 */
function resultPage(ok: boolean, target: string | null): string {
  return brandedPage({
    tone: ok ? "ok" : "error",
    title: ok ? "Google Calendar connected" : "Couldn't connect Google Calendar",
    body: ok
      ? target ? "Taking you back to Reweave." : "Head back to Reweave. It updates on its own, and you can close this tab."
      : target ? "Go back to Reweave and try again." : "Close this tab and try again from Reweave.",
    ...(target ? { action: { label: "Return to Reweave", href: target, redirect: true } } : {}),
  });
}
