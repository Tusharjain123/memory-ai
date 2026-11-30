import { describe, expect, it, vi } from "vitest";
import {
  catalogFromEnv,
  findTokenPack,
  parseLimitRows,
  parsePricingRows,
  priceLabel,
  productMismatch,
  subscriptionForProduct,
  subscriptionPlans,
  tokenPacks,
} from "../src/pricing/pricing.js";
import { MemoryPricingStore, PRICING_CACHE_MS, PricingService } from "../src/pricing/pricing.service.js";
import { PlanService } from "../src/plan/plan.service.js";
import { MemorySubscriptionStore } from "../src/plan/subscription.store.js";

const monthly = { id: "pro_monthly", kind: "subscription", name: "Reweave Pro", billing_interval: "month", price_minor: 59_900, currency: "INR", dodo_product_id: "pdt_month", active: true, sort_order: 0 };
const yearly = { id: "pro_yearly", kind: "subscription", name: "Reweave Pro", billing_interval: "year", price_minor: 599_900, currency: "INR", dodo_product_id: "pdt_year", active: true, sort_order: 1, badge: "Save 17%" };
const starter = { id: "tokens_starter", kind: "token_pack", name: "Starter", billing_interval: null, price_minor: 600, currency: "USD", dodo_product_id: "pdt_starter", active: true, sort_order: 10 };

describe("pricing rows", () => {
  it("reads plans and packs in display order", () => {
    const { items, problems } = parsePricingRows([starter, yearly, monthly]);
    expect(problems).toEqual([]);
    expect(items.map((item) => item.id)).toEqual(["pro_monthly", "pro_yearly", "tokens_starter"]);
    expect(items[1]).toMatchObject({ interval: "year", priceMinor: 599_900, currency: "INR", badge: "Save 17%" });
  });

  it("skips rows that can't be sold safely, and says why", () => {
    const { items, problems } = parsePricingRows([
      monthly,
      { ...monthly, id: "no_interval", billing_interval: null, dodo_product_id: "pdt_a" },
      { ...starter, id: "inr_pack", currency: "INR", dodo_product_id: "pdt_b" },
      { ...starter, id: "free_pack", price_minor: 0, dodo_product_id: "pdt_c" },
      { ...starter, id: "no_product", dodo_product_id: "" },
      { ...starter, id: "same_product", dodo_product_id: "pdt_month" },
      { ...monthly },
    ]);
    expect(items.map((item) => item.id)).toEqual(["pro_monthly"]);
    expect(problems).toHaveLength(6);
    expect(problems.join("\n")).toMatch(/no_interval: a subscription needs billing_interval/);
    expect(problems.join("\n")).toMatch(/inr_pack: token packs must be priced in USD/);
    expect(problems.join("\n")).toMatch(/duplicate id/);
  });

  it("reads limits, with unlimited as null and defaults for missing tiers", () => {
    expect(parseLimitRows([{ tier: "free", folder_limit: 5 }])).toEqual({ free: { folders: 5 }, pro: { folders: null } });
    expect(parseLimitRows([{ tier: "pro", folder_limit: 50 }, { tier: "free", folder_limit: -1 }])).toEqual({ free: { folders: 3 }, pro: { folders: 50 } });
    expect(parseLimitRows(null)).toEqual({ free: { folders: 3 }, pro: { folders: null } });
  });
});

describe("pricing catalog helpers", () => {
  const catalog = { items: parsePricingRows([monthly, { ...yearly, active: false }, starter]).items, limits: parseLimitRows([]), source: "table" as const };

  it("sells only active plans, but still recognises retired ones", () => {
    expect(subscriptionPlans(catalog).map((plan) => plan.id)).toEqual(["pro_monthly"]);
    expect(subscriptionForProduct(catalog, "pdt_year")?.id).toBe("pro_yearly");
    expect(subscriptionForProduct(catalog, "pdt_starter")).toBeUndefined();
  });

  it("derives pack credit from the price and accepts old pack ids", () => {
    expect(tokenPacks(catalog)).toEqual([{ id: "tokens_starter", productId: "pdt_starter", priceCents: 600, creditMicros: 6_000_000 * (2 / 3) }]);
    expect(findTokenPack(catalog, "starter")?.id).toBe("tokens_starter");
    expect(findTokenPack(catalog, "missing")).toBeUndefined();
  });

  it("labels prices", () => {
    expect(priceLabel({ priceMinor: 59_900, currency: "INR", interval: "month" })).toBe("₹599/month");
    expect(priceLabel({ priceMinor: 599_900, currency: "INR", interval: "year" })).toBe("₹5,999/year");
    expect(priceLabel({ priceMinor: 600, currency: "USD", interval: null })).toBe("$6");
    expect(priceLabel({ priceMinor: 1_050, currency: "USD", interval: null })).toBe("$10.50");
  });

  it("checks the Dodo product against the row", () => {
    const plan = { kind: "subscription" as const, priceMinor: 59_900, currency: "INR" };
    expect(productMismatch(plan, { amountCents: 59_900, currency: "INR", type: "recurring_price" })).toBeNull();
    expect(productMismatch(plan, { amountCents: 59_900, currency: "INR", type: "one_time_price" })).toMatch(/recurring_price/);
    expect(productMismatch(plan, { amountCents: 59_900, currency: "USD", type: "recurring_price" })).toMatch(/INR/);
    expect(productMismatch(plan, { amountCents: 49_900, currency: "INR", type: "recurring_price" })).toMatch(/49900/);
  });

  it("builds the same catalog from the old settings before the table exists", () => {
    const fallback = catalogFromEnv({
      DODO_PRO_PRODUCT_ID: "pdt_pro",
      PRO_PRICE_MINOR: "59900",
      WALLET_PACKS: '[{"id":"starter","productId":"pdt_s","priceCents":600}]',
    });
    expect(fallback.source).toBe("env");
    expect(subscriptionPlans(fallback)).toMatchObject([{ id: "pro_monthly", priceMinor: 59_900, currency: "INR", dodoProductId: "pdt_pro" }]);
    expect(tokenPacks(fallback)).toMatchObject([{ id: "starter", productId: "pdt_s", priceCents: 600 }]);
  });
});

