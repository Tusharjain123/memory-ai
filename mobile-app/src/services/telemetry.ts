import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { AppState, Platform } from "react-native";
import { create } from "zustand";
import { TELEMETRY_CONFIG } from "../config/telemetry";
import { isDesktop } from "../platform/desktop";
import { sanitizeProps, type TelemetryEvent, type TelemetryEvents } from "./telemetryEvents";

/*
 * Usage metrics (PostHog), opt-in. A tiny client over PostHog's capture API
 * instead of the SDK, so nothing is collected automatically (no autocapture,
 * no screen recording) and the same code runs on the phone and in the desktop
 * app. Only the events in telemetryEvents.ts can be sent, and only after the
 * person turns on "Share usage data". With no PostHog key configured, this
 * module does nothing.
 */

export type UsageConsent = "unknown" | "granted" | "denied";

const CONSENT_KEY = "reweave.usage-sharing.v1";
const ANON_KEY = "reweave.usage-anon-id";
const FLUSH_AFTER_MS = 10_000;
const FLUSH_AT = 20;
const MAX_QUEUE = 200;

type Captured = { event: string; distinct_id: string; timestamp: string; properties: Record<string, unknown> };

type SharingState = { consent: UsageConsent; loaded: boolean };
/** Whether this device shares usage data. Read it in UI; change it with setUsageSharing(). */
export const useUsageSharing = create<SharingState>(() => ({ consent: "unknown", loaded: false }));

/** True when this build can send usage data at all (a PostHog key is configured). */
export const telemetryAvailable = TELEMETRY_CONFIG !== null;

let anonId: string | null = null;
let userKey: string | null = null;
let queue: Captured[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;

const platform = isDesktop() ? "desktop" : Platform.OS;
const appVersion = Constants.expoConfig?.version ?? "unknown";

function granted(): boolean {
  return TELEMETRY_CONFIG !== null && useUsageSharing.getState().consent === "granted";
}

async function newAnonId(): Promise<string> {
  const id = `anon-${Crypto.randomUUID().replace(/-/g, "")}`;
  await SecureStore.setItemAsync(ANON_KEY, id);
  return id;
}

/** Load the saved choice and anonymous id; flush when the app goes to the background. Safe to call more than once. */
export async function initTelemetry(): Promise<void> {
  if (started) return;
  started = true;
  const stored = await SecureStore.getItemAsync(CONSENT_KEY).catch(() => null);
  const consent: UsageConsent = stored === "granted" || stored === "denied" ? stored : "unknown";
  useUsageSharing.setState({ consent, loaded: true });
  if (!TELEMETRY_CONFIG) return;
  const existing = await SecureStore.getItemAsync(ANON_KEY).catch(() => null);
  anonId = existing && /^anon-[a-f0-9]{32}$/.test(existing) ? existing : await newAnonId();
  AppState.addEventListener("change", (state) => {
    if (state !== "active") void flush();
  });
}

/**
 * Record one usage event. Silently does nothing unless this build has a
 * PostHog key and the person opted in. Properties pass through sanitizeProps().
 */
export function track<E extends TelemetryEvent>(
  event: E,
  ...[props]: TelemetryEvents[E] extends Record<string, never> ? [] : [TelemetryEvents[E]]
): void {
  if (!granted() || !anonId) return;
  enqueue(event, sanitizeProps((props ?? {}) as Record<string, unknown>));
}

function enqueue(event: string, properties: Record<string, unknown>): void {
  queue.push({
    event,
    distinct_id: userKey ?? anonId!,
    timestamp: new Date().toISOString(),
    properties: {
      ...properties,
      platform,
      app_version: appVersion,
      $lib: "reweave-app",
      // Anonymous visitors don't get a PostHog person profile; signed-in ones do (by a hashed id).
      $process_person_profile: userKey !== null,
    },
  });
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
  if (queue.length >= FLUSH_AT) void flush();
  else timer ??= setTimeout(() => void flush(), FLUSH_AFTER_MS);
}

/** Send queued events. Failures keep them for the next attempt (bounded by MAX_QUEUE). */
export async function flush(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!TELEMETRY_CONFIG || !queue.length) return;
  if (!granted()) {
    queue = [];
    return;
  }
  const batch = queue;
  queue = [];
  try {
    const response = await fetch(`${TELEMETRY_CONFIG.host}/batch/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: TELEMETRY_CONFIG.key, batch }),
    });
    if (!response.ok && response.status >= 500) queue = [...batch, ...queue].slice(-MAX_QUEUE);
  } catch {
    queue = [...batch, ...queue].slice(-MAX_QUEUE);
  }
}

/**
 * Link this device's events to the signed-in account, by a one-way hash of the
 * account id (PostHog never sees the id or email). Pass null on sign-out: the
 * device then gets a fresh anonymous id, so later events aren't tied to the account.
 */
export async function identifyUser(userId: string | null): Promise<void> {
  if (!TELEMETRY_CONFIG || !anonId) return;
  if (!userId) {
    if (userKey === null) return;
    await flush();
    userKey = null;
    anonId = await newAnonId();
    return;
  }
  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `reweave:${userId}`);
  const next = `u-${hash.slice(0, 32)}`;
  if (next === userKey) return;
  userKey = next;
  if (granted()) enqueue("$identify", { $anon_distinct_id: anonId });
}

/** Turn usage sharing on or off for this device. Turning it off drops anything not yet sent. */
export async function setUsageSharing(enabled: boolean): Promise<void> {
  const consent: UsageConsent = enabled ? "granted" : "denied";
  await SecureStore.setItemAsync(CONSENT_KEY, consent);
  useUsageSharing.setState({ consent });
  if (enabled) {
    track("usage_sharing_changed", { enabled: true });
  } else {
    // Opting out means nothing more leaves the device, not even a note that they opted out.
    if (timer) clearTimeout(timer);
    timer = null;
    queue = [];
  }
}
