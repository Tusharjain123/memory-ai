import { describe, expect, it, vi } from "vitest";
import { FREE_FOLDER_LIMIT, folderLimit, folderLimitReached, planOptions, planStatusLine, planTier } from "./planRules";
import type { PlanSummary } from "../services/wallet";

vi.mock("../config/api", () => ({ API_URL: "http://api.test" }));
vi.mock("../platform/desktop", () => ({ isDesktop: () => false, desktopAccount: async () => null }));
vi.mock("../services/supabase", () => ({ getSupabase: () => null }));

const plan = (patch: Partial<PlanSummary>): PlanSummary => ({
  tier: "free",
  status: null,
  renewsAt: null,
  endsAt: null,
  cancelAtPeriodEnd: false,
  priceLabel: "₹599/month",
  available: true,
  ...patch,
});

describe("planTier", () => {
  it("is unknown without a wallet or an older server", () => {
    expect(planTier(null)).toBeNull();
    expect(planTier({} as never)).toBeNull();
    expect(planTier({ plan: plan({ tier: "pro" }) } as never)).toBe("pro");
  });
});

describe("folderLimitReached", () => {
  it("stops Free at the limit and never stops Pro or an unknown plan", () => {
    expect(FREE_FOLDER_LIMIT).toBe(3);
    expect(folderLimitReached("free", 2)).toBe(false);
    expect(folderLimitReached("free", 3)).toBe(true);
    expect(folderLimitReached("pro", 40)).toBe(false);
    expect(folderLimitReached(null, 40)).toBe(false);
  });

  it("uses the server's limits when it sends them", () => {
    const limits = { free: { folders: 5 }, pro: { folders: null } };
    expect(folderLimit(plan({ limits }), "free")).toBe(5);
    expect(folderLimitReached("free", 4, plan({ limits }))).toBe(false);
    expect(folderLimitReached("free", 5, plan({ limits }))).toBe(true);
    expect(folderLimitReached("pro", 500, plan({ limits }))).toBe(false);
    const capped = { free: { folders: 3 }, pro: { folders: 50 } };
    expect(folderLimitReached("pro", 50, plan({ limits: capped }))).toBe(true);
    expect(folderLimit(plan({}), "free")).toBe(FREE_FOLDER_LIMIT);
  });
});

describe("planOptions", () => {
  it("lists the server's plans, or none while unknown", () => {
    const monthly = { id: "pro_monthly", name: "Reweave Pro", interval: "month" as const, priceMinor: 59_900, currency: "INR", priceLabel: "₹599/month", badge: null };
    expect(planOptions(plan({ plans: [monthly] }))).toEqual([monthly]);
    expect(planOptions(plan({}))).toEqual([]);
    expect(planOptions(undefined)).toEqual([]);
  });
});

describe("planStatusLine", () => {
  const now = Date.parse("2026-11-29T10:00:00.000Z");
  it("describes each state", () => {
    expect(planStatusLine(undefined, now)).toBe("Checking your plan…");
    expect(planStatusLine(plan({}), now)).toBe("The core of Reweave, free.");
    expect(planStatusLine(plan({ tier: "pro", status: "active", renewsAt: "2026-12-29T10:00:00.000Z" }), now)).toMatch(/^Renews on /);
    expect(planStatusLine(plan({ tier: "pro", status: "cancelled", endsAt: "2026-12-29T10:00:00.000Z" }), now)).toMatch(/won't renew$/);
    expect(planStatusLine(plan({ tier: "pro", status: "on_hold", endsAt: "2026-11-28T10:00:00.000Z" }), now)).toMatch(/didn't go through/);
    expect(planStatusLine(plan({ status: "expired", endsAt: "2026-11-20T10:00:00.000Z" }), now)).toMatch(/^Pro ended on .*safe\.$/);
  });
});

describe("readApiError", () => {
  it("turns pro_required into ProRequiredError with the feature", async () => {
    const { ProRequiredError, readApiError } = await import("../services/apiFetch");
    const error = await readApiError(
      new Response(JSON.stringify({ statusCode: 403, code: "pro_required", feature: "bot", message: "This is part of Reweave Pro" }), { status: 403 }),
      "fallback",
    );
    expect(error).toBeInstanceOf(ProRequiredError);
    expect((error as InstanceType<typeof ProRequiredError>).feature).toBe("bot");
    expect(error.message).toBe("This is part of Reweave Pro");
  });
});
