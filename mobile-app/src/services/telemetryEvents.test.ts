import { describe, expect, it } from "vitest";
import { resolveTelemetryConfig } from "../config/telemetry";
import { durationBucket, latencyBucket, sanitizeProps } from "./telemetryEvents";

describe("sanitizeProps", () => {
  it("keeps flags, counts and short codes", () => {
    expect(sanitizeProps({ ok: true, sources: 3, source: "meet_import", duration: "5-15m" })).toEqual({
      ok: true,
      sources: 3,
      source: "meet_import",
      duration: "5-15m",
    });
  });

  it("drops anything that could carry content", () => {
    expect(
      sanitizeProps({
        question: "What did I promise Priya?", // spaces: free text
        title: "a".repeat(40), // too long
        link: "https://meet.google.com/abc-defg-hij", // slashes
        nested: { a: 1 },
        list: ["x"],
        missing: undefined,
        notANumber: Number.NaN,
      }),
    ).toEqual({});
  });

  it("drops keys that aren't snake_case codes", () => {
    expect(sanitizeProps({ "Bad Key": true, $set: true, ok: true })).toEqual({ ok: true });
  });
});

describe("buckets", () => {
  it("buckets durations instead of sending exact lengths", () => {
    expect(durationBucket(30_000)).toBe("<1m");
    expect(durationBucket(4 * 60_000)).toBe("1-5m");
    expect(durationBucket(45 * 60_000)).toBe("30-60m");
    expect(durationBucket(3 * 3_600_000)).toBe("60m+");
  });

  it("buckets answer latency", () => {
    expect(latencyBucket(1_500)).toBe("<2s");
    expect(latencyBucket(7_000)).toBe("5-10s");
  });
});

describe("resolveTelemetryConfig", () => {
  it("is off without a key", () => {
    expect(resolveTelemetryConfig({})).toBeNull();
  });

  it("defaults to PostHog's EU host", () => {
    expect(resolveTelemetryConfig({ EXPO_PUBLIC_POSTHOG_KEY: "phc_x" })).toEqual({ key: "phc_x", host: "https://eu.i.posthog.com" });
  });

  it("refuses a non-HTTPS host", () => {
    expect(resolveTelemetryConfig({ EXPO_PUBLIC_POSTHOG_KEY: "phc_x", EXPO_PUBLIC_POSTHOG_HOST: "http://ph.local" })).toBeNull();
  });
});
