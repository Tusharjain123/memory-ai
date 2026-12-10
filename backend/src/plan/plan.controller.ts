import { Body, Controller, Get, HttpCode, Post, Res } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { CurrentUser, RequireUser } from "../auth/auth.decorators.js";
import type { AuthUser } from "../auth/supabase-jwt.js";
import { brandedPage } from "../common/branded-page.js";
import { PlanService } from "./plan.service.js";


/** Phone: the in-app browser tab closes on this link and hands control back to the app. */
const APP_PLAN_RETURN = "reweave://plan";

/** Desktop pays in the system browser, which can't open the app; it lands on a page instead. */
function pageReturnUrl(): string {
  // Override when this server isn't publicly reachable (local development).
  const explicit = process.env.PLAN_RETURN_PAGE_URL?.trim();
  if (explicit) return explicit;
  const base = (process.env.PUBLIC_API_URL?.trim() || "http://127.0.0.1:3000").replace(/\/+$/, "");
  return `${base}/v1/plan/return`;
}

function returnUrlFor(body: unknown): string {
  const returnTo = typeof body === "object" && body !== null && "returnTo" in body ? String(body.returnTo) : "app";
  return returnTo === "page" ? pageReturnUrl() : APP_PLAN_RETURN;
}

@Controller("v1/plan")
export class PlanController {
  constructor(private readonly plans: PlanService) {}

  @Get()
  @RequireUser()
  plan(@CurrentUser() user: AuthUser) {
    return this.plans.summary(user.id);
  }

  @Post("checkout")
  @RequireUser()
  @HttpCode(200)
  checkout(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const planId = typeof body === "object" && body !== null && "planId" in body && typeof body.planId === "string" ? body.planId : undefined;
    return this.plans.startCheckout(user, returnUrlFor(body), planId);
  }

  /** Starts the no-card trial (once per account). */
  @Post("trial")
  @RequireUser()
  @HttpCode(200)
  trial(@CurrentUser() user: AuthUser) {
    return this.plans.startTrial(user);
  }

  @Post("manage")
  @RequireUser()
  @HttpCode(200)
  manage(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.plans.manageLink(user, returnUrlFor(body));
  }

  /** Where the desktop's browser lands after paying. The app notices Pro on its own. */
  @Get("return")
  returned(@Res() reply: FastifyReply): void {
    void reply.type("text/html").send(
      brandedPage({
        tone: "ok",
        title: "Welcome to Reweave Pro",
        body: "Head back to Reweave. It updates on its own, and you can close this tab.",
      }),
    );
  }
}
