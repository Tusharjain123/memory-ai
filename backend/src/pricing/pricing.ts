import { creditForPriceCents, parseWalletPacks, type WalletPack } from "../wallet/packs.js";

/**
 * What Reweave sells, read from Supabase (supabase/pricing.sql) so prices,
 * plans and limits change without a deploy or an app release. Pure rules here;
 * PricingService loads and caches the catalog.
 */

export type PricingKind = "subscription" | "token_pack";
export type BillingInterval = "month" | "year";

export type PricingItem = {
  id: string;
  kind: PricingKind;
  name: string;
  /** Subscriptions only. */
  interval: BillingInterval | null;
  /** Smallest currency unit: paise for INR, cents for USD. */
  priceMinor: number;
  currency: string;
  dodoProductId: string;
  googlePlayProductId: string | null;
  /** False = no longer sold, but still recognised for existing subscribers and payments. */
  active: boolean;
  sortOrder: number;
  badge: string | null;
};

/** null = unlimited. */
export type PlanLimits = { free: { folders: number | null }; pro: { folders: number | null } };

export type PricingCatalog = {
  items: PricingItem[];
  limits: PlanLimits;
  /** "table" once supabase/pricing.sql has run; "env" is the pre-migration fallback. */
  source: "table" | "env";
};

export const DEFAULT_LIMITS: PlanLimits = { free: { folders: 3 }, pro: { folders: null } };

/** Token pack credit is derived from a USD price (creditForPriceCents), so packs must be priced in USD. */
const PACK_CURRENCY = "USD";

/** Rows from public.pricing_items → items. Bad rows are skipped and reported, never half-used. */
export function parsePricingRows(rows: unknown): { items: PricingItem[]; problems: string[] } {
  const items: PricingItem[] = [];
  const problems: string[] = [];
  const seenIds = new Set<string>();
  const seenProducts = new Set<string>();
  for (const raw of Array.isArray(rows) ? rows : []) {
    const row = (raw ?? {}) as Record<string, unknown>;
    const id = String(row.id ?? "").trim();
    const label = id || "(no id)";
    const kind = row.kind === "subscription" || row.kind === "token_pack" ? row.kind : null;
    const interval = row.billing_interval === "month" || row.billing_interval === "year" ? row.billing_interval : null;
    const priceMinor = Number(row.price_minor);
    const currency = String(row.currency ?? "").trim().toUpperCase();
    const dodoProductId = String(row.dodo_product_id ?? "").trim();
    const problem =
      !id ? "missing id"
      : !kind ? `unknown kind ${String(row.kind)}`
      : kind === "subscription" && !interval ? "a subscription needs billing_interval month or year"
      : kind === "token_pack" && row.billing_interval != null ? "a token pack can't have a billing_interval"
      : !Number.isInteger(priceMinor) || priceMinor <= 0 ? "price_minor must be a whole number above 0"
      : !/^[A-Z]{3}$/.test(currency) ? "currency must be a 3-letter code like INR or USD"
      : kind === "token_pack" && currency !== PACK_CURRENCY ? `token packs must be priced in ${PACK_CURRENCY}`
      : kind === "token_pack" && priceMinor < 100 ? "token packs must cost at least 100 cents"
      : !dodoProductId ? "missing dodo_product_id"
      : seenIds.has(id) ? "duplicate id"
      : seenProducts.has(dodoProductId) ? "dodo_product_id is used by another row"
      : null;
    if (problem) {
      problems.push(`${label}: ${problem}`);
      continue;
    }
    seenIds.add(id);
    seenProducts.add(dodoProductId);
    const name = String(row.name ?? "").trim();
    const badge = typeof row.badge === "string" && row.badge.trim() ? row.badge.trim() : null;
    const google = typeof row.google_play_product_id === "string" && row.google_play_product_id.trim() ? row.google_play_product_id.trim() : null;
    items.push({
      id,
      kind: kind!,
      name: name || (kind === "subscription" ? "Reweave Pro" : id),
      interval: kind === "subscription" ? interval : null,
      priceMinor,
      currency,
      dodoProductId,
      googlePlayProductId: google,
      active: row.active !== false,
      sortOrder: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
      badge,
    });
  }
  items.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  return { items, problems };
}

/** Rows from public.plan_limits → limits; anything missing keeps the default. */
export function parseLimitRows(rows: unknown): PlanLimits {
  const limits: PlanLimits = structuredClone(DEFAULT_LIMITS);
  for (const raw of Array.isArray(rows) ? rows : []) {
    const row = (raw ?? {}) as Record<string, unknown>;
    if (row.tier !== "free" && row.tier !== "pro") continue;
    const value = row.folder_limit;
    if (value === null) limits[row.tier].folders = null;
    else if (Number.isInteger(Number(value)) && Number(value) >= 0) limits[row.tier].folders = Number(value);
  }
  return limits;
}

