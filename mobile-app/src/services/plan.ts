import * as WebBrowser from "expo-web-browser";
import { appLink } from "../utils/appScheme";
import { create } from "zustand";
import { desktopInvoke, isDesktop } from "../platform/desktop";
import { listFolders } from "../db/folders";
import { useWalletStore } from "../store/useWalletStore";
import { folderLimitReached, planTier } from "../utils/planRules";

export { FREE_FOLDER_LIMIT, folderLimit, folderLimitReached, planOptions, planStatusLine, planTier } from "../utils/planRules";
import { authorizedFetch, readApiError } from "./apiFetch";
import { track } from "./telemetry";

/** What each gate is about, so the upgrade sheet can lead with it. */
export type ProFeature = "sync" | "bot" | "agents" | "folders";

export function usePlanTier(): "pro" | "free" | null {
  return useWalletStore((state) => planTier(state.wallet));
}

/** Free when known to be Free. Unknown counts as allowed; the server still checks. */
export function isKnownFree(): boolean {
  return planTier(useWalletStore.getState().wallet) === "free";
}

type UpgradeState = {
  feature: ProFeature | "plan" | null;
  open: (feature: ProFeature | "plan") => void;
  close: () => void;
};

/** One upgrade sheet for the whole app (mounted in app/_layout.tsx). */
export const useUpgrade = create<UpgradeState>((set) => ({
  feature: null,
  open: (feature) => {
    track("paywall_viewed", { reason: feature });
    set({ feature });
  },
  close: () => set({ feature: null }),
}));

/**
 * Gate for a Pro action: true when it may go ahead, otherwise opens the
 * upgrade sheet and returns false.
 */
export function allowPro(feature: ProFeature): boolean {
  if (!isKnownFree()) return true;
  useUpgrade.getState().open(feature);
  return false;
}

async function planLink(path: string, fallback: string, planId?: string): Promise<string> {
  const response = await authorizedFetch(path, {
    method: "POST",
    // Desktop pays in the system browser (lands on a page); the phone returns to the app.
    body: JSON.stringify({ returnTo: isDesktop() ? "page" : "app", ...(planId ? { planId } : {}) }),
  });
  if (!response.ok) throw await readApiError(response, fallback);
  const payload = (await response.json()) as { checkoutUrl?: string; url?: string };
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

/** Starts checkout for a Pro plan (the server's default when planId is omitted). Resolves once the browser is open (desktop) or closed (phone). */
export async function startProCheckout(planId?: string): Promise<void> {
  await openOutside(await planLink("/v1/plan/checkout", "Couldn't start the upgrade", planId), appLink("plan"));
}

/** Billing portal: cancel, change card, invoices. */
export async function openBillingPortal(): Promise<void> {
  await openOutside(await planLink("/v1/plan/manage", "Couldn't open billing"), appLink("plan"));
}

/** Polls until the account turns Pro (webhooks can take a few seconds). */
export async function waitForPro(timeoutMs = 5 * 60_000, everyMs = 3_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const wallet = await useWalletStore.getState().refresh();
    if (planTier(wallet) === "pro") return true;
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
  return false;
}

/** Gate for making a folder: false (and the upgrade sheet) when Free is full. */
export async function allowNewFolder(): Promise<boolean> {
  const wallet = useWalletStore.getState().wallet;
  const tier = planTier(wallet);
  if (tier !== "free") return true;
  if (!folderLimitReached(tier, (await listFolders()).length, wallet?.plan)) return true;
  useUpgrade.getState().open("folders");
  return false;
}


