import type { PricingItem } from "../pricing/pricing.js";
import type { PlanView } from "./plan.js";

/** What a plan can count. Recording and transcription are never counted (tokens pay for those). */
export const USAGE_METRICS = ["bot_meetings"] as const;
export type UsageMetric = (typeof USAGE_METRICS)[number];
/** metric → most allowed per window; a missing metric is unlimited. */
export type UsageLimits = Partial<Record<UsageMetric, number>>;
export type UsageReport = Partial<Record<UsageMetric, { used: number; limit: number }>>;

export function isUsageMetric(value: unknown): value is UsageMetric {
  return typeof value === "string" && (USAGE_METRICS as readonly string[]).includes(value);
}

const DAY_MS = 24 * 60 * 60_000;

/** Same day-of-month `months` earlier, clamped to the month's last day (Dec 31 → Nov 30). */
function monthsBefore(date: Date, months: number): Date {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/**
 * The period usage counts over: a trial's whole length, a paid plan's current
 * billing period, or (Free, or Pro with no known period) the calendar month in UTC.
 */
export function usageWindow(
  plan: Pick<PlanView, "tier" | "renewsAt" | "endsAt">,
  item: Pick<PricingItem, "kind" | "interval" | "durationDays"> | undefined,
  now: Date,
): { start: Date; end: Date } {
  const endIso = plan.tier === "pro" ? plan.renewsAt ?? plan.endsAt : null;
  if (endIso && item) {
    const end = new Date(endIso);
    if (item.kind === "trial" && item.durationDays) return { start: new Date(end.getTime() - item.durationDays * DAY_MS), end };
    if (item.interval === "month") return { start: monthsBefore(end, 1), end };
    if (item.interval === "year") return { start: monthsBefore(end, 12), end };
  }
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return { start, end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)) };
}

/** True when adding this much would go past the limit. */
export function overLimit(used: number, adding: number, limit: number | undefined): boolean {
  return limit !== undefined && used + adding > limit;
}