/**
 * Before supabase/pricing.sql runs: the same catalog from the old settings
 * (PRO_PRICE_MINOR, DODO_PRO_PRODUCT_ID, WALLET_PACKS). Deprecated; kept so a
 * deploy never depends on the SQL having run first.
 */
export function catalogFromEnv(env: NodeJS.ProcessEnv = process.env): PricingCatalog {
  const items: PricingItem[] = [];
  const proProduct = env.DODO_PRO_PRODUCT_ID?.trim();
  const proPrice = Number(env.PRO_PRICE_MINOR ?? 59_900);
  if (proProduct) {
    items.push({
      id: "pro_monthly",
      kind: "subscription",
      name: "Reweave Pro",
      interval: "month",
      priceMinor: Number.isInteger(proPrice) && proPrice > 0 ? proPrice : 59_900,
      currency: "INR",
      dodoProductId: proProduct,
      googlePlayProductId: null,
      active: true,
      sortOrder: 0,
      badge: null,
    });
  }
  parseWalletPacks(env.WALLET_PACKS).forEach((pack, index) => {
    items.push({
      id: pack.id,
      kind: "token_pack",
      name: pack.id,
      interval: null,
      priceMinor: pack.priceCents,
      currency: PACK_CURRENCY,
      dodoProductId: pack.productId,
      googlePlayProductId: null,
      active: true,
      sortOrder: 100 + index,
      badge: null,
    });
  });
  return { items, limits: structuredClone(DEFAULT_LIMITS), source: "env" };
}

/** Active subscription plans, in display order (the first is the default). */
export function subscriptionPlans(catalog: PricingCatalog): PricingItem[] {
  return catalog.items.filter((item) => item.kind === "subscription" && item.active);
}

/** Any subscription row (active or retired) for a Dodo product, so retired plans keep renewing. */
export function subscriptionForProduct(catalog: PricingCatalog, productId: string): PricingItem | undefined {
  return catalog.items.find((item) => item.kind === "subscription" && item.dodoProductId === productId);
}

function toPack(item: PricingItem): WalletPack {
  return { id: item.id, productId: item.dodoProductId, priceCents: item.priceMinor, creditMicros: creditForPriceCents(item.priceMinor) };
}

/** Token packs on sale now, in display order. */
export function tokenPacks(catalog: PricingCatalog): WalletPack[] {
  return catalog.items.filter((item) => item.kind === "token_pack" && item.active).map(toPack);
}

/**
 * Any token pack by id, including retired ones (a payment for it may still
 * arrive). Accepts the old WALLET_PACKS ids ("starter") for table ids like
 * "tokens_starter", so payments started before the switch still credit.
 */
export function findTokenPack(catalog: PricingCatalog, id: string): WalletPack | undefined {
  const packs = catalog.items.filter((item) => item.kind === "token_pack");
  const item = packs.find((pack) => pack.id === id) ?? packs.find((pack) => pack.id === `tokens_${id}`);
  return item ? toPack(item) : undefined;
}

const SYMBOLS: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£" };

/** "₹599/month", "₹5,999/year", "$6". */
export function priceLabel(item: Pick<PricingItem, "priceMinor" | "currency" | "interval">): string {
  const amount = item.priceMinor / 100;
  const digits = Number.isInteger(amount) ? 0 : 2;
  const locale = item.currency === "INR" ? "en-IN" : "en-US";
  const number = amount.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const symbol = SYMBOLS[item.currency];
  const money = symbol ? `${symbol}${number}` : `${number} ${item.currency}`;
  return item.interval ? `${money}/${item.interval}` : money;
}

/** Why a Dodo product can't be sold as this item, or null when it matches. */
export function productMismatch(
  item: Pick<PricingItem, "kind" | "priceMinor" | "currency">,
  price: { amountCents: number; currency: string; type: string },
): string | null {
  const expectedType = item.kind === "subscription" ? "recurring_price" : "one_time_price";
  if (price.type && price.type !== expectedType) return `product is ${price.type}, expected ${expectedType}`;
  if (price.currency !== item.currency) return `product currency is ${price.currency || "unknown"}, expected ${item.currency}`;
  if (price.amountCents !== item.priceMinor) return `product price is ${price.amountCents} but the pricing table says ${item.priceMinor}`;
  return null;
}
