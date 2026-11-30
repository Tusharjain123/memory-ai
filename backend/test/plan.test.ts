import { HttpException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  decideSubscription,
  isStale,
  planFrom,
  type SubscriptionRow,
} from "../src/plan/plan.js";
import { PlanService } from "../src/plan/plan.service.js";
import { MemorySubscriptionStore } from "../src/plan/subscription.store.js";

const USER = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-11-29T10:00:00.000Z");

function row(patch: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return {
    userId: USER,
    status: "active",
    provider: "dodo",
    providerSubscriptionId: "sub_1",
    currentPeriodEnd: "2026-12-29T10:00:00.000Z",
    cancelAtPeriodEnd: false,
    eventAt: "2026-11-29T09:00:00.000Z",
    ...patch,
  };
}

describe("planFrom", () => {
  it("is Free without a subscription", () => {
    expect(planFrom(null, NOW)).toMatchObject({ tier: "free", status: null, renewsAt: null, endsAt: null });
  });

  it("is Pro and renewing while active", () => {
    expect(planFrom(row(), NOW)).toMatchObject({ tier: "pro", renewsAt: "2026-12-29T10:00:00.000Z", endsAt: null });
  });

  it("stays Pro until the paid period ends after cancelling", () => {
    const cancelled = row({ status: "cancelled", cancelAtPeriodEnd: true });
    expect(planFrom(cancelled, NOW)).toMatchObject({ tier: "pro", renewsAt: null, endsAt: "2026-12-29T10:00:00.000Z" });
    expect(planFrom(cancelled, new Date("2026-12-30T00:00:00.000Z")).tier).toBe("free");
  });

  it("gives a failed renewal 3 days of grace", () => {
    const held = row({ status: "on_hold", currentPeriodEnd: "2026-11-28T10:00:00.000Z" });
    expect(planFrom(held, NOW).tier).toBe("pro");
    expect(planFrom(held, new Date("2026-12-01T10:00:01.000Z")).tier).toBe("free");
  });

  it("is Free once expired, even inside the period", () => {
    expect(planFrom(row({ status: "expired" }), NOW).tier).toBe("free");
  });
});

/** Pricing rows: pdt_pro is the monthly plan, pdt_old a retired one. */
const PLANS: Record<string, { id: string }> = { pdt_pro: { id: "pro_monthly" }, pdt_old: { id: "pro_old" } };
const planFor = (productId: string) => PLANS[productId];

describe("decideSubscription", () => {
  const base = {
    type: "subscription.active",
    timestamp: "2026-11-29T09:30:00.000Z",
    data: {
      subscription_id: "sub_1",
      status: "active",
      product_id: "pdt_pro",
      next_billing_date: "2026-12-29T10:00:00.000Z",
      metadata: { user_id: USER },
      customer: { customer_id: "cus_1" },
    },
  };

  it("turns an active subscription into Pro for the paying user", () => {
    expect(decideSubscription(base, planFor)).toEqual({
      action: "upsert",
      userId: USER,
      customerId: "cus_1",
      row: {
        status: "active",
        provider: "dodo",
        providerSubscriptionId: "sub_1",
        currentPeriodEnd: "2026-12-29T10:00:00.000Z",
        cancelAtPeriodEnd: false,
        eventAt: "2026-11-29T09:30:00.000Z",
        pricingItemId: "pro_monthly",
      },
    });
  });

  it("keeps renewing a retired plan and accepts any product when no plans are configured", () => {
    const retired = decideSubscription({ ...base, data: { ...base.data, product_id: "pdt_old" } }, planFor);
    expect(retired).toMatchObject({ action: "upsert", row: { pricingItemId: "pro_old" } });
    expect(decideSubscription(base, undefined)).toMatchObject({ action: "upsert", row: { pricingItemId: null } });
  });

  it("maps each lifecycle event", () => {
    const status = (type: string, raw?: string) => {
      const decision = decideSubscription({ ...base, type, data: { ...base.data, status: raw } }, planFor);
      return decision.action === "upsert" ? decision.row.status : decision.action;
    };
    expect(status("subscription.renewed")).toBe("active");
    expect(status("subscription.on_hold")).toBe("on_hold");
    expect(status("subscription.past_due", "past_due")).toBe("on_hold");
    expect(status("subscription.cancelled")).toBe("cancelled");
    expect(status("subscription.failed")).toBe("expired");
    expect(status("subscription.expired")).toBe("expired");
  });

  it("marks a cancellation as ending at the period end", () => {
    const decision = decideSubscription({ ...base, type: "subscription.cancelled", data: { ...base.data, status: "cancelled" } }, planFor);
    expect(decision.action === "upsert" && decision.row.cancelAtPeriodEnd).toBe(true);
  });

  it("falls back to the customer when metadata isn't passed through", () => {
    const decision = decideSubscription({ ...base, data: { ...base.data, metadata: {} } }, planFor);
    expect(decision).toMatchObject({ action: "upsert", userId: null, customerId: "cus_1" });
  });

  it("ignores other products, missing ids and non-subscription events", () => {
    expect(decideSubscription({ ...base, data: { ...base.data, product_id: "pdt_other" } }, planFor).action).toBe("ignore");
    expect(decideSubscription({ ...base, data: { ...base.data, subscription_id: undefined } }, planFor).action).toBe("ignore");
    expect(decideSubscription({ ...base, type: "payment.succeeded" }, planFor).action).toBe("ignore");
    expect(decideSubscription({ ...base, data: { ...base.data, metadata: {}, customer: null } }, planFor).action).toBe("ignore");
  });
});
