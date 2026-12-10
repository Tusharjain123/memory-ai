import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { AuthUser } from "../auth/supabase-jwt.js";
import {
  changePlan,
  createCheckoutSession,
  createCustomer,
  customerPortalLink,
  getProductPrice,
  paymentsConfigured,
} from "../payments/dodo.client.js";
import { PricingService } from "../pricing/pricing.service.js";
import {
  priceLabel,
  productMismatch,
  subscriptionForProduct,
  subscriptionPlans,
  trialPlan,
  type PlanLimits,
  type PricingItem,
} from "../pricing/pricing.js";
import { decideSubscription, isStale, planFrom, type DodoSubscriptionData, type PlanView, type SubscriptionRow } from "./plan.js";
import { PRO_FEATURES, entitlementsFor, fullPro, hasFeature, type Entitlements, type ProFeature } from "./entitlements.js";
import { SubscriptionStore } from "./subscription.store.js";
import { overLimit, usageWindow, type UsageLimits, type UsageMetric, type UsageReport } from "./usage.js";
import { MemoryUsageStore, UsageStore } from "./usage.store.js";

/** 403 with a stable code the apps turn into the "Upgrade to Pro" sheet. */
export class ProRequiredException extends HttpException {
  constructor(feature: string) {
    super(
      { statusCode: HttpStatus.FORBIDDEN, code: "pro_required", feature, message: "This is part of Reweave Pro" },
      HttpStatus.FORBIDDEN,
    );
  }
}

/** The no-card trial as the apps show it. */
export type TrialOffer = {
  /** pricing_items.id, so the apps can tell an ended trial from an ended paid plan. */
  id: string;
  /** The user may start it now (Free, never had one). */
  available: boolean;
  days: number;
  features: ProFeature[];
  folderLimit: number | null;
  mcpConnectionLimit: number | null;
  usageLimits: UsageLimits;
};

const DAY_MS = 24 * 60 * 60_000;

/** Which cap was hit. */
export type LimitMetric = "mcp_connections" | "bot_meetings";

/** 403 with a stable code the apps turn into a "you've reached your plan's limit" sheet. */
export class LimitReachedException extends HttpException {
  constructor(metric: LimitMetric, used: number, limit: number) {
    super(
      { statusCode: HttpStatus.FORBIDDEN, code: "limit_reached", metric, used, limit, message: "You've reached your plan's limit" },
      HttpStatus.FORBIDDEN,
    );
  }
}

const CACHE_MS = 30_000;
const PRICE_CHECK_TTL_MS = 5 * 60_000;

/** PRO_GATES=off lets every account use Pro features (local development without a subscription). */
export function proGatesEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PRO_GATES?.trim().toLowerCase() !== "off";
}

/** A Pro plan as the apps show it. */
export type PlanOption = {
  id: string;
  name: string;
  interval: "month" | "year";
  priceMinor: number;
  currency: string;
  priceLabel: string;
  badge: string | null;
  /** What this plan offers, so the apps can compare plans and upsell the right one. */
  features: ProFeature[];
  folderLimit: number | null;
  mcpConnectionLimit: number | null;
};

function planOption(item: PricingItem): PlanOption {
  return {
    id: item.id,
    name: item.name,
    interval: item.interval ?? "month",
    priceMinor: item.priceMinor,
    currency: item.currency,
    priceLabel: priceLabel(item),
    badge: item.badge,
    features: [...item.features],
    folderLimit: item.folderLimit,
    mcpConnectionLimit: item.mcpConnectionLimit,
  };
}

/** A plan with every paid feature: what older apps mean by "Pro". */
function offersEverything(option: PlanOption): boolean {
  return PRO_FEATURES.every((feature) => option.features.includes(feature));
}

@Injectable()
export class PlanService {
  private readonly logger = new Logger(PlanService.name);
  private readonly cache = new Map<string, { plan: PlanView; provider: SubscriptionRow["provider"] | null; at: number }>();
  /** Dodo product checks by pricing row + price, so an edited price is re-checked. */
  private readonly priceChecked = new Map<string, number>();

  private readonly usageStore: UsageStore;

  constructor(
    private readonly store: SubscriptionStore,
    private readonly pricing: PricingService,
    // The module provides the Supabase store; tests may leave it out.
    @Optional() usageStore?: UsageStore,
  ) {
    this.usageStore = usageStore ?? new MemoryUsageStore();
  }

