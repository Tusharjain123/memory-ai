import { Module } from "@nestjs/common";
import { PlanModule } from "../plan/plan.module.js";
import { CloudDataService } from "./cloud-data.service.js";
import { MeController } from "./me.controller.js";
import { WalletService } from "./wallet.service.js";

@Module({
  imports: [PlanModule],
  controllers: [MeController],
  providers: [WalletService, CloudDataService],
  exports: [WalletService],
})
export class WalletModule {}
