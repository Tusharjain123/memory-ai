import { Injectable, Logger } from "@nestjs/common";
import { supabaseConfig, supabaseHeaders } from "../supabase/supabase-rest.js";
import { catalogFromEnv, parseLimitRows, parsePricingRows, type PricingCatalog } from "./pricing.js";

/** Raw rows from public.pricing_items and public.plan_limits. */
export abstract class PricingStore {
  abstract load(): Promise<{ items: unknown[]; limits: unknown[] }>;
}

const TIMEOUT_MS = 10_000;

/** Reads the pricing tables with the backend's secret key (see supabase/pricing.sql). */
@Injectable()
export class SupabasePricingStore extends PricingStore {
  private async rows(path: string): Promise<unknown[]> {
    const { url, secret } = supabaseConfig("read pricing");
    const response = await fetch(`${url}/rest/v1/${path}`, { headers: supabaseHeaders(secret), signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`${path.split("?")[0]} read failed (${response.status})`);
    const data = (await response.json()) as unknown;
    return Array.isArray(data) ? data : [];
  }

  async load(): Promise<{ items: unknown[]; limits: unknown[] }> {
    const [items, limits] = await Promise.all([this.rows("pricing_items?select=*"), this.rows("plan_limits?select=*")]);
    return { items, limits };
  }
}

/** For tests and local runs without Supabase. */
export class MemoryPricingStore extends PricingStore {
  items: unknown[] = [];
  limits: unknown[] = [];
  fail: Error | null = null;
  async load(): Promise<{ items: unknown[]; limits: unknown[] }> {
    if (this.fail) throw this.fail;
    return { items: this.items, limits: this.limits };
  }
}

/** How long an edit in the Supabase table editor takes to reach the apps. */
export const PRICING_CACHE_MS = 60_000;

/**
 * The catalog of what Reweave sells, from Supabase, cached for a minute.
 * If the tables can't be read it keeps the last good catalog, and before
 * supabase/pricing.sql has run it falls back to the old env settings.
 */
@Injectable()
export class PricingService {
  private readonly logger = new Logger(PricingService.name);
  private cached: { catalog: PricingCatalog; at: number } | null = null;
  private lastGood: PricingCatalog | null = null;
  private inflight: Promise<PricingCatalog> | null = null;
  /** Clock, swappable in tests. */
  now: () => number = Date.now;

  constructor(private readonly store: PricingStore) {}

  async catalog(): Promise<PricingCatalog> {
    if (this.cached && this.now() - this.cached.at < PRICING_CACHE_MS) return this.cached.catalog;
    this.inflight ??= this.refresh().finally(() => { this.inflight = null; });
    return this.inflight;
  }

  private async refresh(): Promise<PricingCatalog> {
    let catalog: PricingCatalog;
    try {
      const raw = await this.store.load();
      const { items, problems } = parsePricingRows(raw.items);
      for (const problem of problems) this.logger.warn(`Skipped pricing row ${problem}`);
      if (items.length) {
        catalog = { items, limits: parseLimitRows(raw.limits), source: "table" };
        this.lastGood = catalog;
      } else {
        this.logger.warn("The pricing table has no usable rows; using the old env settings");
        catalog = this.lastGood ?? catalogFromEnv();
      }
    } catch (error) {
      if (!this.lastGood) this.logger.warn(`Pricing table unavailable (${error instanceof Error ? error.message : error}); using the old env settings`);
      catalog = this.lastGood ?? catalogFromEnv();
    }
    this.cached = { catalog, at: this.now() };
    return catalog;
  }
}
