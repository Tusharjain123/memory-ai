import { Module } from "@nestjs/common";
import { PlanModule } from "../plan/plan.module.js";
import { PlanService } from "../plan/plan.service.js";
import { AgentConnectionStore, SupabaseAgentConnectionStore } from "./agent-connection.store.js";
import { AgentsController } from "./agents.controller.js";
import { AgentsService } from "./agents.service.js";
import { McpController } from "./mcp.controller.js";
import { McpServer } from "./mcp-server.js";
import { MemorySource, SupabaseMemorySource } from "./memory-source.js";

/** Connected agents: the /mcp endpoint and the app's routes to manage connections. */
@Module({
  imports: [PlanModule],
  controllers: [McpController, AgentsController],
  providers: [
    AgentsService,
    { provide: AgentConnectionStore, useClass: SupabaseAgentConnectionStore },
    { provide: MemorySource, useClass: SupabaseMemorySource },
    {
      provide: McpServer,
      inject: [AgentConnectionStore, MemorySource, PlanService],
      useFactory: (connections: AgentConnectionStore, memories: MemorySource, plans: PlanService) =>
        new McpServer(connections, memories, {
          cloudSyncEnabled: (userId) => memories.cloudSyncEnabled(userId),
          canUseAgents: (userId) => plans.can(userId, "agents"),
        }),
    },
  ],
})
export class AgentsModule {}
