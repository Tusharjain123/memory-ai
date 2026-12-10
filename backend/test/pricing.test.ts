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
  trialPlan,
} from "../src/pricing/pricing.js";
import { MemoryPricingStore, PRICING_CACHE_MS, PricingService } from "../src/pricing/pricing.service.js";
import { entitlementsFor } from "../src/plan/entitlements.js";
import { LimitReachedException, PlanService, ProRequiredException } from "../src/plan/plan.service.js";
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

  it("reads each plan's features and folder limit, dropping unknown keys", () => {
    const { items, problems } = parsePricingRows([{ ...monthly, features: ["sync", "boot"], folder_limit: 10, mcp_connection_limit: 2 }]);
    expect(items[0]).toMatchObject({ features: ["sync"], folderLimit: 10, mcpConnectionLimit: 2 });
    expect(problems).toContain("pro_monthly: unknown feature boot");
  });

  it("defaults missing features to every feature and both caps to unlimited", () => {
    const { items } = parsePricingRows([monthly, starter]);
    expect(items[0]).toMatchObject({ features: ["sync", "bot", "agents"], folderLimit: null, mcpConnectionLimit: null });
    expect(items[1]).toMatchObject({ features: [], folderLimit: null, mcpConnectionLimit: null });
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

  function onPlan(planRow: Record<string, unknown>) {
    const store = new MemoryPricingStore();
    store.items = [monthly, planRow];
    const subscriptions = new MemorySubscriptionStore();
    subscriptions.rows.set("user-1", {
      userId: "user-1",
      status: "active",
      provider: "dodo",
      providerSubscriptionId: "sub_1",
      currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString(),
      cancelAtPeriodEnd: false,
      eventAt: null,
      pricingItemId: String(planRow.id),
    });
    return new PlanService(subscriptions, new PricingService(store));
  }
  const lite = { ...monthly, id: "lite_monthly", name: "Lite", dodo_product_id: "pdt_lite", price_minor: 49_900, features: ["bot"], folder_limit: 5, mcp_connection_limit: 0 };

  it("grants only the subscribed plan's features", async () => {
    const plans = onPlan(lite);
    expect(await plans.can("user-1", "bot")).toBe(true);
    expect(await plans.can("user-1", "agents")).toBe(false);
    const error = await plans.requirePro("user-1", "agents").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProRequiredException);
    expect((error as ProRequiredException).getResponse()).toMatchObject({ code: "pro_required", feature: "agents" });
    expect(await plans.can("user-2", "bot")).toBe(false);
  });

  it("summary keeps tier and limits and adds entitlements", async () => {
    const summary = await onPlan(lite).summary("user-1");
    expect(summary.tier).toBe("pro");
    expect(summary.entitlements).toEqual({ features: ["bot"], folderLimit: 5, mcpConnectionLimit: 0, usageLimits: {} });
    // Older apps read limits.pro for their own folder check, so it carries this user's cap.
    expect(summary.limits).toEqual({ free: { folders: 3 }, pro: { folders: 5 } });
    expect(summary.planOptions.find((plan) => plan.id === "lite_monthly")).toMatchObject({ features: ["bot"], folderLimit: 5, mcpConnectionLimit: 0 });
    expect(summary.planOptions.find((plan) => plan.id === "pro_monthly")).toMatchObject({ features: ["sync", "bot", "agents"], folderLimit: null });
  });

  it("PRO_GATES=off grants everything", async () => {
    vi.stubEnv("PRO_GATES", "off");
    const plans = onPlan(lite);
    expect(await plans.can("user-2", "agents")).toBe(true);
    expect((await plans.entitlements("user-1")).features).toEqual(["sync", "bot", "agents"]);
    vi.unstubAllEnvs();
  });

  it("reports a reached cap with the metric and numbers", () => {
    expect(new LimitReachedException("mcp_connections", 2, 2).getResponse()).toMatchObject({ code: "limit_reached", metric: "mcp_connections", used: 2, limit: 2 });
  });

  describe("switching plans", () => {
    function dodo() {
      vi.stubEnv("DODO_API_KEY", "key");
      vi.stubEnv("DODO_WEBHOOK_SECRET", "secret");
      const calls: Array<{ url: string; method: string; body: unknown }> = [];
      vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null });
        if (url.includes("/products/")) {
          const price = url.endsWith("pdt_lite") ? 49_900 : 59_900;
          return new Response(JSON.stringify({ price: { price, currency: "INR", type: "recurring_price" } }));
        }
        return new Response(JSON.stringify({ payment_id: null }));
      }));
      return calls;
    }
    const user = { id: "user-1", email: "a@example.com" } as never;

    it("switches an active subscriber to another plan instead of refusing", async () => {
      const calls = dodo();
      const plans = onPlan(lite);
      const result = await plans.startCheckout(user, "reweave://plan", "pro_monthly");
      expect(result).toEqual({ checkoutUrl: null, sessionId: null, switched: true });
      const change = calls.find((call) => call.url.endsWith("/subscriptions/sub_1/change-plan"));
      expect(change).toMatchObject({ method: "POST", body: { product_id: "pdt_month", quantity: 1, proration_billing_mode: "prorated_immediately", on_payment_failure: "prevent_change" } });
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    });

    it("refuses a switch while a cancelled plan is still running", async () => {
      dodo();
      const plans = onPlan(lite);
      const subscriptions = (plans as unknown as { store: MemorySubscriptionStore }).store;
      subscriptions.rows.set("user-1", { ...subscriptions.rows.get("user-1")!, status: "cancelled", cancelAtPeriodEnd: true });
      const error = await plans.startCheckout(user, "reweave://plan", "pro_monthly").catch((caught: unknown) => caught);
      expect((error as { getStatus(): number }).getStatus()).toBe(409);
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    });

    it("refuses checkout for the plan you're already on", async () => {
      dodo();
      const error = await onPlan(lite).startCheckout(user, "reweave://plan", "lite_monthly").catch((caught: unknown) => caught);
      expect((error as { getStatus(): number }).getStatus()).toBe(409);
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    });
  });
});

