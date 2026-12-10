import { Injectable } from "@nestjs/common";
import { supabaseConfig, supabaseHeaders } from "../supabase/supabase-rest.js";
import type { UsageMetric } from "./usage.js";

/** Counted plan usage (supabase/usage.sql). Each event has a key so retries never count twice. */
export abstract class UsageStore {
  abstract record(event: { key: string; userId: string; metric: UsageMetric; amount: number }): Promise<void>;
  abstract sum(userId: string, metric: UsageMetric, start: Date, end: Date): Promise<number>;
}

const TIMEOUT_MS = 15_000;
const enc = encodeURIComponent;

@Injectable()
export class SupabaseUsageStore extends UsageStore {
  async record(event: { key: string; userId: string; metric: UsageMetric; amount: number }): Promise<void> {
    const { url, secret } = supabaseConfig("count plan usage");
    const response = await fetch(`${url}/rest/v1/usage_events?on_conflict=idempotency_key`, {
      method: "POST",
      headers: supabaseHeaders(secret, { Prefer: "resolution=ignore-duplicates,return=minimal" }),
      body: JSON.stringify({ idempotency_key: event.key, user_id: event.userId, metric: event.metric, amount: event.amount }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`usage_events insert failed (${response.status})`);
  }

  async sum(userId: string, metric: UsageMetric, start: Date, end: Date): Promise<number> {
    const { url, secret } = supabaseConfig("count plan usage");
    const query = `user_id=eq.${enc(userId)}&metric=eq.${enc(metric)}&created_at=gte.${enc(start.toISOString())}&created_at=lt.${enc(end.toISOString())}&select=amount`;
    const response = await fetch(`${url}/rest/v1/usage_events?${query}`, {
      headers: supabaseHeaders(secret),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`usage_events read failed (${response.status})`);
    // Counts are small (bots per period), so summing here is fine.
    const rows = (await response.json()) as Array<{ amount?: number }>;
    return rows.reduce((total, row) => total + (Number(row.amount) || 0), 0);
  }
}

/** For tests and local runs without Supabase. */
export class MemoryUsageStore extends UsageStore {
  readonly events = new Map<string, { userId: string; metric: UsageMetric; amount: number; at: Date }>();
  now: () => Date = () => new Date();
  async record(event: { key: string; userId: string; metric: UsageMetric; amount: number }): Promise<void> {
    if (!this.events.has(event.key)) this.events.set(event.key, { ...event, at: this.now() });
  }
  async sum(userId: string, metric: UsageMetric, start: Date, end: Date): Promise<number> {
    let total = 0;
    for (const event of this.events.values()) {
      if (event.userId === userId && event.metric === metric && event.at >= start && event.at < end) total += event.amount;
    }
    return total;
  }
}
