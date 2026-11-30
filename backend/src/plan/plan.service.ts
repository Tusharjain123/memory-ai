import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { AuthUser } from "../auth/supabase-jwt.js";
import {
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
  type PlanLimits,
  type PricingItem,
} from "../pricing/pricing.js";
import { decideSubscription, isStale, planFrom, type DodoSubscriptionData, type PlanView } from "./plan.js";
import { SubscriptionStore } from "./subscription.store.js";

/** 403 with a stable code the apps turn into the "Upgrade to Pro" sheet. */
export class ProRequiredException extends HttpException {
  constructor(feature: string) {
    super(
      { statusCode: HttpStatus.FORBIDDEN, code: "pro_required", feature, message: "This is part of Reweave Pro" },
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
  };
}

@Injectable()
export class PlanService {
  private readonly logger = new Logger(PlanService.name);
  private readonly cache = new Map<string, { plan: PlanView; at: number }>();
  /** Dodo product checks by pricing row + price, so an edited price is re-checked. */
  private readonly priceChecked = new Map<string, number>();

  constructor(
    private readonly store: SubscriptionStore,
    private readonly pricing: PricingService,
  ) {}

  /** The user's plan. A store failure reads as Free (never grants Pro by accident). */
  async getPlan(userId: string): Promise<PlanView> {
    const hit = this.cache.get(userId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.plan;
    try {
      const plan = planFrom(await this.store.get(userId));
      this.cache.set(userId, { plan, at: Date.now() });
      return plan;
    } catch (error) {
      this.logger.warn(`Plan lookup failed; treating as Free: ${error instanceof Error ? error.message : error}`);
      return planFrom(null);
    }
  }

  async isPro(userId: string): Promise<boolean> {
    if (!proGatesEnabled()) return true;
    return (await this.getPlan(userId)).tier === "pro";
  }

  async requirePro(userId: string, feature: string): Promise<void> {
    if (!(await this.isPro(userId))) throw new ProRequiredException(feature);
  }

  /** What the apps show on the plan screen and use to decide which gates apply. */
  async summary(userId: string): Promise<PlanView & {
    plans: PlanOption[];
    limits: PlanLimits;
    /** The default plan's price, for apps that only know one plan. */
    priceLabel: string | null;
    available: boolean;
  }> {
    const [plan, catalog] = await Promise.all([this.getPlan(userId), this.pricing.catalog()]);
    const plans = subscriptionPlans(catalog).map(planOption);
    return {
      ...plan,
      // Local development with gates off behaves like Pro everywhere.
      tier: proGatesEnabled() ? plan.tier : ("pro" as const),
      plans,
      limits: catalog.limits,
      priceLabel: plans[0]?.priceLabel ?? null,
      available: paymentsConfigured() && plans.length > 0,
    };
  }

  /** Checkout for one Pro plan (planId), or the default plan when none is given. */
  async startCheckout(user: AuthUser, returnUrl: string, planId?: string): Promise<{ checkoutUrl: string; sessionId: string }> {
    const plans = subscriptionPlans(await this.pricing.catalog());
    const item = planId ? plans.find((plan) => plan.id === planId) : plans[0];
    if (planId && !item) throw new BadRequestException("That plan isn't available");
    if (!item || !paymentsConfigured()) throw new ServiceUnavailableException("Pro isn't available yet");
    if (!user.email) throw new BadRequestException("Your account needs an email address to pay");
    if ((await this.getPlan(user.id)).tier === "pro") throw new ConflictException("You're already on Pro");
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
    if (isStale(existing, decision.row.eventAt)) {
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