describe("no-card trial", () => {
  const trial = { id: "trial_week", kind: "trial", name: "Pro trial", billing_interval: null, price_minor: 0, currency: "INR", dodo_product_id: null, duration_days: 7, active: true, features: ["sync", "bot"], folder_limit: 5, mcp_connection_limit: 0 };
  const user = { id: "user-1", email: "a@example.com" } as never;

  function setup(items: Record<string, unknown>[] = [monthly, trial]) {
    const pricing = new MemoryPricingStore();
    pricing.items = items;
    const subscriptions = new MemorySubscriptionStore();
    return { subscriptions, plans: new PlanService(subscriptions, new PricingService(pricing)) };
  }

  it("reads a trial row without a Dodo product or price", () => {
    const { items, problems } = parsePricingRows([monthly, trial, { ...trial, id: "bad_trial", duration_days: 0 }]);
    expect(problems).toEqual(["bad_trial: a trial needs duration_days of 1 or more"]);
    const catalog = { items, limits: parseLimitRows([]), source: "table" as const };
    expect(trialPlan(catalog)).toMatchObject({ id: "trial_week", kind: "trial", durationDays: 7, priceMinor: 0, features: ["sync", "bot"], folderLimit: 5 });
    expect(subscriptionPlans(catalog).map((item) => item.id)).toEqual(["pro_monthly"]);
  });

  it("starts a 7-day trial once", async () => {
    const { plans, subscriptions } = setup();
    expect((await plans.summary("user-1")).trial).toMatchObject({ id: "trial_week", available: true, days: 7, features: ["sync", "bot"], folderLimit: 5, mcpConnectionLimit: 0 });
    const before = Date.now();
    const view = await plans.startTrial(user);
    expect(view.tier).toBe("pro");
    const stored = subscriptions.rows.get("user-1")!;
    expect(stored).toMatchObject({ provider: "trial", status: "cancelled", pricingItemId: "trial_week", providerSubscriptionId: "trial_user-1" });
    const days = (Date.parse(stored.currentPeriodEnd!) - before) / 86_400_000;
    expect(days).toBeGreaterThanOrEqual(7);
    expect(days).toBeLessThan(7.01);
    const summary = await plans.summary("user-1");
    expect(summary.onTrial).toBe(true);
    expect(summary.trial?.available).toBe(false);
    expect(summary.entitlements.features).toEqual(["sync", "bot"]);
    // After it ends: Free, and no second trial.
    subscriptions.rows.set("user-1", { ...stored, currentPeriodEnd: new Date(Date.now() - 1).toISOString() });
    const fresh = setupFrom(subscriptions);
    expect((await fresh.summary("user-1")).tier).toBe("free");
    const error = await fresh.startTrial(user).catch((caught: unknown) => caught);
    expect((error as { getStatus(): number; getResponse(): unknown }).getStatus()).toBe(409);
    expect((error as { getResponse(): unknown }).getResponse()).toMatchObject({ code: "trial_used" });
  });

  function setupFrom(subscriptions: MemorySubscriptionStore) {
    const pricing = new MemoryPricingStore();
    pricing.items = [monthly, trial];
    return new PlanService(subscriptions, new PricingService(pricing));
  }

  it("refuses a trial while Pro", async () => {
    const { plans, subscriptions } = setup();
    subscriptions.rows.set("user-1", { userId: "user-1", status: "active", provider: "dodo", providerSubscriptionId: "sub_1", currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString(), cancelAtPeriodEnd: false, eventAt: null, pricingItemId: "pro_monthly" });
    const error = await plans.startTrial(user).catch((caught: unknown) => caught);
    expect((error as { getResponse(): unknown }).getResponse()).toMatchObject({ code: "already_pro" });
    expect((await plans.summary("user-1")).trial?.available).toBe(false);
  });

  it("is unavailable when no trial is on offer", async () => {
    const { plans } = setup([monthly]);
    expect((await plans.summary("user-1")).trial).toBeNull();
    const error = await plans.startTrial(user).catch((caught: unknown) => caught);
    expect((error as { getStatus(): number }).getStatus()).toBe(503);
  });

  it("a paid subscription replaces the trial, and late events for old subscriptions don't undo it", async () => {
    const { plans, subscriptions } = setup();
    await plans.startTrial(user);
    await plans.handleSubscriptionEvent({
      type: "subscription.active",
      timestamp: new Date().toISOString(),
      data: { subscription_id: "sub_9", status: "active", product_id: "pdt_month", next_billing_date: new Date(Date.now() + 30 * 86_400_000).toISOString(), metadata: { user_id: "user-1" } },
    });
    expect(subscriptions.rows.get("user-1")).toMatchObject({ provider: "dodo", pricingItemId: "pro_monthly", status: "active" });
  });

  it("ignores an old subscription's late event that would end a running trial", async () => {
    const { plans, subscriptions } = setup();
    await plans.startTrial(user);
    await plans.handleSubscriptionEvent({
      type: "subscription.expired",
      timestamp: new Date(Date.now() - 60_000).toISOString(),
      data: { subscription_id: "sub_old", status: "expired", product_id: "pdt_month", metadata: { user_id: "user-1" } },
    });
    expect(subscriptions.rows.get("user-1")).toMatchObject({ provider: "trial" });
  });

  it("lets someone on a trial check out any plan", async () => {
    vi.stubEnv("DODO_API_KEY", "key");
    vi.stubEnv("DODO_WEBHOOK_SECRET", "secret");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/products/")) return new Response(JSON.stringify({ price: { price: 59_900, currency: "INR", type: "recurring_price" } }));
      if (url.endsWith("/customers")) return new Response(JSON.stringify({ customer_id: "cus_1" }));
      return new Response(JSON.stringify({ session_id: "cks_1", checkout_url: "https://pay.example/cks_1" }));
    }));
    const { plans } = setup();
    await plans.startTrial(user);
    expect(await plans.startCheckout(user, "reweave://plan")).toEqual({ sessionId: "cks_1", checkoutUrl: "https://pay.example/cks_1" });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});

