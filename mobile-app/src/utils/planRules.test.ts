import { describe, expect, it, vi } from "vitest";
import { FREE_FOLDER_LIMIT, canChangePlan, folderLimit, folderLimitReached, hasPlanFeature, isPaidPro, limitLead, trialOffer, trialStatusLine, usageLines, myFolderLimit, planColumns, planFeatureLine, planOptionTitle, plansOffering, planOptions, planStatusLine, planTier, planBadge, proFolderLimitOnSale } from "./planRules";
import type { PlanOption } from "../services/wallet";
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

describe("planOptionTitle", () => {
  const option = (patch: Partial<PlanOption>): PlanOption => ({
    id: "pro_monthly",
    name: "Reweave Pro",
    interval: "month",
    priceMinor: 79_900,
    currency: "INR",
    priceLabel: "₹799/month",
    badge: null,
    ...patch,
  });

  it("shows Monthly/Yearly when every plan shares one name", () => {
    const monthly = option({});
    const yearly = option({ id: "pro_yearly", interval: "year" });
    expect(planOptionTitle(monthly, [monthly, yearly])).toBe("Monthly");
    expect(planOptionTitle(yearly, [monthly, yearly])).toBe("Yearly");
  });

  it("shows each plan's own name when names differ, so two monthly plans can be told apart", () => {
    const pro = option({ name: "Pro" });
    const plus = option({ id: "plus_monthly", name: "Pro Plus" });
    expect(planOptionTitle(pro, [pro, plus])).toBe("Pro");
    expect(planOptionTitle(plus, [pro, plus])).toBe("Pro Plus");
  });

  it("falls back to the name for an interval this build doesn't know", () => {
    const week = option({ name: "Starter week", interval: "week" as never });
    expect(planOptionTitle(week, [week, week])).toBe("Starter week");
  });
});

describe("hasPlanFeature", () => {
  it("uses the server's entitlements", () => {
    const lite = plan({ tier: "pro", entitlements: { features: ["bot"], folderLimit: 5, mcpConnectionLimit: 0 } });
    expect(hasPlanFeature(lite, "bot")).toBe(true);
    expect(hasPlanFeature(lite, "sync")).toBe(false);
  });

  it("falls back to tier without entitlements", () => {
    expect(hasPlanFeature(plan({ tier: "pro" }), "agents")).toBe(true);
    expect(hasPlanFeature(plan({ tier: "free" }), "agents")).toBe(false);
  });

  it("is unknown without a plan", () => {
    expect(hasPlanFeature(undefined, "sync")).toBeNull();
  });
});

describe("myFolderLimit", () => {
  it("uses the plan's folder limit", () => {
    expect(myFolderLimit(plan({ tier: "pro", entitlements: { features: [], folderLimit: 5, mcpConnectionLimit: null } }))).toBe(5);
    expect(myFolderLimit(plan({ tier: "pro" }))).toBeNull();
    expect(myFolderLimit(plan({ tier: "free" }))).toBe(FREE_FOLDER_LIMIT);
  });

  it("blocks new folders above a lowered cap", () => {
    const capped = plan({ tier: "pro", entitlements: { features: ["sync"], folderLimit: 5, mcpConnectionLimit: null } });
    expect(folderLimitReached("pro", 8, capped)).toBe(true);
    expect(folderLimitReached("pro", 4, capped)).toBe(false);
  });
});