describe("PricingService", () => {
  function setup() {
    const store = new MemoryPricingStore();
    const service = new PricingService(store);
    let now = 1_000_000;
    service.now = () => now;
    return { store, service, advance: (ms: number) => { now += ms; } };
  }

  it("serves the table, and picks up edits after the cache expires", async () => {
    const { store, service, advance } = setup();
    store.items = [monthly];
    expect(subscriptionPlans(await service.catalog())[0]?.priceMinor).toBe(59_900);
    store.items = [{ ...monthly, price_minor: 69_900 }];
    expect(subscriptionPlans(await service.catalog())[0]?.priceMinor).toBe(59_900);
    advance(PRICING_CACHE_MS + 1);
    expect(subscriptionPlans(await service.catalog())[0]?.priceMinor).toBe(69_900);
  });

  it("keeps the last good catalog through an outage, and uses the old settings before the first load", async () => {
    vi.stubEnv("DODO_PRO_PRODUCT_ID", "pdt_env");
    vi.stubEnv("WALLET_PACKS", "");
    const { store, service, advance } = setup();
    store.fail = new Error("relation does not exist");
    expect((await service.catalog()).source).toBe("env");
    store.fail = null;
    store.items = [monthly];
    advance(PRICING_CACHE_MS + 1);
    expect((await service.catalog()).source).toBe("table");
    store.fail = new Error("timeout");
    advance(PRICING_CACHE_MS + 1);
    const during = await service.catalog();
    expect(during.source).toBe("table");
    expect(subscriptionPlans(during)[0]?.dodoProductId).toBe("pdt_month");
    vi.unstubAllEnvs();
  });
});

describe("PlanService with the catalog", () => {
  it("lists plans, limits and the default price for the apps", async () => {
    const store = new MemoryPricingStore();
    store.items = [monthly, yearly];
    store.limits = [{ tier: "free", folder_limit: 5 }];
    const plans = new PlanService(new MemorySubscriptionStore(), new PricingService(store));
    const summary = await plans.summary("user-1");
    expect(summary.plans.map((plan) => [plan.id, plan.priceLabel, plan.badge])).toEqual([
      ["pro_monthly", "₹599/month", null],
      ["pro_yearly", "₹5,999/year", "Save 17%"],
    ]);
    expect(summary.priceLabel).toBe("₹599/month");
    expect(summary.limits.free.folders).toBe(5);
  });

  it("records which plan a webhook was for, once the table exists", async () => {
    const pricingStore = new MemoryPricingStore();
    pricingStore.items = [monthly, { ...yearly, active: false }];
    const subscriptions = new MemorySubscriptionStore();
    const plans = new PlanService(subscriptions, new PricingService(pricingStore));
    await plans.handleSubscriptionEvent({
      type: "subscription.active",
      timestamp: "2026-11-29T09:30:00.000Z",
      data: { subscription_id: "sub_1", status: "active", product_id: "pdt_year", next_billing_date: "2027-11-29T09:30:00.000Z", metadata: { user_id: "user-1" } },
    });
    expect(subscriptions.rows.get("user-1")).toMatchObject({ status: "active", pricingItemId: "pro_yearly" });
    await expect(plans.handleSubscriptionEvent({
      type: "subscription.active",
      data: { subscription_id: "sub_2", status: "active", product_id: "pdt_unknown", metadata: { user_id: "user-2" } },
    })).resolves.toBeUndefined();
    expect(subscriptions.rows.has("user-2")).toBe(false);
  });
});
