import * as WebBrowser from "expo-web-browser";
import { appLink } from "../utils/appScheme";
import { create } from "zustand";
import { desktopInvoke, isDesktop } from "../platform/desktop";
import { listFolders } from "../db/folders";
import { useWalletStore } from "../store/useWalletStore";
import { folderLimitReached, hasPlanFeature, planTier } from "../utils/planRules";
import type { PlanFeature, PlanSummary, ReachedLimit } from "./wallet";

export { FREE_FOLDER_LIMIT, canChangePlan, planBadge, proFolderLimitOnSale, isPaidPro, folderLimit, folderLimitReached, hasPlanFeature, limitLead, myFolderLimit, trialOffer, trialStatusLine, usageLines, planColumns, planFeatureLine, planOptionTitle, plansOffering, planOptions, planStatusLine, planTier } from "../utils/planRules";
import { authorizedFetch, readApiError } from "./apiFetch";
import { track } from "./telemetry";

/** What each gate is about, so the upgrade sheet can lead with it. Folders are a cap, not a feature. */
export type ProFeature = PlanFeature | "folders";

export function usePlanTier(): "pro" | "free" | null {
  return useWalletStore((state) => planTier(state.wallet));
}

/** Whether the user's plan includes a feature; null while unknown. */
export function useHasFeature(feature: PlanFeature): boolean | null {
  return useWalletStore((state) => hasPlanFeature(state.wallet?.plan, feature));
}

/** True only when the plan is known and lacks the feature. Unknown counts as allowed; the server still checks. */
export function isKnownWithout(feature: PlanFeature): boolean {
  return hasPlanFeature(useWalletStore.getState().wallet?.plan, feature) === false;
}

type UpgradeState = {
  feature: ProFeature | "plan" | null;
  /** Set when the sheet opened because a plan limit was reached. */
  limit: ReachedLimit | null;
  open: (feature: ProFeature | "plan", limit?: ReachedLimit) => void;
  close: () => void;
};

/** One upgrade sheet for the whole app (mounted in app/_layout.tsx). */
export const useUpgrade = create<UpgradeState>((set) => ({
  feature: null,
  limit: null,
  open: (feature, limit) => {
    track("paywall_viewed", { reason: limit ? `${feature}_limit` : feature });
    set({ feature, limit: limit ?? null });
  },
  close: () => set({ feature: null, limit: null }),
}));

/**
 * Gate for a Pro action: true when it may go ahead, otherwise opens the
 * upgrade sheet and returns false.
 */
export function allowPro(feature: PlanFeature): boolean {
  if (!isKnownWithout(feature)) return true;
  useUpgrade.getState().open(feature);
  return false;
}

/** The checkout or billing link, or null when the server switched plans in place (no page to open). */
async function planLink(path: string, fallback: string, planId?: string): Promise<string | null> {
  const response = await authorizedFetch(path, {
    method: "POST",
    // Desktop pays in the system browser (lands on a page); the phone returns to the app.
    body: JSON.stringify({ returnTo: isDesktop() ? "page" : "app", ...(planId ? { planId } : {}) }),
  });
  if (!response.ok) throw await readApiError(response, fallback);
  const payload = (await response.json()) as { checkoutUrl?: string | null; url?: string; switched?: boolean };
  if (payload.switched) return null;
  const url = payload.checkoutUrl ?? payload.url;
  if (!url) throw new Error(fallback);
  return url;
}

async function openOutside(url: string, returnUrl: string): Promise<void> {
  if (isDesktop()) {
    await desktopInvoke("open_checkout", { url });
    return;
  }
  // Phase 2: the Play Store build buys Pro with Google Play Billing here instead.
  await WebBrowser.openAuthSessionAsync(url, returnUrl, { showInRecents: false });
}

/**
 * Starts checkout for a Pro plan (the server's default when planId is omitted).
 * "opened": resolves once the browser is open (desktop) or closed (phone).
 * "switched": a subscriber moved to another plan in place, no page needed.
 */
export async function startProCheckout(planId?: string): Promise<"opened" | "switched"> {
  const url = await planLink("/v1/plan/checkout", "Couldn't start the upgrade", planId);
  if (!url) return "switched";
  await openOutside(url, appLink("plan"));
  return "opened";
}

/** Starts the no-card trial, then refreshes the plan so every gate opens. */
export async function startTrial(): Promise<void> {
  const response = await authorizedFetch("/v1/plan/trial", { method: "POST" });
  if (!response.ok) throw await readApiError(response, "Couldn't start the trial");
  track("trial_started");
  await useWalletStore.getState().refresh();
}

/** Billing portal: cancel, change card, invoices. */
export async function openBillingPortal(): Promise<void> {
  const url = await planLink("/v1/plan/manage", "Couldn't open billing");
  if (url) await openOutside(url, appLink("plan"));
}

/** Polls until the plan passes `done` (webhooks can take a few seconds). */
export async function waitForPlan(done: (plan: PlanSummary | undefined) => boolean, timeoutMs = 5 * 60_000, everyMs = 3_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const wallet = await useWalletStore.getState().refresh();
    if (done(wallet?.plan)) return true;
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
  return false;
}

/** Polls until the account turns Pro. */
export function waitForPro(timeoutMs = 5 * 60_000, everyMs = 3_000): Promise<boolean> {
  return waitForPlan((plan) => plan?.tier === "pro", timeoutMs, everyMs);
}

/** Gate for making a folder: false (and the upgrade sheet) when the plan's folder cap is reached. */
export async function allowNewFolder(): Promise<boolean> {
  const wallet = useWalletStore.getState().wallet;
  const tier = planTier(wallet);
  if (!tier) return true;
  if (!folderLimitReached(tier, (await listFolders()).length, wallet?.plan)) return true;
  useUpgrade.getState().open("folders");
  return false;
}