  /** The user's plan. A store failure reads as Free (never grants Pro by accident). */
  async getPlan(userId: string): Promise<PlanView> {
    return (await this.current(userId)).plan;
  }

  /** The plan plus who provides it (a trial is "trial"). */
  private async current(userId: string): Promise<{ plan: PlanView; provider: SubscriptionRow["provider"] | null }> {
    const hit = this.cache.get(userId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit;
    try {
      const row = await this.store.get(userId);
      const entry = { plan: planFrom(row), provider: row?.provider ?? null, at: Date.now() };
      this.cache.set(userId, entry);
      return entry;
    } catch (error) {
      this.logger.warn(`Plan lookup failed; treating as Free: ${error instanceof Error ? error.message : error}`);
      return { plan: planFrom(null), provider: null };
    }
  }

  /** On any paid plan. Feature checks should use can(). */
  async isPro(userId: string): Promise<boolean> {
    if (!proGatesEnabled()) return true;
    return (await this.getPlan(userId)).tier === "pro";
  }

  /** What the user's plan allows right now. With gates off, everything. */
  async entitlements(userId: string): Promise<Entitlements> {
    const [plan, catalog] = await Promise.all([this.getPlan(userId), this.pricing.catalog()]);
    if (!proGatesEnabled()) return { ...fullPro(catalog.limits), folderLimit: null };
    return entitlementsFor(plan, catalog);
  }

  /** True when the user's plan includes this paid feature. */
  async can(userId: string, feature: ProFeature): Promise<boolean> {
    return hasFeature(await this.entitlements(userId), feature);
  }

  async requirePro(userId: string, feature: ProFeature): Promise<void> {
    if (!(await this.can(userId, feature))) throw new ProRequiredException(feature);
  }

  /** Used vs allowed for each limited metric in the current window. Unlimited metrics are left out. */
  async usage(userId: string): Promise<UsageReport> {
    const [{ plan }, catalog, entitlements] = await Promise.all([this.current(userId), this.pricing.catalog(), this.entitlements(userId)]);
    const item = plan.planId ? catalog.items.find((row) => row.id === plan.planId) : undefined;
    const window = usageWindow(plan, item, new Date());
    const report: UsageReport = {};
    for (const [metric, limit] of Object.entries(entitlements.usageLimits) as Array<[UsageMetric, number]>) {
      report[metric] = { used: await this.usageStore.sum(userId, metric, window.start, window.end), limit };
    }
    return report;
  }

  /** Throws LimitReachedException when adding this much would pass the plan's limit. */
  async assertUsage(userId: string, metric: UsageMetric, adding: number): Promise<void> {
    const entry = (await this.usage(userId))[metric];
    if (entry && overLimit(entry.used, adding, entry.limit)) throw new LimitReachedException(metric, entry.used, entry.limit);
  }

  /** Counts usage once per key. Never throws: a failed count must not break what was counted. */
  async recordUsage(userId: string, metric: UsageMetric, amount: number, key: string): Promise<void> {
    try {
      await this.usageStore.record({ key, userId, metric, amount });
    } catch (error) {
      this.logger.error(`Could not count ${metric} for ${userId} (${key}): ${error instanceof Error ? error.message : error}`);
    }
  }

  /** What the apps show on the plan screen and use to decide which gates apply. */
  async summary(userId: string): Promise<PlanView & {
    /** Plans with every feature only: older apps label options just "Monthly"/"Yearly" and call them all "Pro". */
    plans: PlanOption[];
    /** Every plan on sale, with what each includes. Newer apps read this. */
    planOptions: PlanOption[];
    limits: PlanLimits;
    /** What this user's plan allows now. Newer apps gate on this; older ones use tier + limits. */
    entitlements: Entitlements;
    /** The no-card trial on offer, or null when there is none. */
    trial: TrialOffer | null;
    /** Pro right now because of the trial (it ends at endsAt). */
    onTrial: boolean;
    /** Used vs allowed for limited metrics in the current window. */
    usage: UsageReport;
    /** The default plan's price, for apps that only know one plan. */
    priceLabel: string | null;
    available: boolean;
  }> {
    const [{ plan, provider }, catalog] = await Promise.all([this.current(userId), this.pricing.catalog()]);
    const planOptions = subscriptionPlans(catalog).map(planOption);
    const plans = planOptions.filter(offersEverything);
    const offer = trialPlan(catalog);
    const trial: TrialOffer | null = offer
      ? {
          id: offer.id,
          available: plan.tier === "free" && !(await this.store.hasClaimedTrial(userId).catch(() => true)),
          days: offer.durationDays ?? 0,
          features: [...offer.features],
          folderLimit: offer.folderLimit,
          mcpConnectionLimit: offer.mcpConnectionLimit,
          usageLimits: { ...offer.usageLimits },
        }
      : null;
    const usage = await this.usage(userId).catch((error: unknown) => {
      this.logger.warn(`Usage lookup failed: ${error instanceof Error ? error.message : error}`);
      return {} as UsageReport;
    });
    const entitlements = proGatesEnabled() ? entitlementsFor(plan, catalog) : { ...fullPro(catalog.limits), folderLimit: null };
    const tier = proGatesEnabled() ? plan.tier : ("pro" as const);
    return {
      ...plan,
      // Local development with gates off behaves like Pro everywhere.
      tier,
      plans,
      planOptions,
      // Older apps check folders against limits[tier]; give Pro users their own plan's cap there.
      limits: tier === "pro" ? { ...catalog.limits, pro: { folders: entitlements.folderLimit } } : catalog.limits,
      entitlements,
      trial,
      usage,
      onTrial: plan.tier === "pro" && provider === "trial",
      priceLabel: (plans[0] ?? planOptions[0])?.priceLabel ?? null,
      available: paymentsConfigured() && planOptions.length > 0,
    };
  }

  /**
   * Checkout for one Pro plan (planId), or the default plan when none is given.
   * A paying subscriber who picks a different plan is switched in place
   * (switched: true, no checkout page).
   */
  async startCheckout(
    user: AuthUser,
    returnUrl: string,
    planId?: string,
  ): Promise<{ checkoutUrl: string; sessionId: string } | { checkoutUrl: null; sessionId: null; switched: true }> {
    const plans = subscriptionPlans(await this.pricing.catalog());
    // Older apps send no planId: they mean the full Pro plan.
    const item = planId
      ? plans.find((plan) => plan.id === planId)
      : plans.find((plan) => PRO_FEATURES.every((feature) => plan.features.includes(feature))) ?? plans[0];
    if (planId && !item) throw new BadRequestException("That plan isn't available");
    if (!item || !paymentsConfigured()) throw new ServiceUnavailableException("Pro isn't available yet");
    if (!user.email) throw new BadRequestException("Your account needs an email address to pay");
    const { plan: current, provider } = await this.current(user.id);
    // Someone on the trial buys like anyone on Free; the paid subscription replaces the trial.
    if (current.tier === "pro" && provider !== "trial") {
      if (current.planId === item.id || !planId) throw new ConflictException("You're already on this plan");
      // Older subscriptions don't record their plan, so a "switch" could be to the plan they already have.
      if (!current.planId) throw new ConflictException("Change your plan from Manage subscription");
      const row = await this.store.get(user.id);
      // A cancellation is scheduled: switching would charge now for a plan that still ends.
      if (row?.cancelAtPeriodEnd) throw new ConflictException("Your plan ends soon. You can pick a new plan once it ends.");
      if (row?.provider === "dodo" && row.status === "active") {
        await this.assertProduct(item);
        await changePlan(row.providerSubscriptionId, item.dodoProductId);
        this.cache.delete(user.id);
        return { checkoutUrl: null, sessionId: null, switched: true };
      }
      if (row?.status === "on_hold") throw new ConflictException("Update your payment method before changing plans");
      // Cancelled but still paid up: a second subscription now would let the old one's
      // later "expired" webhook overwrite the new plan. Switch once the current one ends.
      if (row?.provider === "dodo") throw new ConflictException("Your plan ends soon. You can pick a new plan once it ends.");
    }
    await this.assertProduct(item);
    const customerId = await this.customerFor(user);
    return createCheckoutSession({
      productId: item.dodoProductId,
      email: user.email,
      customerId,
      returnUrl,
      metadata: { user_id: user.id, kind: "pro", plan_id: item.id },
    });
  }

  /**
   * Starts the no-card trial: Pro on the trial plan's terms for its duration,
   * once per account, only from Free. It is stored as a subscription that
   * never renews, so it ends on its own and any paid plan replaces it.
   */
  async startTrial(user: AuthUser): Promise<PlanView> {
    const offer = trialPlan(await this.pricing.catalog());
    if (!offer?.durationDays) throw new ServiceUnavailableException("There's no free trial right now");
    if ((await this.getPlan(user.id)).tier === "pro") {
      throw new ConflictException({ code: "already_pro", message: "You're already on Pro" });
    }
    if (!(await this.store.claimTrial(user.id, offer.id))) {
      throw new ConflictException({ code: "trial_used", message: "You've already used your free trial" });
    }
    const now = new Date();
    try {
      await this.store.upsert({
        userId: user.id,
        status: "cancelled",
        provider: "trial",
        providerSubscriptionId: `trial_${user.id}`,
        currentPeriodEnd: new Date(now.getTime() + offer.durationDays * DAY_MS).toISOString(),
        cancelAtPeriodEnd: true,
        // Now, so a late webhook about an older subscription can't end the trial.
        eventAt: now.toISOString(),
        pricingItemId: offer.id,
      });
    } catch (error) {
      await this.store.releaseTrial(user.id).catch(() => undefined);
      throw error;
    }
    this.cache.delete(user.id);
    this.logger.log(`Trial ${offer.id} started for ${user.id}`);
    return this.getPlan(user.id);
  }

  /** Dodo's billing portal: cancel, change card, invoices. */
  async manageLink(user: AuthUser, returnUrl: string | null): Promise<{ url: string }> {
    const customerId = await this.store.getCustomerId(user.id);
    if (!customerId) throw new BadRequestException("There's no subscription to manage yet");
    return { url: await customerPortalLink(customerId, returnUrl) };
  }

  /** Verified subscription.* webhook. Safe to receive more than once and out of order. */
  async handleSubscriptionEvent(event: { type?: string; timestamp?: string; data?: DodoSubscriptionData }): Promise<void> {
    const catalog = await this.pricing.catalog();
    const hasPlans = catalog.items.some((item) => item.kind === "subscription");
    const decision = decideSubscription(event, hasPlans ? (productId) => subscriptionForProduct(catalog, productId) : undefined);
    if (decision.action === "ignore") {
      this.logger.warn(`Ignored ${event.type ?? "event"}: ${decision.reason}`);
      return;
    }
    const userId = decision.userId ?? (decision.customerId ? await this.store.userForCustomer(decision.customerId) : null);
    if (!userId) {
      // Throwing makes Dodo retry; the customer row may not be visible yet.
      throw new Error(`No user for subscription ${decision.row.providerSubscriptionId}`);
    }
    const existing = await this.store.get(userId);
    if (existing?.provider === "trial") {
      // The trial row is ours, not Dodo's, so timestamps can't order them. A paid
      // subscription always replaces the trial (even if its webhook arrives after the
      // trial started); news about some other, older subscription never ends it.
      const paying = decision.row.status === "active" || decision.row.status === "on_hold";
      if (!paying) {
        this.logger.log(`Ignored ${event.type} for ${decision.row.providerSubscriptionId}: ${userId} is on the trial`);
        return;
      }
    } else if (isStale(existing, decision.row.eventAt)) {
      this.logger.log(`Skipped an older ${event.type} for ${userId}`);
      return;
    }
    // Before pricing.sql runs the subscriptions table has no pricing_item_id column; leave it out.
    const { pricingItemId, ...rest } = decision.row;
    await this.store.upsert({ userId, ...rest, ...(catalog.source === "table" ? { pricingItemId: pricingItemId ?? null } : {}) });
    if (decision.customerId && !(await this.store.getCustomerId(userId))) {
      await this.store.setCustomerId(userId, decision.customerId);
    }
    this.cache.delete(userId);
    this.logger.log(`Subscription ${decision.row.providerSubscriptionId}: ${decision.row.status} for ${userId}`);
  }

  private async customerFor(user: AuthUser): Promise<string> {
    const existing = await this.store.getCustomerId(user.id);
    if (existing) return existing;
    const created = await createCustomer({ email: user.email! });
    await this.store.setCustomerId(user.id, created);
    return created;
  }

  /** Never take a payment the webhook can't turn into Pro: the Dodo product must match the pricing row. */
  private async assertProduct(item: PricingItem): Promise<void> {
    const key = `${item.id}:${item.dodoProductId}:${item.priceMinor}:${item.currency}`;
    const checkedAt = this.priceChecked.get(key);
    if (checkedAt && Date.now() - checkedAt < PRICE_CHECK_TTL_MS) return;
    const mismatch = productMismatch(item, await getProductPrice(item.dodoProductId));
    if (mismatch) {
      this.logger.error(`Pro plan "${item.id}" is misconfigured: ${mismatch}`);
      throw new ServiceUnavailableException("Pro isn't available right now. Please try again later.");
    }
    this.priceChecked.set(key, Date.now());
  }
}
