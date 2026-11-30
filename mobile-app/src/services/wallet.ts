import { desktopInvoke, isDesktop } from "../platform/desktop";
import { appLink } from "../utils/appScheme";
import * as WebBrowser from "expo-web-browser";
import type { WalletTransaction } from "../utils/walletActivity";
import { checkoutReturn, type CheckoutOutcome } from "../utils/checkoutReturn";
import { authorizedFetch, readApiError } from "./apiFetch";

export { summarizeTransactions, type WalletActivity, type WalletTransaction } from "../utils/walletActivity";

export type WalletPack = { id: string; priceCents: number; creditMicros: number };

/** A Pro plan the server sells (rows in the pricing table). */
export type PlanOption = {
  id: string;
  name: string;
  interval: "month" | "year";
  priceMinor: number;
  currency: string;
  /** e.g. "₹599/month". */
  priceLabel: string;
  /** e.g. "Save 17%". */
  badge: string | null;
};

/** null = unlimited. */
export type PlanLimits = { free: { folders: number | null }; pro: { folders: number | null } };

export type PlanSummary = {
  tier: "free" | "pro";
  status: "active" | "on_hold" | "cancelled" | "expired" | null;
  renewsAt: string | null;
  endsAt: string | null;
  cancelAtPeriodEnd: boolean;
  /** The default plan's price; null when nothing is on sale. */
  priceLabel: string | null;
  /** Pro can be bought right now (payments and the Pro product are configured). */
  available: boolean;
  /** Missing from older servers. First = default. */
  plans?: PlanOption[];
  /** Missing from older servers; then the app's defaults apply. */
  limits?: PlanLimits;
  /** Which plan the user is on (e.g. pro_yearly), when known. */
  planId?: string | null;
};

export type WalletSummary = {
  /** Missing from older servers; treat as unknown. */
  plan?: PlanSummary;
  balanceMicros: number;
  updatedAt: string | null;
  minutesLeft: number;
  lowBalance: boolean;
  lowBalanceThresholdMicros: number;
  paymentsEnabled: boolean;
  packs: WalletPack[];
};

export async function getWallet(): Promise<WalletSummary> {
  const response = await authorizedFetch("/v1/me/wallet");
  if (!response.ok) throw await readApiError(response, "Could not load your wallet");
  return (await response.json()) as WalletSummary;
}

export async function getTransactions(limit = 50): Promise<WalletTransaction[]> {
  const response = await authorizedFetch(`/v1/me/transactions?limit=${limit}`);
  if (!response.ok) throw await readApiError(response, "Could not load wallet history");
  return (await response.json()) as WalletTransaction[];
}

/** Creates a Dodo checkout session for a pack; the app shows it in an in-app sheet. */
export async function createCheckout(packId: string): Promise<string> {
  const response = await authorizedFetch("/v1/wallet/checkout", {
    method: "POST",
    body: JSON.stringify({ packId }),
  });
  if (!response.ok) throw await readApiError(response, "Could not start checkout");
  const { checkoutUrl } = (await response.json()) as { checkoutUrl: string };
  return checkoutUrl;
}

/**
 * Asks the backend to confirm a payment with Dodo and credit it. Makes a
 * top-up land right away even when the webhook is slow or was missed.
 */
export async function verifyPayment(paymentId: string): Promise<{ status: string; credited: boolean }> {
  const response = await authorizedFetch(`/v1/wallet/payments/${encodeURIComponent(paymentId)}/verify`, { method: "POST" });
  if (!response.ok) throw await readApiError(response, "Could not confirm the payment");
  return (await response.json()) as { status: string; credited: boolean };
}

/**
 * Runs Dodo's checkout in a Custom Tab over the app (real Chrome, so bank OTP
 * / 3-D Secure and UPI work). Dodo returns to reweave://wallet?payment_id&status,
 * which closes the tab and hands the result back here.
 */
export async function runCheckout(
  checkoutUrl: string,
  colors: { toolbar: string; controls: string },
): Promise<{ status: CheckoutOutcome; paymentId: string | null }> {
  // Desktop: no in-app browser; pay in the system browser and let the wallet watch for the credit.
  if (isDesktop()) {
    await desktopInvoke("open_checkout", { url: checkoutUrl });
    return { status: "processing", paymentId: null };
  }
  const result = await WebBrowser.openAuthSessionAsync(checkoutUrl, appLink("wallet"), {
    toolbarColor: colors.toolbar,
    controlsColor: colors.controls,
    secondaryToolbarColor: colors.toolbar,
    showTitle: true,
    enableBarCollapsing: false,
    showInRecents: false,
    createTask: false,
  });
  if (result.type === "success") return checkoutReturn(result.url) ?? { status: "processing", paymentId: null };
  return { status: "cancelled", paymentId: null };
}
