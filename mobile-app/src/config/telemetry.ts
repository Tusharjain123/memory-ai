export type TelemetryConfig = {
  /** PostHog project API key (public by design: it can only send events). */
  key: string;
  /** PostHog ingestion host, e.g. https://eu.i.posthog.com. */
  host: string;
};

const DEFAULT_HOST = "https://eu.i.posthog.com";

/**
 * Usage metrics are optional. Without a key the app sends nothing at all and
 * never asks for consent; with one, it still sends only after the person opts in.
 */
export function resolveTelemetryConfig(env: Record<string, string | undefined>): TelemetryConfig | null {
  const key = env.EXPO_PUBLIC_POSTHOG_KEY?.trim();
  if (!key) return null;
  const host = (env.EXPO_PUBLIC_POSTHOG_HOST?.trim() || DEFAULT_HOST).replace(/\/+$/, "");
  // Events leave the device, so only ever over HTTPS.
  if (!/^https:\/\//.test(host)) return null;
  return { key, host };
}

// Expo only inlines EXPO_PUBLIC_* when accessed statically.
export const TELEMETRY_CONFIG = resolveTelemetryConfig({
  EXPO_PUBLIC_POSTHOG_KEY: process.env.EXPO_PUBLIC_POSTHOG_KEY,
  EXPO_PUBLIC_POSTHOG_HOST: process.env.EXPO_PUBLIC_POSTHOG_HOST,
});
