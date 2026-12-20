import { describe, expect, it, vi } from "vitest";
import {
  AttendeeBotProvider,
  attendeeConfigFromEnv,
  loadBotImage,
  loadBotPausedImage,
  canonicalJson,
  mapAttendeeState,
  signAttendeeWebhook,
  verifyAttendeeWebhook, botMaxUptimeSeconds } from "../src/meetings/attendee-provider.js";
import { BotProviderRejectedError, BotProviderUncertainError } from "../src/meetings/bot-provider.js";
import { createBotProvider } from "../src/meetings/meetings.module.js";
import { artifactHostAllowed } from "../src/meetings/meeting-resolver.js";

const SECRET = Buffer.from("attendee-test-secret").toString("base64");
const config = {
  apiUrl: "http://attendee.local",
  apiKey: "key_123",
  webhookSecret: SECRET,
  webhookUrl: "https://api.example.com/v1/recording/providers/webhook",
};

type Call = { method: string; url: string; body: unknown; auth: string | null };

function fakeFetch(routes: Record<string, (call: Call) => Response | Promise<Response>>) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const call: Call = {
      method,
      url,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      auth: new Headers(init?.headers).get("authorization"),
    };
    calls.push(call);
    const path = url.replace(config.apiUrl, "");
    const handler = routes[`${method} ${path}`];
    if (!handler) return new Response("not found", { status: 404 });
    return handler(call);
  }) as typeof fetch;
  return { impl, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Attendee state mapping", () => {
  it("collapses Attendee states onto the five bot statuses", () => {
    expect(mapAttendeeState("joining")).toBe("joining");
    expect(mapAttendeeState("joined_not_recording")).toBe("joining");
    expect(mapAttendeeState("waiting_room")).toBe("waiting_admission");
    expect(mapAttendeeState("joined_recording")).toBe("recording");
    expect(mapAttendeeState("joined_recording_paused")).toBe("recording");
    expect(mapAttendeeState("ended")).toBe("ended");
    expect(mapAttendeeState("fatal_error")).toBe("failed");
    expect(mapAttendeeState("joined_recording_permission_denied")).toBe("failed");
  });

  it("does not report ended until post-processing has finished", () => {
    expect(mapAttendeeState("leaving")).toBeNull();
    expect(mapAttendeeState("post_processing")).toBeNull();
    expect(mapAttendeeState("data_deleted")).toBeNull();
    expect(mapAttendeeState("some_future_state")).toBeNull();
  });
});

describe("Attendee webhook signatures", () => {
  const payload = {
    trigger: "bot.state_change",
    bot_id: "bot_1",
    idempotency_key: "evt-1",
    bot_metadata: { externalKey: "k1" },
    data: { new_state: "joined_recording", old_state: "joining", note: "café" },
  };

  it("canonicalises with sorted keys and no whitespace", () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: "é" }] })).toBe('{"a":[{"c":"é","d":2}],"b":1}');
  });

  it("accepts a correctly signed body regardless of key order or spacing on the wire", () => {
    const signature = signAttendeeWebhook(SECRET, payload);
    const { data, ...rest } = payload;
    const wire = Buffer.from(JSON.stringify({ data, ...rest }, null, 2));
    expect(verifyAttendeeWebhook(SECRET, signature, wire).ok).toBe(true);
  });

  it("rejects tampered bodies, wrong secrets and missing signatures", () => {
    const signature = signAttendeeWebhook(SECRET, payload);
    const tampered = Buffer.from(JSON.stringify({ ...payload, bot_id: "bot_2" }));
    expect(verifyAttendeeWebhook(SECRET, signature, tampered)).toMatchObject({ ok: false });
    const other = Buffer.from("other").toString("base64");
    expect(verifyAttendeeWebhook(other, signature, Buffer.from(JSON.stringify(payload)))).toMatchObject({ ok: false });
    expect(verifyAttendeeWebhook(SECRET, undefined, Buffer.from("{}"))).toMatchObject({ ok: false });
    expect(verifyAttendeeWebhook(SECRET, signature, Buffer.from("not json"))).toMatchObject({ ok: false });
  });

  it("is exposed through the provider for the webhook controller", () => {
    const provider = new AttendeeBotProvider(config);
    const raw = Buffer.from(JSON.stringify(payload));
    expect(provider.verifyWebhook({ "x-webhook-signature": signAttendeeWebhook(SECRET, payload) }, raw)).toEqual({ ok: true });
    expect(provider.verifyWebhook({}, raw)).toMatchObject({ ok: false });
  });
});