describe("comparing plans", () => {
  const base = { priceMinor: 1, currency: "INR", priceLabel: "₹1/month", badge: null, interval: "month" as const };
  const lite: PlanOption = { ...base, id: "lite_monthly", name: "Lite", features: ["sync"], folderLimit: 10, mcpConnectionLimit: 0 };
  const pro: PlanOption = { ...base, id: "pro_monthly", name: "Pro", features: ["sync", "bot", "agents"], folderLimit: null, mcpConnectionLimit: 3 };
  const proYearly: PlanOption = { ...pro, id: "pro_yearly", interval: "year" };
  const old: PlanOption = { ...base, id: "pro_monthly", name: "Reweave Pro" };

  it("offers only plans that include the feature", () => {
    expect(plansOffering([lite, pro, proYearly], "bot").map((option) => option.id)).toEqual(["pro_monthly", "pro_yearly"]);
    expect(plansOffering([lite, pro], "plan").map((option) => option.id)).toEqual(["lite_monthly", "pro_monthly"]);
  });

  it("leaves out the plan you're already on", () => {
    expect(plansOffering([lite, pro], "plan", "lite_monthly").map((option) => option.id)).toEqual(["pro_monthly"]);
  });

  it("treats plans from an older server as offering everything", () => {
    expect(plansOffering([old], "agents")).toEqual([old]);
  });

  it("makes one column per plan name", () => {
    expect(planColumns([lite, pro, proYearly])).toEqual([
      { name: "Lite", planIds: ["lite_monthly"], features: ["sync"], folderLimit: 10, mcpConnectionLimit: 0 },
      { name: "Pro", planIds: ["pro_monthly", "pro_yearly"], features: ["sync", "bot", "agents"], folderLimit: null, mcpConnectionLimit: 3 },
    ]);
  });

  it("describes what a plan includes in one line", () => {
    expect(planFeatureLine(lite)).toBe("Cloud sync · 10 folders");
    expect(planFeatureLine(pro)).toBe("Cloud sync · Meeting bot · 3 MCP connections · Unlimited folders");
    expect(planFeatureLine(old)).toBeNull();
  });
});

describe("trial", () => {
  const offer = { id: "trial_week", available: true, days: 7, features: ["sync" as const, "bot" as const], folderLimit: 5, mcpConnectionLimit: 0, usageLimits: { bot_meetings: 3 } };
  const NOW = Date.parse("2026-12-11T10:00:00.000Z");

  it("offers the trial only when the server says so", () => {
    expect(trialOffer(plan({ trial: offer }))).toEqual({ days: 7 });
    expect(trialOffer(plan({ trial: { ...offer, available: false } }))).toBeNull();
    expect(trialOffer(plan({}))).toBeNull();
    expect(trialOffer(undefined)).toBeNull();
  });

  it("counts down trial days", () => {
    const endsAt = new Date(NOW + 3 * 86_400_000 + 3_600_000).toISOString();
    expect(trialStatusLine(plan({ tier: "pro", onTrial: true, endsAt, trial: { ...offer, available: false } }), NOW)).toBe("Trial · 4 days left");
    expect(trialStatusLine(plan({ tier: "pro", onTrial: true, endsAt: new Date(NOW + 3_600_000).toISOString() }), NOW)).toBe("Trial · 1 day left");
  });

  it("says when the trial has ended", () => {
    const ended = plan({ tier: "free", planId: "trial_week", status: "cancelled", endsAt: new Date(NOW).toISOString(), trial: { ...offer, available: false } });
    expect(trialStatusLine(ended, NOW)).toBe("Trial ended. Pick a plan to keep Pro features.");
    expect(trialStatusLine(plan({ tier: "free" }), NOW)).toBeNull();
  });
});

describe("usageLines", () => {
  const capped = plan({
    tier: "pro",
    entitlements: { features: ["sync", "bot", "agents"], folderLimit: 5, mcpConnectionLimit: 2, usageLimits: { bot_meetings: 3 } },
    usage: { bot_meetings: { used: 2, limit: 3 } },
  });

  it("formats usage", () => {
    expect(usageLines(capped, { folders: 4, mcpConnections: 1 })).toEqual(["2 of 3 bot meetings", "4 of 5 folders", "1 of 2 MCP connections"]);
  });

  it("leaves out unlimited caps and features the plan lacks", () => {
    const open = plan({ tier: "pro", entitlements: { features: ["sync"], folderLimit: null, mcpConnectionLimit: 0 }, usage: {} });
    expect(usageLines(open, { folders: 40, mcpConnections: 0 })).toEqual([]);
  });

  it("hides usage lines from an older server", () => {
    expect(usageLines(plan({ tier: "pro" }), { folders: 4, mcpConnections: 1 })).toEqual([]);
  });
});

describe("limitLead", () => {
  it("names the limit that was reached", () => {
    expect(limitLead({ metric: "bot_meetings", used: 3, limit: 3 }, false)).toBe("You've used all 3 bot meetings in this billing period");
    expect(limitLead({ metric: "bot_meetings", used: 3, limit: 3 }, true)).toBe("You've used all 3 bot meetings in your trial");
    expect(limitLead({ metric: "mcp_connections", used: 1, limit: 1 }, false)).toBe("Your plan includes 1 MCP connection");
  });
});

