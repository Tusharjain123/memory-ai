import * as Sentry from "@sentry/react-native";
import * as SecureStore from "expo-secure-store";
import Constants from "expo-constants";
import { Platform } from "react-native";
import type { ComponentType } from "react";
import { create } from "zustand";
import { isDesktop } from "../platform/desktop";

/*
 * Crash reports (Sentry). On by default, because a crash report carries no
 * conversation content: no user, IP, screenshots, view hierarchy or
 * breadcrumbs (they can hold on-screen text), and no performance tracing.
 * People can turn it off in Settings → Privacy. Without EXPO_PUBLIC_SENTRY_DSN
 * nothing is initialised at all.
 */

// Expo only inlines EXPO_PUBLIC_* when accessed statically.
const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim() || null;
const OFF_KEY = "reweave.crash-reports-off";

/** True when this build can send crash reports (a Sentry DSN is configured). */
export const crashReportingAvailable = DSN !== null;

type CrashState = { enabled: boolean };
/** Whether this device sends crash reports. Change it with setCrashReports(). */
export const useCrashReports = create<CrashState>(() => ({ enabled: true }));

let started = false;

/** Call once, as early as possible (module scope of the root layout). */
export function initCrashReporting(): void {
  if (!DSN || started) return;
  started = true;
  Sentry.init({
    dsn: DSN,
    environment: __DEV__ ? "development" : "production",
    release: `reweave@${Constants.expoConfig?.version ?? "unknown"}`,
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableAutoSessionTracking: false,
    tracesSampleRate: 0,
    // Breadcrumbs record taps, console output and screens, any of which can include text from a memory.
    beforeBreadcrumb: () => null,
    beforeSend(event) {
      if (!useCrashReports.getState().enabled) return null;
      delete event.user;
      delete event.request;
      delete event.extra;
      event.tags = { ...event.tags, platform: isDesktop() ? "desktop" : Platform.OS };
      return event;
    },
  });
  // The saved choice loads asynchronously; until then reports are allowed (the default).
  void SecureStore.getItemAsync(OFF_KEY)
    .then((value) => useCrashReports.setState({ enabled: value !== "1" }))
    .catch(() => undefined);
}

/** Turn crash reports on or off for this device. */
export async function setCrashReports(enabled: boolean): Promise<void> {
  useCrashReports.setState({ enabled });
  if (enabled) await SecureStore.deleteItemAsync(OFF_KEY);
  else await SecureStore.setItemAsync(OFF_KEY, "1");
}

/** Wraps the root component so render crashes are reported (a no-op without a DSN). */
export function withCrashReporting(Root: ComponentType): ComponentType {
  return DSN ? (Sentry.wrap(Root as ComponentType<Record<string, unknown>>) as ComponentType) : Root;
}