describe("Attendee webhook parsing", () => {
  const provider = new AttendeeBotProvider(config);
  const event = (data: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    idempotency_key: "evt-1",
    bot_id: "bot_1",
    bot_metadata: { externalKey: "sess:1" },
    trigger: "bot.state_change",
    data: { created_at: "2026-11-21T10:00:00.000Z", ...data },
    ...extra,
  });

  it("maps a state change into a bot event with our external key", () => {
    expect(provider.parseWebhook(event({ new_state: "joined_recording", old_state: "joining" }))).toEqual([
      {
        eventId: "evt-1",
        botId: "bot_1",
        externalKey: "sess:1",
        status: "recording",
        reason: null,
        occurredAt: "2026-11-21T10:00:00.000Z",
      },
    ]);
  });

  it("carries failure reasons", () => {
    const [failed] = provider.parseWebhook(
      event({ new_state: "fatal_error", event_type: "could_not_join", event_sub_type: "meeting_not_found" }),
    );
    expect(failed).toMatchObject({ status: "failed", reason: "meeting_not_found" });
    const [guests] = provider.parseWebhook(
      event({ new_state: "fatal_error", event_type: "could_not_join", event_sub_type: "login_required" }),
    );
    expect(guests?.reason).toBe("guests_not_allowed");
    const [denied] = provider.parseWebhook(
      event({ new_state: "ended", event_type: "could_not_join", event_sub_type: "request_to_join_denied" }),
    );
    expect(denied).toMatchObject({ status: "ended", reason: "admission_denied" });
  });

  it("drops other triggers, interim states and malformed bodies", () => {
    expect(provider.parseWebhook(event({ new_state: "post_processing" }))).toEqual([]);
    expect(provider.parseWebhook(event({ new_state: "joined_recording" }, { trigger: "transcript.update" }))).toEqual([]);
    expect(provider.parseWebhook(event({ new_state: "joined_recording" }, { bot_id: "" }))).toEqual([]);
    expect(provider.parseWebhook(null)).toEqual([]);
    expect(provider.parseWebhook("x")).toEqual([]);
  });
});

