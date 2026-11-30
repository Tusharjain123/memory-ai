import { Module } from "@nestjs/common";
import { NotificationsController } from "./notifications.controller.js";
import { PushNotifier } from "./push-notifier.service.js";
import { PushTokenStore, SupabasePushTokenStore } from "./push-token.store.js";

@Module({
  controllers: [NotificationsController],
  providers: [{ provide: PushTokenStore, useClass: SupabasePushTokenStore }, PushNotifier],
  exports: [PushNotifier],
})
export class NotificationsModule {}
