/**
 * Free vs Pro. Pure rules shared by the API (gates, the app's plan view) and
 * mirrored in SQL (public.is_pro in supabase/subscriptions.sql, which gates
 * cloud sync). Keep the two in step.
 */

export type SubscriptionStatus = "active" | "on_hold" | "cancelled" | "expired";

export type SubscriptionRow = {
  userId: string;
  status: SubscriptionStatus;
  provider: "dodo" | "google_play" | "trial";
  providerSubscriptionId: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  eventAt: string | null;
  /** pricing_items.id of the plan (e.g. pro_monthly); null when unknown (older rows). */
  pricingItemId?: string | null;
};

export type PlanView = {
  tier: "free" | "pro";
  /** Raw subscription status, or null when the user never subscribed. */
  status: SubscriptionStatus | null;
  /** Next charge, while Pro renews. */
  renewsAt: string | null;
  /** When Pro stops (cancelled or lapsed), or null while it renews. */
  endsAt: string | null;
  cancelAtPeriodEnd: boolean;
  /** pricing_items.id the user subscribed to, when known. */
  planId: string | null;
};

/** A failed renewal keeps Pro this long past the period end while the provider retries. */
export const ON_HOLD_GRACE_MS = 3 * 24 * 60 * 60_000;

export function planFrom(row: SubscriptionRow | null, now: Date = new Date()): PlanView {
  if (!row) return { tier: "free", status: null, renewsAt: null, endsAt: null, cancelAtPeriodEnd: false, planId: null };
  const end = row.currentPeriodEnd ? Date.parse(row.currentPeriodEnd) : NaN;
  const t = now.getTime();
  const inPeriod = Number.isFinite(end) && end > t;
  const pro =
    (row.status === "active" || row.status === "cancelled") ? inPeriod
    : row.status === "on_hold" ? Number.isFinite(end) && end + ON_HOLD_GRACE_MS > t
    : false;
  const ending = row.status !== "active" || row.cancelAtPeriodEnd;
  return {
    tier: pro ? "pro" : "free",
    status: row.status,
    renewsAt: pro && !ending ? row.currentPeriodEnd : null,
    endsAt: ending ? row.currentPeriodEnd : null,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    planId: row.pricingItemId ?? null,
  };
}

/** Fields we read from a Dodo subscription payload (anything may be missing). */
export type DodoSubscriptionData = {
  subscription_id?: string | undefined;
  status?: string | undefined;
  product_id?: string | undefined;
  next_billing_date?: string | null | undefined;
  expires_at?: string | null | undefined;
  cancel_at_next_billing_date?: boolean | undefined;
  metadata?: Record<string, unknown> | undefined;
  customer?: { customer_id?: string | undefined } | null | undefined;
  customer_id?: string | undefined;
};

export type SubscriptionDecision =
  | {
      action: "upsert";
      /** From checkout metadata when Dodo passes it through; otherwise resolve via the customer. */
      userId: string | null;
      customerId: string | null;
      row: Omit<SubscriptionRow, "userId">;
    }
  | { action: "ignore"; reason: string };

/** Provider status (or event type) → our status. */
function statusFor(type: string, raw: string | undefined): SubscriptionStatus | null {
  const value = (raw ?? "").toLowerCase();
  if (value === "active") return "active";
  if (value === "on_hold" || value === "past_due" || value === "paused") return "on_hold";
  if (value === "cancelled") return "cancelled";
  if (value === "expired" || value === "failed") return "expired";
  // No status on the payload: fall back to the event name.
  if (type === "subscription.active" || type === "subscription.renewed") return "active";
  if (type === "subscription.on_hold" || type === "subscription.past_due" || type === "subscription.paused") return "on_hold";
  if (type === "subscription.cancelled") return "cancelled";
  if (type === "subscription.expired" || type === "subscription.failed") return "expired";
  return null;
}

/**
 * Pure checks on a verified Dodo subscription.* webhook. `planFor` finds the
 * pricing row (active or retired) for a Dodo product; with no subscription
 * plans configured at all, any product is accepted.
 */
export function decideSubscription(
  event: { type?: string; timestamp?: string; data?: DodoSubscriptionData },
  planFor: ((productId: string) => { id: string } | undefined) | undefined,
): SubscriptionDecision {
  const type = event.type ?? "";
  if (!type.startsWith("subscription.")) return { action: "ignore", reason: "not a subscription event" };
  const data = event.data ?? {};
  const subscriptionId = data.subscription_id;
  if (!subscriptionId) return { action: "ignore", reason: "no subscription_id" };
  const plan = planFor && data.product_id ? planFor(data.product_id) : undefined;
  if (planFor && data.product_id && !plan) {
    return { action: "ignore", reason: `product ${data.product_id} is not a Pro plan` };
  }
  const status = statusFor(type, data.status);
  if (!status) return { action: "ignore", reason: `no status change in ${type}` };
  const userId = typeof data.metadata?.user_id === "string" && data.metadata.user_id ? data.metadata.user_id : null;
  const customerId = data.customer?.customer_id ?? data.customer_id ?? null;
  if (!userId && !customerId) return { action: "ignore", reason: "no user_id metadata or customer" };
  return {
    action: "upsert",
    userId,
    customerId,
    row: {
      status,
      provider: "dodo",
      providerSubscriptionId: subscriptionId,
      currentPeriodEnd: data.next_billing_date ?? data.expires_at ?? null,
      cancelAtPeriodEnd: status === "cancelled" || data.cancel_at_next_billing_date === true,
      eventAt: event.timestamp ?? null,
      pricingItemId: plan?.id ?? null,
    },
  };
}

/** True when an incoming change is older than what we already applied (webhooks can arrive out of order). */
export function isStale(existing: SubscriptionRow | null, eventAt: string | null): boolean {
  if (!existing?.eventAt || !eventAt) return false;
  return Date.parse(eventAt) < Date.parse(existing.eventAt);
}
