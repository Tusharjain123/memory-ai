/*
 * The complete list of usage events Reweave can send, and what each may carry.
 * Nothing else can be sent: track() only accepts these names and properties,
 * and sanitizeProps() drops any value that could hold content. Properties are
 * short codes, counts, flags and buckets — never transcripts, questions,
 * answers, names, titles or links.
 *
 * No onboarding events: sharing is opt-in and the question comes right after
 * onboarding, so nothing from onboarding could ever be sent.
 */

export type RecordingSource = "phone" | "desktop" | "meet_import" | "meeting";
export type DurationBucket = "<1m" | "1-5m" | "5-15m" | "15-30m" | "30-60m" | "60m+";
export type LatencyBucket = "<2s" | "2-5s" | "5-10s" | "10s+";

export type TelemetryEvents = {
  app_opened: { cold: boolean };
  signed_in: Record<string, never>;
  signed_out: Record<string, never>;
  recording_started: { source: RecordingSource };
  recording_finished: { source: RecordingSource; duration: DurationBucket };
  memory_ready: { source: RecordingSource; count: number };
  processing_failed: { stage: string };
  review_item: { action: "kept" | "discarded"; type: string };
  ask_submitted: { scoped: boolean };
  ask_answered: { found: boolean; sources: number; latency: LatencyBucket };
  source_opened: Record<string, never>;
  brief_opened: Record<string, never>;
  bot_sent: { ok: boolean };
  cloud_sync_toggled: { enabled: boolean };
  paywall_viewed: { reason: string };
  trial_started: Record<string, never>;
  topup_started: { pack: string };
  tokens_low: Record<string, never>;
  usage_sharing_changed: { enabled: boolean };
};

export type TelemetryEvent = keyof TelemetryEvents;
export type SafeValue = string | number | boolean;

/** Short codes only: letters, digits and a few separators, max 32 characters. */
const SAFE_STRING = /^[A-Za-z0-9_.:<>+-]{1,32}$/;

/**
 * Keeps only values that cannot carry content: booleans, finite numbers and
 * short code-like strings. Anything else (free text, objects, long strings) is
 * dropped rather than sent.
 */
export function sanitizeProps(props: Record<string, unknown>): Record<string, SafeValue> {
  const safe: Record<string, SafeValue> = {};
  for (const [key, value] of Object.entries(props)) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(key)) continue;
    if (typeof value === "boolean") safe[key] = value;
    else if (typeof value === "number" && Number.isFinite(value)) safe[key] = Math.round(value * 100) / 100;
    else if (typeof value === "string" && SAFE_STRING.test(value)) safe[key] = value;
  }
  return safe;
}

export function durationBucket(ms: number): DurationBucket {
  const min = ms / 60_000;
  if (min < 1) return "<1m";
  if (min < 5) return "1-5m";
  if (min < 15) return "5-15m";
  if (min < 30) return "15-30m";
  if (min < 60) return "30-60m";
  return "60m+";
}

export function latencyBucket(ms: number): LatencyBucket {
  if (ms < 2_000) return "<2s";
  if (ms < 5_000) return "2-5s";
  if (ms < 10_000) return "5-10s";
  return "10s+";
}
