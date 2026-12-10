import type { PlanFeature, PlanOption, PlanSummary, ReachedLimit, WalletSummary } from "../services/wallet";

/* Pure Free/Pro rules for the app (no native modules, so they're easy to test). */

/** Free folder limit when the server doesn't say (offline, older server). The server's plan_limits wins. */
export const FREE_FOLDER_LIMIT = 3;

/** How many folders this tier may keep; null = unlimited. */
export function folderLimit(plan: PlanSummary | undefined, tier: "pro" | "free"): number | null {
  const fromServer = plan?.limits?.[tier]?.folders;
  if (fromServer !== undefined) return fromServer;
  return tier === "free" ? FREE_FOLDER_LIMIT : null;
}

/** "pro" | "free", or null while unknown (signed out, offline, older server). */
export function planTier(wallet: WalletSummary | null | undefined): "pro" | "free" | null {
  return wallet?.plan?.tier ?? null;
}

/** Whether the user's plan includes a feature; null while unknown. Older servers: Pro has everything. */
export function hasPlanFeature(plan: PlanSummary | undefined, feature: PlanFeature): boolean | null {
  if (!plan) return null;
  if (plan.entitlements) return plan.entitlements.features.includes(feature);
  return plan.tier === "pro";
}

/** This user's folder cap from their own plan; null = unlimited. */
export function myFolderLimit(plan: PlanSummary | undefined): number | null {
  if (plan?.entitlements) return plan.entitlements.folderLimit;
  return folderLimit(plan, plan?.tier ?? "free");
}

/** True when a known tier is at its folder limit. An unknown plan never blocks (the server decides). */
export function folderLimitReached(tier: "pro" | "free" | null, folderCount: number, plan?: PlanSummary): boolean {
  if (!tier) return false;
  const limit = plan?.entitlements ? plan.entitlements.folderLimit : folderLimit(plan, tier);
  return limit !== null && folderCount >= limit;
}

/** The plans to offer, default first; empty while unknown or nothing is on sale. */
export function planOptions(plan: PlanSummary | undefined): NonNullable<PlanSummary["plans"]> {
  return plan?.planOptions ?? plan?.plans ?? [];
}

/** Pro because they pay (not because of the free trial). */
export function isPaidPro(plan: PlanSummary | undefined): boolean {
  return plan?.tier === "pro" && plan.onTrial !== true;
}

/** A paying subscriber can switch to another plan in place: plan known, renewing, and something else on sale. */
export function canChangePlan(plan: PlanSummary | undefined): boolean {
  if (!plan || !isPaidPro(plan) || plan.status !== "active" || plan.cancelAtPeriodEnd || !plan.planId) return false;
  return planOptions(plan).some((option) => option.id !== plan.planId);
}