describe("Attendee API calls", () => {
  const input = { externalKey: "sess:1", meetingUrl: "https://meet.google.com/abc-defg-hij", botName: "Notetaker", video: false };

  it("creates an audio-only bot with dedup key, metadata and a per-bot webhook", async () => {
    const { impl, calls } = fakeFetch({ "POST /api/v1/bots": () => json({ id: "bot_1", state: "joining" }, 201) });
    await expect(new AttendeeBotProvider(config, impl).createBot(input)).resolves.toEqual({ botId: "bot_1" });
    expect(calls[0]).toMatchObject({
      auth: "Token key_123",
      body: {
        meeting_url: input.meetingUrl,
        bot_name: "Notetaker",
        deduplication_key: "sess:1",
        metadata: { externalKey: "sess:1" },
        recording_settings: { format: "mp3" },
        webhooks: [{ url: config.webhookUrl, triggers: ["bot.state_change"] }],
        automatic_leave_settings: {
          only_participant_in_meeting_timeout_seconds: 60,
          silence_activate_after_seconds: 120,
          silence_timeout_seconds: 600,
          max_uptime_seconds: 3 * 3600,
        },
      },
    });
  });

  it("joins Meet signed in when the Google bot login is on", async () => {
    const { impl, calls } = fakeFetch({ "POST /api/v1/bots": () => json({ id: "bot_1" }, 201) });
    await new AttendeeBotProvider({ ...config, googleLogin: true }, impl).createBot(input);
    expect((calls[0]?.body as { google_meet_settings?: unknown }).google_meet_settings).toEqual({ use_login: true, login_mode: "always" });
    const plain = fakeFetch({ "POST /api/v1/bots": () => json({ id: "bot_2" }, 201) });
    await new AttendeeBotProvider(config, plain.impl).createBot(input);
    expect((plain.calls[0]?.body as { google_meet_settings?: unknown }).google_meet_settings).toBeUndefined();
  });

  it("sends Teams bots as guests even when the Google bot login is on", async () => {
    const { impl, calls } = fakeFetch({ "POST /api/v1/bots": () => json({ id: "bot_3" }, 201) });
    const teams = "https://teams.live.com/meet/9876543210123?p=AbCdEf123";
    await new AttendeeBotProvider({ ...config, googleLogin: true }, impl).createBot({ ...input, meetingUrl: teams });
    expect(calls[0]?.body).toMatchObject({ meeting_url: teams });
    expect((calls[0]?.body as { google_meet_settings?: unknown }).google_meet_settings).toBeUndefined();
  });

  it("caps how long a bot may stay, from RECORDING_BOT_MAX_HOURS", () => {
    expect(botMaxUptimeSeconds({})).toBe(3 * 3600);
    expect(botMaxUptimeSeconds({ RECORDING_BOT_MAX_HOURS: "1.5" })).toBe(5400);
    expect(botMaxUptimeSeconds({ RECORDING_BOT_MAX_HOURS: "100" })).toBe(12 * 3600);
    expect(botMaxUptimeSeconds({ RECORDING_BOT_MAX_HOURS: "nope" })).toBe(3 * 3600);
  });

  it("shows the configured image as the bot's camera", async () => {
    const { impl, calls } = fakeFetch({ "POST /api/v1/bots": () => json({ id: "bot_1" }, 201) });
    const botImage = { type: "image/png" as const, data: "iVBORw0KGgo=" };
    await new AttendeeBotProvider({ ...config, botImage }, impl).createBot(input);
    expect((calls[0]?.body as { bot_image: unknown }).bot_image).toEqual(botImage);
  });

  it("records mp4 when video is requested", async () => {
    const { impl, calls } = fakeFetch({ "POST /api/v1/bots": () => json({ id: "bot_1" }, 201) });
    await new AttendeeBotProvider(config, impl).createBot({ ...input, video: true });
    expect((calls[0]?.body as { recording_settings: unknown }).recording_settings).toEqual({ format: "mp4" });
  });

  it("adopts the existing bot when the dedup key is already live", async () => {
    const { impl } = fakeFetch({
      "POST /api/v1/bots": () => json({ error: "A bot with this deduplication_key already exists" }, 409),
      "GET /api/v1/bots?deduplication_key=sess%3A1": () => json({ results: [{ id: "bot_9", state: "joining", deduplication_key: "sess:1" }] }),
    });
    await expect(new AttendeeBotProvider(config, impl).createBot(input)).resolves.toEqual({ botId: "bot_9" });
  });

  it("classifies failures as rejected (do not retry) or uncertain (reconcile)", async () => {
    const bad = fakeFetch({ "POST /api/v1/bots": () => json({ meeting_url: ["Invalid meeting URL"] }, 400) });
    await expect(new AttendeeBotProvider(config, bad.impl).createBot(input)).rejects.toMatchObject({
      name: "BotProviderRejectedError",
      reason: "invalid_meeting_url",
    });
    const auth = fakeFetch({ "POST /api/v1/bots": () => json({}, 401) });
    await expect(new AttendeeBotProvider(config, auth.impl).createBot(input)).rejects.toBeInstanceOf(BotProviderRejectedError);
    const down = fakeFetch({ "POST /api/v1/bots": () => json({}, 503) });
    await expect(new AttendeeBotProvider(config, down.impl).createBot(input)).rejects.toBeInstanceOf(BotProviderUncertainError);
    const network = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(new AttendeeBotProvider(config, network).createBot(input)).rejects.toBeInstanceOf(BotProviderUncertainError);
  });

  it("finds a bot by our key, or null", async () => {
    const { impl } = fakeFetch({
      "GET /api/v1/bots?deduplication_key=sess%3A1": () => json({ results: [{ id: "bot_1", state: "ended", deduplication_key: "sess:1" }] }),
      "GET /api/v1/bots?deduplication_key=none": () => json({ results: [] }),
    });
    const provider = new AttendeeBotProvider(config, impl);
    await expect(provider.findBotByExternalKey("sess:1")).resolves.toEqual({ botId: "bot_1" });
    await expect(provider.findBotByExternalKey("none")).resolves.toBeNull();
  });

  it("returns no artifact until the bot has ended, then the presigned recording", async () => {
    let state = "post_processing";
    const { impl } = fakeFetch({
      "GET /api/v1/bots/bot_1": () => json({ id: "bot_1", state, recording_state: "complete" }),
      "GET /api/v1/bots/bot_1/recording": () => json({ url: "https://s3.example.com/b/rec.mp3?X-Amz-Signature=x", start_timestamp_ms: 1 }),
    });
    const provider = new AttendeeBotProvider(config, impl);
    await expect(provider.getArtifact("bot_1")).resolves.toBeNull();
    state = "ended";
    await expect(provider.getArtifact("bot_1")).resolves.toEqual({
      kind: "audio",
      url: "https://s3.example.com/b/rec.mp3?X-Amz-Signature=x",
      mimetype: "audio/mpeg",
      expiresAt: null,
    });
  });

  it("reads a bot's state directly, remembering it recorded even after it ended", async () => {
    let bot: Record<string, unknown> = { id: "bot_1", state: "joined_not_recording", events: [{ type: "join_requested" }] };
    const { impl } = fakeFetch({ "GET /api/v1/bots/bot_1": () => json(bot) });
    const provider = new AttendeeBotProvider(config, impl);
    await expect(provider.getBotStatus("bot_1")).resolves.toEqual({ status: "joining", recorded: false, reason: null });

    // The case that stranded a session: only "joining" was delivered, the bot then recorded and ended.
    bot = {
      id: "bot_1",
      state: "ended",
      recording_state: "complete",
      events: [
        { type: "join_requested" },
        { type: "joined_meeting" },
        { type: "recording_permission_granted" },
        { type: "leave_requested", sub_type: "auto_leave_only_participant_in_meeting" },
        { type: "left_meeting" },
        { type: "post_processing_completed" },
      ],
    };
    await expect(provider.getBotStatus("bot_1")).resolves.toMatchObject({ status: "ended", recorded: true });

    bot = { id: "bot_1", state: "fatal_error", events: [{ type: "fatal_error", sub_type: "bot_crashed" }] };
    await expect(provider.getBotStatus("bot_1")).resolves.toEqual({ status: "failed", recorded: false, reason: "bot_crashed" });
    await expect(provider.getBotStatus("bot_missing")).resolves.toBeNull();
  });

  it("adds caption speaker turns relative to the recording start, best effort", async () => {
    const { impl } = fakeFetch({
      "GET /api/v1/bots/bot_1": () => json({ id: "bot_1", state: "ended", recording_state: "complete" }),
      "GET /api/v1/bots/bot_1/recording": () => json({ url: "https://s3.example.com/b/rec.mp3", start_timestamp_ms: 1_000_000 }),
      "GET /api/v1/bots/bot_1/transcript": () => json([
        { speaker_name: "Mansi", timestamp_ms: 1_002_000, duration_ms: 3_000, transcription: { transcript: "Hello" } },
        { speaker_name: " ", timestamp_ms: 1_006_000, duration_ms: 1_000 },
        { speaker_name: "Tushar", timestamp_ms: 990_000, duration_ms: 2_000 },
        { speaker_name: "Tushar", timestamp_ms: 1_010_000, duration_ms: null },
      ]),
    });
    await expect(new AttendeeBotProvider(config, impl).getArtifact("bot_1")).resolves.toMatchObject({
      kind: "audio",
      speakerTurns: [
        { name: "Mansi", startMs: 2_000, endMs: 5_000 },
        { name: "Tushar", startMs: 10_000, endMs: 10_000 },
      ],
    });

    const broken = fakeFetch({
      "GET /api/v1/bots/bot_1": () => json({ id: "bot_1", state: "ended", recording_state: "complete" }),
      "GET /api/v1/bots/bot_1/recording": () => json({ url: "https://s3.example.com/b/rec.mp3", start_timestamp_ms: 1 }),
      "GET /api/v1/bots/bot_1/transcript": () => json({ error: "boom" }, 500),
    });
    const artifact = await new AttendeeBotProvider(config, broken.impl).getArtifact("bot_1");
    expect(artifact).not.toHaveProperty("speakerTurns");
  });

  it("labels mp4 recordings as video and surfaces failed recordings", async () => {
    const mp4 = fakeFetch({
      "GET /api/v1/bots/bot_1": () => json({ id: "bot_1", state: "ended", recording_state: "complete" }),
      "GET /api/v1/bots/bot_1/recording": () => json({ url: "https://s3.example.com/b/rec.mp4?sig=1" }),
    });
    await expect(new AttendeeBotProvider(config, mp4.impl).getArtifact("bot_1")).resolves.toMatchObject({ mimetype: "video/mp4" });
    const failed = fakeFetch({ "GET /api/v1/bots/bot_1": () => json({ id: "bot_1", state: "ended", recording_state: "failed" }) });
    await expect(new AttendeeBotProvider(config, failed.impl).getArtifact("bot_1")).rejects.toThrow(/recording failed/);
  });

  it("treats leave/delete on an already-finished bot as done", async () => {
    const { impl, calls } = fakeFetch({
      "POST /api/v1/bots/bot_1/leave": () => json({ error: "not in a leavable state" }, 400),
      "POST /api/v1/bots/bot_1/delete_data": () => json({ id: "bot_1", state: "data_deleted" }),
    });
    const provider = new AttendeeBotProvider(config, impl);
    await expect(provider.leave("bot_1")).resolves.toBeUndefined();
    await expect(provider.deleteMedia("bot_1")).resolves.toBeUndefined();
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST http://attendee.local/api/v1/bots/bot_1/leave",
      "POST http://attendee.local/api/v1/bots/bot_1/delete_data",
    ]);
    const broken = fakeFetch({ "POST /api/v1/bots/bot_1/leave": () => json({}, 500) });
    await expect(new AttendeeBotProvider(config, broken.impl).leave("bot_1")).rejects.toThrow(/500/);
  });
});

