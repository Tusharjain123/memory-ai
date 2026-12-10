import { Injectable } from "@nestjs/common";
import { supabaseConfig, supabaseHeaders } from "../supabase/supabase-rest.js";
import type { SubscriptionRow, SubscriptionStatus } from "./plan.js";

export abstract class SubscriptionStore {
  abstract get(userId: string): Promise<SubscriptionRow | null>;
  abstract upsert(row: SubscriptionRow): Promise<void>;
  abstract getCustomerId(userId: string): Promise<string | null>;
  abstract setCustomerId(userId: string, customerId: string): Promise<void>;
  abstract userForCustomer(customerId: string): Promise<string | null>;
  /** Records that the user took the trial; false when they already had one. */
  abstract claimTrial(userId: string, pricingItemId: string): Promise<boolean>;
  /** Undoes a claim whose trial could not be started, so the user can retry. */
  abstract releaseTrial(userId: string): Promise<void>;
  abstract hasClaimedTrial(userId: string): Promise<boolean>;
}

const TIMEOUT_MS = 15_000;
const enc = encodeURIComponent;

/** subscriptions + billing_customers in Supabase (secret key; see supabase/subscriptions.sql). */
@Injectable()
export class SupabaseSubscriptionStore extends SubscriptionStore {
  private async request(path: string, init: RequestInit & { prefer?: string } = {}): Promise<unknown> {
    const { url, secret } = supabaseConfig("read plans");
    const response = await fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: supabaseHeaders(secret, init.prefer ? { Prefer: init.prefer } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`${path.split("?")[0]} ${init.method ?? "GET"} failed (${response.status})`);
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  async get(userId: string): Promise<SubscriptionRow | null> {
    const rows = (await this.request(
      // select=* so this works before and after supabase/pricing.sql adds pricing_item_id.
      `subscriptions?user_id=eq.${enc(userId)}&select=*`,
    )) as Array<Record<string, unknown>> | null;
    const row = rows?.[0];
    if (!row) return null;
    return {
      userId: String(row.user_id),
      status: String(row.status) as SubscriptionStatus,
      provider: row.provider === "google_play" ? "google_play" : row.provider === "trial" ? "trial" : "dodo",
      providerSubscriptionId: String(row.provider_subscription_id),
      currentPeriodEnd: typeof row.current_period_end === "string" ? row.current_period_end : null,
      cancelAtPeriodEnd: row.cancel_at_period_end === true,
      eventAt: typeof row.event_at === "string" ? row.event_at : null,
      pricingItemId: typeof row.pricing_item_id === "string" ? row.pricing_item_id : null,
    };
  }

  async upsert(row: SubscriptionRow): Promise<void> {
    await this.request("subscriptions?on_conflict=user_id", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: JSON.stringify({
        user_id: row.userId,
        plan: "pro",
        status: row.status,
        provider: row.provider,
        provider_subscription_id: row.providerSubscriptionId,
        current_period_end: row.currentPeriodEnd,
        cancel_at_period_end: row.cancelAtPeriodEnd,
        event_at: row.eventAt,
        // Only once the column exists (pricing.sql); undefined leaves it out of the write.
        ...(row.pricingItemId !== undefined ? { pricing_item_id: row.pricingItemId } : {}),
        updated_at: new Date().toISOString(),
      }),
    });
  }

  async getCustomerId(userId: string): Promise<string | null> {
    const rows = (await this.request(`billing_customers?user_id=eq.${enc(userId)}&select=dodo_customer_id`)) as Array<{ dodo_customer_id?: string | null }> | null;
    return rows?.[0]?.dodo_customer_id ?? null;
  }

  async setCustomerId(userId: string, customerId: string): Promise<void> {
    await this.request("billing_customers?on_conflict=user_id", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: JSON.stringify({ user_id: userId, dodo_customer_id: customerId }),
    });
  }

  async userForCustomer(customerId: string): Promise<string | null> {
    const rows = (await this.request(`billing_customers?dodo_customer_id=eq.${enc(customerId)}&select=user_id`)) as Array<{ user_id?: string }> | null;
    return rows?.[0]?.user_id ?? null;
  }

  async claimTrial(userId: string, pricingItemId: string): Promise<boolean> {
    // ignore-duplicates + return=representation: an empty result means a claim already existed.
    const rows = (await this.request("trial_claims?on_conflict=user_id", {
      method: "POST",
      prefer: "resolution=ignore-duplicates,return=representation",
      body: JSON.stringify({ user_id: userId, pricing_item_id: pricingItemId }),
    })) as unknown[] | null;
    return Array.isArray(rows) && rows.length > 0;
  }

  async releaseTrial(userId: string): Promise<void> {
    await this.request(`trial_claims?user_id=eq.${enc(userId)}`, { method: "DELETE", prefer: "return=minimal" });
  }

  async hasClaimedTrial(userId: string): Promise<boolean> {
    const rows = (await this.request(`trial_claims?user_id=eq.${enc(userId)}&select=user_id`)) as unknown[] | null;
    return Array.isArray(rows) && rows.length > 0;
  }
}

/** For tests and local runs without Supabase. */
export class MemorySubscriptionStore extends SubscriptionStore {
  readonly rows = new Map<string, SubscriptionRow>();
  readonly customers = new Map<string, string>();
  async get(userId: string): Promise<SubscriptionRow | null> { return this.rows.get(userId) ?? null; }
  async upsert(row: SubscriptionRow): Promise<void> { this.rows.set(row.userId, row); }
  async getCustomerId(userId: string): Promise<string | null> { return this.customers.get(userId) ?? null; }
  async setCustomerId(userId: string, customerId: string): Promise<void> { this.customers.set(userId, customerId); }
  async userForCustomer(customerId: string): Promise<string | null> {
    for (const [userId, id] of this.customers) if (id === customerId) return userId;
    return null;
  }
  readonly trialClaims = new Map<string, string>();
  async claimTrial(userId: string, pricingItemId: string): Promise<boolean> {
    if (this.trialClaims.has(userId)) return false;
    this.trialClaims.set(userId, pricingItemId);
    return true;
  }
  async releaseTrial(userId: string): Promise<void> { this.trialClaims.delete(userId); }
  async hasClaimedTrial(userId: string): Promise<boolean> { return this.trialClaims.has(userId); }
}