describe("final review fixes", () => {
  const base = { priceMinor: 1, currency: "INR", priceLabel: "₹1/month", badge: null, interval: "month" as const };
  const pro: PlanOption = { ...base, id: "pro_monthly", name: "Pro", features: ["sync", "bot", "agents"], folderLimit: null, mcpConnectionLimit: null };
  const lite: PlanOption = { ...base, id: "lite_monthly", name: "Lite", features: ["sync"], folderLimit: 5, mcpConnectionLimit: 0 };

  it("reads every plan from planOptions, falling back to plans from older servers", () => {
    expect(planOptions(plan({ plans: [pro], planOptions: [pro, lite] })).map((option) => option.id)).toEqual(["pro_monthly", "lite_monthly"]);
    expect(planOptions(plan({ plans: [pro] })).map((option) => option.id)).toEqual(["pro_monthly"]);
  });

  it("treats the trial as not paid", () => {
    expect(isPaidPro(plan({ tier: "pro", onTrial: true }))).toBe(false);
    expect(isPaidPro(plan({ tier: "pro" }))).toBe(true);
    expect(isPaidPro(plan({ tier: "free" }))).toBe(false);
  });

  it("offers a plan change only to active subscribers whose plan is known and not ending", () => {
    const on = (patch: Partial<PlanSummary>) => plan({ tier: "pro", status: "active", planId: "lite_monthly", planOptions: [pro, lite], ...patch });
    expect(canChangePlan(on({}))).toBe(true);
    expect(canChangePlan(on({ planId: null }))).toBe(false);
    expect(canChangePlan(on({ cancelAtPeriodEnd: true }))).toBe(false);
    expect(canChangePlan(on({ onTrial: true }))).toBe(false);
    expect(canChangePlan(on({ planId: "pro_monthly", planOptions: [pro] }))).toBe(false);
  });
});

describe("planBadge", () => {
  const NOW = Date.parse("2026-12-11T00:00:00Z");
  const lite = { id: "lite_month", name: "Reweave Lite", interval: "month", priceLabel: "₹299/month" } as PlanOption;

  it("is unknown without a plan", () => {
    expect(planBadge(undefined)).toBeNull();
  });

  it("labels Free, the trial with days left, and paid plans by name", () => {
    expect(planBadge(plan({ tier: "free" }), NOW)?.label).toBe("Free");
    expect(planBadge(plan({ tier: "pro", onTrial: true, endsAt: new Date(NOW + 4.5 * 86_400_000).toISOString() }), NOW)).toMatchObject({ kind: "trial", label: "Trial · 5d" });
    expect(planBadge(plan({ tier: "pro", planId: "lite_month", planOptions: [lite] }), NOW)).toMatchObject({ kind: "pro", label: "Lite" });
    expect(planBadge(plan({ tier: "pro", planId: null }), NOW)?.label).toBe("Pro");
  });

  it("doesn't show 8 days for a fresh 7-day trial when the device clock is a little behind", () => {
    const endsAt = new Date(NOW + 7 * 86_400_000 + 17_000).toISOString();
    expect(planBadge(plan({ tier: "pro", onTrial: true, endsAt }), NOW)?.label).toBe("Trial · 7d");
    expect(trialStatusLine(plan({ tier: "pro", onTrial: true, endsAt }), NOW)).toBe("Trial · 7 days left");
  });
});

describe("proFolderLimitOnSale", () => {
  const base = { interval: "month", priceLabel: "₹799/month" } as PlanOption;

  it("advertises the most generous plan on sale, not a trial user's own cap", () => {
    const onTrial = plan({
      tier: "pro",
      onTrial: true,
      limits: { free: { folders: 3 }, pro: { folders: 5 } },
      planOptions: [{ ...base, id: "pro_month", name: "Pro", folderLimit: null }],
    } as Partial<PlanSummary>);
    expect(proFolderLimitOnSale(onTrial)).toBeNull();
    const capped = plan({ planOptions: [{ ...base, id: "a", name: "Lite", folderLimit: 10 }, { ...base, id: "b", name: "Plus", folderLimit: 25 }] });
    expect(proFolderLimitOnSale(capped)).toBe(25);
  });

  it("falls back to the limits on older servers", () => {
    expect(proFolderLimitOnSale(plan({ limits: { free: { folders: 3 }, pro: { folders: null } }, plans: [{ ...base, id: "p", name: "Pro" }] } as Partial<PlanSummary>))).toBeNull();
  });
});