describe("Attendee configuration", () => {
  const env = {
    RECORDING_BOT_PROVIDER: "attendee",
    ATTENDEE_API_URL: "http://localhost:8000/",
    ATTENDEE_API_KEY: "k",
    ATTENDEE_WEBHOOK_SECRET: SECRET,
    PUBLIC_API_URL: "https://api.example.com/",
  };

  it("derives the webhook URL from PUBLIC_API_URL unless overridden", () => {
    expect(attendeeConfigFromEnv(env)).toMatchObject({
      apiUrl: "http://localhost:8000",
      webhookUrl: "https://api.example.com/v1/recording/providers/webhook",
    });
    expect(attendeeConfigFromEnv({ ...env, ATTENDEE_WEBHOOK_URL: "http://host.docker.internal:3000/hook" }).webhookUrl).toBe(
      "http://host.docker.internal:3000/hook",
    );
  });

  it("loads the bot image from a path, the bundled default, or not at all", () => {
    const read = () => Buffer.from("png-bytes");
    expect(loadBotImage({ ATTENDEE_BOT_IMAGE: "art/bot.png" }, read)).toEqual({ type: "image/png", data: Buffer.from("png-bytes").toString("base64") });
    expect(loadBotImage({ ATTENDEE_BOT_IMAGE: "art/bot.JPG" }, read)?.type).toBe("image/jpeg");
    expect(loadBotImage({ ATTENDEE_BOT_IMAGE: "off" }, read)).toBeUndefined();
    expect(loadBotImage({}, read, () => false)).toBeUndefined();
    expect(loadBotImage({}, read, () => true)?.type).toBe("image/png");
    expect(() => loadBotImage({ ATTENDEE_BOT_IMAGE: "art/bot.gif" }, read)).toThrow(/png or \.jpg/);
  });

  it("loads the paused card unless it or the bot image is off", () => {
    const read = () => Buffer.from("paused");
    expect(loadBotPausedImage({}, read, () => true)).toEqual({ type: "image/png", data: Buffer.from("paused").toString("base64") });
    expect(loadBotPausedImage({}, read, () => false)).toBeUndefined();
    expect(loadBotPausedImage({ ATTENDEE_BOT_PAUSED_IMAGE: "off" }, read, () => true)).toBeUndefined();
    expect(loadBotPausedImage({ ATTENDEE_BOT_IMAGE: "off" }, read, () => true)).toBeUndefined();
  });

  it("shows the paused card on pause and the normal card on resume", async () => {
    const normal = { type: "image/png" as const, data: "bm9ybWFs" };
    const pausedCard = { type: "image/png" as const, data: "cGF1c2Vk" };
    const { impl, calls } = fakeFetch({
      "POST /api/v1/bots/bot_1/pause_recording": () => json({}, 200),
      "POST /api/v1/bots/bot_1/resume_recording": () => json({}, 200),
      "POST /api/v1/bots/bot_1/output_image": () => json({}, 200),
    });
    const provider = new AttendeeBotProvider({ ...config, botImage: normal, botPausedImage: pausedCard }, impl);
    await provider.setRecordingPaused("bot_1", true);
    await provider.setRecordingPaused("bot_1", false);
    const images = calls.filter((call) => call.url.endsWith("/output_image")).map((call) => call.body);
    expect(images).toEqual([pausedCard, normal]);
  });

  it("still pauses when the card can't be swapped, and skips it without a paused card", async () => {
    const { impl, calls } = fakeFetch({
      "POST /api/v1/bots/bot_1/pause_recording": () => json({}, 200),
      "POST /api/v1/bots/bot_1/output_image": () => json({ error: "cannot play media" }, 400),
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const card = { type: "image/png" as const, data: "eA==" };
    await expect(new AttendeeBotProvider({ ...config, botImage: card, botPausedImage: card }, impl).setRecordingPaused("bot_1", true)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    const plain = fakeFetch({ "POST /api/v1/bots/bot_1/pause_recording": () => json({}, 200) });
    await new AttendeeBotProvider({ ...config, botImage: card }, plain.impl).setRecordingPaused("bot_1", true);
    expect(plain.calls.map((call) => call.url)).toEqual(["http://attendee.local/api/v1/bots/bot_1/pause_recording"]);
  });

  it("refuses to start half-configured", () => {
    expect(() => attendeeConfigFromEnv({ ...env, ATTENDEE_API_KEY: "" })).toThrow(/ATTENDEE_API_KEY/);
    expect(() => createBotProvider({ ...env, ATTENDEE_WEBHOOK_SECRET: undefined })).toThrow(/ATTENDEE_WEBHOOK_SECRET/);
    expect(createBotProvider(env)?.name).toBe("attendee");
  });
});

describe("artifact hosts over http", () => {
  it("only allows http when explicitly enabled", () => {
    expect(artifactHostAllowed("http://192.168.1.5:9000/b/rec.mp3", ["192.168.1.5"])).toBe(false);
    expect(artifactHostAllowed("http://192.168.1.5:9000/b/rec.mp3", ["192.168.1.5"], true)).toBe(true);
    expect(artifactHostAllowed("http://evil.example/rec.mp3", ["192.168.1.5"], true)).toBe(false);
    expect(artifactHostAllowed("ftp://192.168.1.5/rec.mp3", ["192.168.1.5"], true)).toBe(false);
  });
});
