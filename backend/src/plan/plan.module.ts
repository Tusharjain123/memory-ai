import { Module } from "@nestjs/common";
import { PricingService, PricingStore, SupabasePricingStore } from "../pricing/pricing.service.js";
import { PlanController } from "./plan.controller.js";
import { PlanService } from "./plan.service.js";
import { SubscriptionStore, SupabaseSubscriptionStore } from "./subscription.store.js";
import { SupabaseUsageStore, UsageStore } from "./usage.store.js";

@Module({
  controllers: [PlanController],
  providers: [
    PlanService,
    PricingService,
    { provide: SubscriptionStore, useClass: SupabaseSubscriptionStore },
    { provide: PricingStore, useClass: SupabasePricingStore },
    { provide: UsageStore, useClass: SupabaseUsageStore },
  ],
  exports: [PlanService, PricingService],
})
export class PlanModule {}
