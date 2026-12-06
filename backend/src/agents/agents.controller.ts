import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from "@nestjs/common";
import { CurrentUser, RequireUser } from "../auth/auth.decorators.js";
import type { AuthUser } from "../auth/supabase-jwt.js";
import { AgentsService } from "./agents.service.js";

/** Settings → Connected agents. Signed-in app users manage their MCP connections. */
@Controller("v1/me/agents")
@RequireUser()
export class AgentsController {
  constructor(private readonly agents: AgentsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.agents.list(user.id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.agents.create(user.id, body);
  }

  @Patch(":id")
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.agents.update(user.id, id, body);
  }

  @Delete(":id")
  @HttpCode(204)
  async revoke(@CurrentUser() user: AuthUser, @Param("id") id: string): Promise<void> {
    await this.agents.revoke(user.id, id);
  }
}