describe("final review fixes", () => {
  const trial = { id: "trial_week", kind: "trial", name: "Pro trial", billing_interval: null, price_minor: 0, currency: "INR", dodo_product_id: null, duration_days: 7, active: true, features: ["sync", "bot"] };
  const lite = { ...monthly, id: "lite_monthly", name: "Lite", dodo_product_id: "pdt_lite", price_minor: 49_900, features: ["sync"], folder_limit: 5 };
  const user = { id: "user-1", email: "a@example.com" } as never;
  const later = (ms: number) => new Date(Date.now() + ms).toISOString();

  function setup(items: Record<string, unknown>[] = [monthly, lite, trial]) {
    const pricing = new MemoryPricingStore();
    pricing.items = items;
    const subscriptions = new MemorySubscriptionStore();
    return { subscriptions, plans: new PlanService(subscriptions, new PricingService(pricing)) };
  }

  it("applies a delayed paid activation even though the trial started after the payment", async () => {
    const { plans, subscriptions } = setup();
    const paidAt = new Date(Date.now() - 60_000).toISOString();
    await plans.startTrial(user);
    await plans.handleSubscriptionEvent({
      type: "subscription.active",
      timestamp: paidAt,
      data: { subscription_id: "sub_paid", status: "active", product_id: "pdt_month", next_billing_date: later(30 * 86_400_000), metadata: { user_id: "user-1" } },
    });
    expect(subscriptions.rows.get("user-1")).toMatchObject({ provider: "dodo", providerSubscriptionId: "sub_paid", pricingItemId: "pro_monthly" });
  });

  it("ignores a newer expired event from an old subscription while on the trial", async () => {
    const { plans, subscriptions } = setup();
    await plans.startTrial(user);
    await plans.handleSubscriptionEvent({
      type: "subscription.expired",
      timestamp: later(60_000),
      data: { subscription_id: "sub_old", status: "expired", product_id: "pdt_month", metadata: { user_id: "user-1" } },
    });
    expect(subscriptions.rows.get("user-1")).toMatchObject({ provider: "trial" });
  });

  it("keeps plans[] to full-feature plans for older apps and lists every plan in planOptions", async () => {
    const summary = await setup().plans.summary("user-2");
    expect(summary.plans.map((plan) => plan.id)).toEqual(["pro_monthly"]);
    expect(summary.planOptions.map((plan) => plan.id).sort()).toEqual(["lite_monthly", "pro_monthly"]);
    expect(summary.available).toBe(false); // payments not configured in tests
  });

  function subscribed(plans: PlanService, patch: Record<string, unknown> = {}) {
    const store = (plans as unknown as { store: MemorySubscriptionStore }).store;
    store.rows.set("user-1", { userId: "user-1", status: "active", provider: "dodo", providerSubscriptionId: "sub_1", currentPeriodEnd: later(86_400_000), cancelAtPeriodEnd: false, eventAt: null, pricingItemId: "lite_monthly", ...patch });
  }

  it("refuses to switch a subscriber whose plan isn't recorded", async () => {
    vi.stubEnv("DODO_API_KEY", "key");
    vi.stubEnv("DODO_WEBHOOK_SECRET", "secret");
    const { plans } = setup();
    subscribed(plans, { pricingItemId: null });
    const error = await plans.startCheckout(user, "reweave://plan", "lite_monthly").catch((caught: unknown) => caught);
    expect((error as { getStatus(): number }).getStatus()).toBe(409);
    vi.unstubAllEnvs();
  });

  it("refuses to switch a subscription that is set to cancel", async () => {
    vi.stubEnv("DODO_API_KEY", "key");
    vi.stubEnv("DODO_WEBHOOK_SECRET", "secret");
    const { plans } = setup();
    subscribed(plans, { cancelAtPeriodEnd: true });
    const error = await plans.startCheckout(user, "reweave://plan", "pro_monthly").catch((caught: unknown) => caught);
    expect((error as { getStatus(): number }).getStatus()).toBe(409);
    vi.unstubAllEnvs();
  });

  it("grants no paid features for an unknown plan while running on the fallback catalog", () => {
    const envCatalog = { items: parsePricingRows([monthly]).items, limits: parseLimitRows([]), source: "env" as const };
    expect(entitlementsFor({ tier: "pro", planId: "lite_monthly" }, envCatalog).features).toEqual([]);
    expect(entitlementsFor({ tier: "pro", planId: null }, envCatalog).features).toEqual(["sync", "bot", "agents"]);
  });
});
