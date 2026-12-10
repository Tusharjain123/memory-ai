import { describe, expect, it } from "vitest";
import { entitlementsFor, hasFeature } from "../src/plan/entitlements.js";
import { parseLimitRows, parsePricingRows, type PricingCatalog } from "../src/pricing/pricing.js";

const monthly = { id: "pro_monthly", kind: "subscription", name: "Pro", billing_interval: "month", price_minor: 79_900, currency: "INR", dodo_product_id: "pdt_month", active: true };
const lite = { ...monthly, id: "lite_monthly", name: "Lite", dodo_product_id: "pdt_lite", active: false, features: ["bot"], folder_limit: 10, mcp_connection_limit: 0 };

const catalog = (limits: unknown[] = []): PricingCatalog => ({
  items: parsePricingRows([monthly, lite]).items,
  limits: parseLimitRows(limits),
  source: "table",
});

describe("entitlementsFor", () => {
  it("Free gets no features and the free folder limit", () => {
    expect(entitlementsFor({ tier: "free", planId: null }, catalog())).toEqual({ features: [], folderLimit: 3, mcpConnectionLimit: 0, usageLimits: {} });
  });

  it("Pro gets its plan's features and limit, even from a retired row", () => {
    const e = entitlementsFor({ tier: "pro", planId: "lite_monthly" }, catalog());
    expect(e).toEqual({ features: ["bot"], folderLimit: 10, mcpConnectionLimit: 0, usageLimits: {} });
    expect(hasFeature(e, "bot")).toBe(true);
    expect(hasFeature(e, "sync")).toBe(false);
  });

  it("Pro with an unknown or missing planId gets full Pro", () => {
    const full = { features: ["sync", "bot", "agents"], folderLimit: 50, mcpConnectionLimit: null, usageLimits: {} };
    const limits = [{ tier: "pro", folder_limit: 50 }];
    expect(entitlementsFor({ tier: "pro", planId: null }, catalog(limits))).toEqual(full);
    expect(entitlementsFor({ tier: "pro", planId: "gone" }, catalog(limits))).toEqual(full);
  });
});
