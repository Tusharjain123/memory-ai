import type { PlanSummary, WalletSummary } from "../services/wallet";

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

/** True when a known tier is at its folder limit. An unknown plan never blocks (the server decides). */
export function folderLimitReached(tier: "pro" | "free" | null, folderCount: number, plan?: PlanSummary): boolean {
  if (!tier) return false;
  const limit = folderLimit(plan, tier);
  return limit !== null && folderCount >= limit;
}

/** The plans to offer, default first; empty while unknown or nothing is on sale. */
export function planOptions(plan: PlanSummary | undefined): NonNullable<PlanSummary["plans"]> {
  return plan?.plans ?? [];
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
