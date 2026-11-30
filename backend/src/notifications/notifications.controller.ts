import { Body, Controller, Delete, HttpCode, Put } from "@nestjs/common";
import { z } from "zod";
import { CurrentUser, RequireUser } from "../auth/auth.decorators.js";
import type { AuthUser } from "../auth/supabase-jwt.js";
import { parse } from "../meetings/recording.controller.js";
import { PushTokenStore } from "./push-token.store.js";

/** Expo push tokens look like ExponentPushToken[xxxx] (or ExpoPushToken[xxxx]). */
const token = z.string().trim().regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,120}\]$/, "token must be an Expo push token");

const schemas = {
  register: z.object({
    token,
    platform: z.enum(["android", "ios"]),
    deviceId: z.string().trim().regex(/^[A-Za-z0-9_-]{8,100}$/).nullable().default(null),
    prefs: z.object({ memoryReady: z.boolean().default(true), reviewItems: z.boolean().default(true) }).default({}),
  }),
  remove: z.object({ token }),
};

/** This phone's push registration for the signed-in account. */
@Controller("v1/me/push-token")
@RequireUser()
export class NotificationsController {
  constructor(private readonly tokens: PushTokenStore) {}

  @Put()
  @HttpCode(204)
  async register(@CurrentUser() user: AuthUser, @Body() body: unknown): Promise<void> {
    const input = parse(schemas.register, body);
    await this.tokens.upsert({ userId: user.id, ...input });
  }

  @Delete()
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Body() body: unknown): Promise<void> {
    const { token: value } = parse(schemas.remove, body);
    await this.tokens.remove(user.id, value);
  }
}
