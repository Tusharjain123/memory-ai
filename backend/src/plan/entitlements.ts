import type { PlanLimits, PricingCatalog } from "../pricing/pricing.js";
import type { PlanView } from "./plan.js";
import type { UsageLimits } from "./usage.js";

/** Paid features a plan can switch on. Folders and connections are caps, not features. */
export const PRO_FEATURES = ["sync", "bot", "agents"] as const;
export type ProFeature = (typeof PRO_FEATURES)[number];

export function isProFeature(value: unknown): value is ProFeature {
  return typeof value === "string" && (PRO_FEATURES as readonly string[]).includes(value);
}

/** What a user may use right now. null = unlimited. */
export type Entitlements = {
  features: ProFeature[];
  folderLimit: number | null;
  mcpConnectionLimit: number | null;
  /** Counted limits for the current window; a missing metric is unlimited. */
  usageLimits: UsageLimits;
};

/** Everything Pro offers: older subscriptions with no recorded plan, and PRO_GATES=off. */
export function fullPro(limits: PlanLimits): Entitlements {
  return { features: [...PRO_FEATURES], folderLimit: limits.pro.folders, mcpConnectionLimit: null, usageLimits: {} };
}

/**
 * A user's entitlements from their plan. Free gets no paid features. Pro gets
 * its plan row's (retired rows included, so existing subscribers keep what
 * they bought); an unknown or missing plan is treated as full Pro.
 */
export function entitlementsFor(plan: Pick<PlanView, "tier" | "planId">, catalog: PricingCatalog): Entitlements {
  if (plan.tier !== "pro") return { features: [], folderLimit: catalog.limits.free.folders, mcpConnectionLimit: 0, usageLimits: {} };
  const item = plan.planId ? catalog.items.find((row) => row.id === plan.planId && row.kind !== "token_pack") : undefined;
  if (!item) {
    // Older subscriptions with no recorded plan are full Pro. A recorded plan we can't
    // find while running on the fallback catalog (pricing table unreachable) gets no
    // paid features: never more than the user's row allows.
    if (plan.planId && catalog.source === "env") return { features: [], folderLimit: catalog.limits.pro.folders, mcpConnectionLimit: 0, usageLimits: {} };
    return fullPro(catalog.limits);
  }
  return { features: [...item.features], folderLimit: item.folderLimit, mcpConnectionLimit: item.mcpConnectionLimit, usageLimits: { ...item.usageLimits } };
}

export function hasFeature(entitlements: Entitlements, feature: ProFeature): boolean {
  return entitlements.features.includes(feature);
}