function day(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

/** One line under the plan name. */
export function planStatusLine(plan: PlanSummary | undefined, now = Date.now()): string {
  if (!plan) return "Checking your plan…";
  if (plan.tier === "pro") {
    if (plan.renewsAt) return `Renews on ${day(plan.renewsAt)}`;
    if (plan.status === "on_hold") return "Your last payment didn't go through. Update your card to keep Pro.";
    if (plan.endsAt) return `Pro until ${day(plan.endsAt)} · won't renew`;
    return "Pro is active";
  }
  if (plan.endsAt && Date.parse(plan.endsAt) <= now) return `Pro ended on ${day(plan.endsAt)}. Everything on your devices is safe.`;
  return "The core of Reweave, free.";
}

const INTERVAL_LABEL: Partial<Record<string, string>> = { month: "Monthly", year: "Yearly" };

/**
 * Title on a plan card. With one name across plans it's a Monthly/Yearly
 * picker; once names differ (e.g. two monthly plans) each plan shows its own
 * name, so new plans need only a pricing row, not an app release.
 */
export function planOptionTitle(option: PlanOption, options: readonly PlanOption[]): string {
  const sameName = options.every((other) => other.name === option.name);
  return (sameName ? INTERVAL_LABEL[option.interval] : undefined) ?? option.name;
}

/** Why the upgrade sheet opened: a paid feature, the folder cap, or just "see plans". */
export type UpgradeReason = PlanFeature | "folders" | "plan";

/**
 * Plans worth offering for this reason: those that include the feature (all of
 * them for folders or "plan"), minus the one the user is already on. Plans from
 * an older server don't list features and count as offering everything.
 */
export function plansOffering(options: readonly PlanOption[], reason: UpgradeReason, currentPlanId?: string | null): PlanOption[] {
  return options.filter((option) => {
    if (currentPlanId && option.id === currentPlanId) return false;
    if (reason === "folders" || reason === "plan" || !option.features) return true;
    return option.features.includes(reason);
  });
}

export type PlanColumn = {
  name: string;
  /** Every plan id sold under this name (e.g. monthly and yearly). */
  planIds: string[];
  features: PlanFeature[] | null;
  folderLimit: number | null | undefined;
  mcpConnectionLimit: number | null | undefined;
};

/** One comparison column per plan name; monthly and yearly of the same plan share one. */
export function planColumns(options: readonly PlanOption[]): PlanColumn[] {
  const columns: PlanColumn[] = [];
  for (const option of options) {
    const existing = columns.find((column) => column.name === option.name);
    if (existing) {
      existing.planIds.push(option.id);
      continue;
    }
    columns.push({
      name: option.name,
      planIds: [option.id],
      features: option.features ?? null,
      folderLimit: option.folderLimit,
      mcpConnectionLimit: option.mcpConnectionLimit,
    });
  }
  return columns;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Cloud sync · Meeting bot · 3 MCP connections · Unlimited folders"; null when the server doesn't say. */
export function planFeatureLine(option: PlanOption): string | null {
  if (!option.features) return null;
  const parts: string[] = [];
  if (option.features.includes("sync")) parts.push("Cloud sync");
  if (option.features.includes("bot")) parts.push("Meeting bot");
  if (option.features.includes("agents")) {
    const cap = option.mcpConnectionLimit;
    parts.push(cap === null || cap === undefined ? "MCP connections" : count(cap, "MCP connection", "MCP connections"));
  }
  const folders = option.folderLimit;
  parts.push(folders === null || folders === undefined ? "Unlimited folders" : count(folders, "folder", "folders"));
  return parts.join(" · ");
}

const DAY_MS = 24 * 60 * 60_000;
/** A device clock a little behind the server must not turn a fresh 7-day trial into "8 days". */
const CLOCK_SKEW_MS = 5 * 60_000;

/** Whole days left until `endsAt`, at least 1. */
function daysLeft(endsAt: string, now: number): number {
  return Math.max(1, Math.ceil((Date.parse(endsAt) - now - CLOCK_SKEW_MS) / DAY_MS));
}

/** The trial this user can start now, or null. */
export function trialOffer(plan: PlanSummary | undefined): { days: number } | null {
  return plan?.trial?.available ? { days: plan.trial.days } : null;
}

/** "Trial · 3 days left" while on the trial; a nudge once it has ended; otherwise null. */
export function trialStatusLine(plan: PlanSummary | undefined, now = Date.now()): string | null {
  if (!plan) return null;
  if (plan.tier === "pro" && plan.onTrial && plan.endsAt) {
    const days = daysLeft(plan.endsAt, now);
    return `Trial · ${count(days, "day", "days")} left`;
  }
  const endedTrial = plan.tier === "free" && !!plan.trial && plan.planId === plan.trial.id && !!plan.endsAt && Date.parse(plan.endsAt) <= now;
  return endedTrial ? "Trial ended. Pick a plan to keep Pro features." : null;
}

/** "2 of 3 bot meetings", "4 of 5 folders", "1 of 2 MCP connections": only for limits the plan has. */
export function usageLines(plan: PlanSummary | undefined, counts: { folders: number; mcpConnections: number }): string[] {
  const entitlements = plan?.entitlements;
  if (!entitlements) return [];
  const lines: string[] = [];
  const bots = plan?.usage?.bot_meetings;
  if (bots && entitlements.features.includes("bot")) lines.push(`${bots.used} of ${count(bots.limit, "bot meeting", "bot meetings")}`);
  if (entitlements.folderLimit !== null) lines.push(`${counts.folders} of ${count(entitlements.folderLimit, "folder", "folders")}`);
  if (entitlements.mcpConnectionLimit !== null && entitlements.features.includes("agents")) {
    lines.push(`${counts.mcpConnections} of ${count(entitlements.mcpConnectionLimit, "MCP connection", "MCP connections")}`);
  }
  return lines;
}

/** The upgrade sheet's first line when a limit was reached. */
export function limitLead(limit: ReachedLimit, onTrial: boolean): string {
  if (limit.metric === "mcp_connections") return `Your plan includes ${count(limit.limit, "MCP connection", "MCP connections")}`;
  return `You've used all ${count(limit.limit, "bot meeting", "bot meetings")} in ${onTrial ? "your trial" : "this billing period"}`;
}

export type PlanBadge = { kind: "free" | "trial" | "pro"; label: string; accessibilityLabel: string };

/**
 * The short plan label shown beside the profile: "Free", "Trial · 5d" or the plan's name.
 * Free opens the upgrade sheet; trial and paid open the plan screen.
 */
export function planBadge(plan: PlanSummary | undefined, now = Date.now()): PlanBadge | null {
  if (!plan) return null;
  if (plan.tier === "free") return { kind: "free", label: "Free", accessibilityLabel: "Free plan. Upgrade" };
  if (plan.onTrial) {
    const days = plan.endsAt ? daysLeft(plan.endsAt, now) : null;
    return {
      kind: "trial",
      label: days ? `Trial · ${days}d` : "Trial",
      accessibilityLabel: days ? `Pro trial, ${count(days, "day", "days")} left. Your plan` : "Pro trial. Your plan",
    };
  }
  // Plan names usually read "Reweave Pro" / "Reweave Lite"; the brand is noise in a chip.
  const name = planOptions(plan).find((option) => option.id === plan.planId)?.name?.replace(/^reweave\s+/i, "").trim();
  const label = name || "Pro";
  return { kind: "pro", label, accessibilityLabel: `${label} plan. Your plan` };
}

/**
 * The folder cap to advertise for Pro: the most generous plan on sale (null = unlimited).
 * Not limits.pro.folders, which is the user's own cap while they're Pro (a trial's 5, say).
 * Older servers don't send per-plan caps; then fall back to the limits.
 */
export function proFolderLimitOnSale(plan: PlanSummary | undefined): number | null {
  const caps = planOptions(plan).map((option) => option.folderLimit);
  if (caps.length === 0 || caps.some((cap) => cap === undefined)) return folderLimit(plan, "pro");
  return caps.some((cap) => cap === null) ? null : Math.max(...(caps as number[]));
}
