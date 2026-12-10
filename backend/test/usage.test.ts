import { describe, expect, it } from "vitest";
import { overLimit, usageWindow } from "../src/plan/usage.js";
import { MemoryUsageStore } from "../src/plan/usage.store.js";
import { parsePricingRows } from "../src/pricing/pricing.js";
import { MemoryPricingStore, PricingService } from "../src/pricing/pricing.service.js";
import { PlanService } from "../src/plan/plan.service.js";
import { MemorySubscriptionStore } from "../src/plan/subscription.store.js";

const NOW = new Date("2026-12-11T10:00:00.000Z");
const monthly = { id: "pro_monthly", kind: "subscription", name: "Pro", billing_interval: "month", price_minor: 79_900, currency: "INR", dodo_product_id: "pdt_month", active: true, usage_limits: { bot_meetings: 3 } };
const yearly = { ...monthly, id: "pro_yearly", billing_interval: "year", dodo_product_id: "pdt_year" };
const trial = { id: "trial_week", kind: "trial", name: "Trial", price_minor: 0, currency: "INR", duration_days: 7, active: true, usage_limits: { bot_meetings: 2 } };
const items = parsePricingRows([monthly, yearly, trial]).items;
const item = (id: string) => items.find((row) => row.id === id);

describe("usage limits in the pricing table", () => {
  it("reads usage_limits and drops unknown metrics", () => {
    const { items: parsed, problems } = parsePricingRows([{ ...monthly, usage_limits: { bot_meetings: 3, recording_sec: 100 } }]);
    expect(parsed[0]?.usageLimits).toEqual({ bot_meetings: 3 });
    expect(problems).toEqual(["pro_monthly: unknown usage limit recording_sec"]);
  });

  it("missing usage_limits is unlimited", () => {
    expect(parsePricingRows([{ ...monthly, usage_limits: undefined }]).items[0]?.usageLimits).toEqual({});
  });
});

describe("usageWindow", () => {
  it("trial window is the whole trial", () => {
    const end = "2026-12-15T10:00:00.000Z";
    expect(usageWindow({ tier: "pro", renewsAt: null, endsAt: end }, item("trial_week"), NOW)).toEqual({ start: new Date("2026-12-08T10:00:00.000Z"), end: new Date(end) });
  });

  it("paid window is the current billing period", () => {
    const end = "2026-12-31T00:00:00.000Z";
    expect(usageWindow({ tier: "pro", renewsAt: end, endsAt: null }, item("pro_monthly"), NOW).start).toEqual(new Date("2026-11-30T00:00:00.000Z"));
    expect(usageWindow({ tier: "pro", renewsAt: end, endsAt: null }, item("pro_yearly"), NOW).start).toEqual(new Date("2025-12-31T00:00:00.000Z"));
  });

  it("free window is the calendar month", () => {
    expect(usageWindow({ tier: "free", renewsAt: null, endsAt: null }, undefined, NOW)).toEqual({ start: new Date("2026-12-01T00:00:00.000Z"), end: new Date("2027-01-01T00:00:00.000Z") });
  });
});

describe("overLimit", () => {
  it("missing limit is unlimited", () => {
    expect(overLimit(1_000, 1, undefined)).toBe(false);
  });

  it("3 bot meetings: the 4th is refused", () => {
    expect(overLimit(2, 1, 3)).toBe(false);
    expect(overLimit(3, 1, 3)).toBe(true);
  });
});

describe("PlanService usage", () => {
  function onTrial() {
    const pricing = new MemoryPricingStore();
    pricing.items = [monthly, trial];
    const subscriptions = new MemorySubscriptionStore();
    subscriptions.rows.set("user-1", { userId: "user-1", status: "cancelled", provider: "trial", providerSubscriptionId: "trial_user-1", currentPeriodEnd: new Date(Date.now() + 3 * 86_400_000).toISOString(), cancelAtPeriodEnd: true, eventAt: null, pricingItemId: "trial_week" });
    const usage = new MemoryUsageStore();
    return { usage, plans: new PlanService(subscriptions, new PricingService(pricing), usage) };
  }

  it("counts each bot once and refuses past the plan's limit", async () => {
    const { plans } = onTrial();
    await plans.assertUsage("user-1", "bot_meetings", 1);
    await plans.recordUsage("user-1", "bot_meetings", 1, "bot:a");
    await plans.recordUsage("user-1", "bot_meetings", 1, "bot:a");
    await plans.recordUsage("user-1", "bot_meetings", 1, "bot:b");
    expect(await plans.usage("user-1")).toEqual({ bot_meetings: { used: 2, limit: 2 } });
    const error = await plans.assertUsage("user-1", "bot_meetings", 1).catch((caught: unknown) => caught);
    expect((error as { getResponse(): unknown }).getResponse()).toMatchObject({ code: "limit_reached", metric: "bot_meetings", used: 2, limit: 2 });
    expect((await plans.summary("user-1")).usage).toEqual({ bot_meetings: { used: 2, limit: 2 } });
    expect((await plans.summary("user-1")).trial).toMatchObject({ usageLimits: { bot_meetings: 2 } });
  });

  it("PRO_GATES=off skips usage limits", async () => {
    const { plans } = onTrial();
    process.env.PRO_GATES = "off";
    try {
      await plans.recordUsage("user-1", "bot_meetings", 2, "bot:a");
      await expect(plans.assertUsage("user-1", "bot_meetings", 1)).resolves.toBeUndefined();
    } finally {
      delete process.env.PRO_GATES;
    }
  });
});
