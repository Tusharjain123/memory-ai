import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { LimitReachedException, PlanService } from "../plan/plan.service.js";
import { AgentConnectionStore, type AgentConnection } from "./agent-connection.store.js";
import { newAgentToken } from "./agent-token.js";
import { MemorySource } from "./memory-source.js";

export const MAX_ACTIVE_CONNECTIONS = 10;
export const MAX_SHARED_MEETINGS = 200;

const meetingIds = z.array(z.string().trim().min(1).max(200)).max(MAX_SHARED_MEETINGS);

export const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  includeTranscripts: z.boolean().default(false),
  shareAll: z.boolean().default(false),
  meetingIds: meetingIds.default([]),
}).strict();

export const updateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  includeTranscripts: z.boolean().optional(),
  shareAll: z.boolean().optional(),
  meetingIds: meetingIds.optional(),
}).strict();

export type AgentConnectionView = Omit<AgentConnection, "userId"> & { meetingIds: string[] };

export function parseBody<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new BadRequestException(`${issue?.path.join(".") || "body"}: ${issue?.message ?? "invalid"}`);
  }
  return parsed.data;
}

/** Public URL agents connect to. */
export function mcpUrl(env: NodeJS.ProcessEnv = process.env): string {
  const base = (env.PUBLIC_API_URL?.trim() || "http://127.0.0.1:3000").replace(/\/+$/, "");
  return `${base}/mcp`;
}

@Injectable()
export class AgentsService {
  constructor(
    private readonly store: AgentConnectionStore,
    private readonly memories: MemorySource,
    private readonly plans: PlanService,
  ) {}

  private async view(connection: AgentConnection): Promise<AgentConnectionView> {
    const ids = connection.revokedAt || connection.shareAll ? [] : await this.store.sharedMeetingIds(connection.id);
    // Explicit fields: nothing else a store row carries (user id, token hash) reaches the app.
    return {
      id: connection.id,
      name: connection.name,
      tokenHint: connection.tokenHint,
      shareAll: connection.shareAll,
      includeTranscripts: connection.includeTranscripts,
      createdAt: connection.createdAt,
      lastUsedAt: connection.lastUsedAt,
      revokedAt: connection.revokedAt,
      meetingIds: ids,
    };
  }

  async list(userId: string) {
    const connections = await this.store.list(userId);
    return {
      mcpUrl: mcpUrl(),
      cloudSyncEnabled: await this.memories.cloudSyncEnabled(userId),
      connections: await Promise.all(connections.map((connection) => this.view(connection))),
    };
  }

  /** Returns the token once; only its hash is stored. */
  async create(userId: string, body: unknown) {
    const input = parseBody(createSchema, body);
    await this.plans.requirePro(userId, "agents");
    if (!(await this.memories.cloudSyncEnabled(userId))) {
      throw new ConflictException({ code: "cloud_sync_off", message: "Turn on Cloud Sync to connect an agent." });
    }
    const active = (await this.store.list(userId)).filter((connection) => !connection.revokedAt);
    // The plan's cap first (existing connections above a lowered cap keep working), then the server ceiling.
    const planCap = (await this.plans.entitlements(userId)).mcpConnectionLimit;
    if (planCap !== null && planCap < MAX_ACTIVE_CONNECTIONS && active.length >= planCap) {
      throw new LimitReachedException("mcp_connections", active.length, planCap);
    }
    if (active.length >= MAX_ACTIVE_CONNECTIONS) {
      throw new ConflictException({ code: "too_many_connections", message: `You can connect up to ${MAX_ACTIVE_CONNECTIONS} agents. Revoke one first.` });
    }
    const { token, hash, hint } = newAgentToken();
    const connection = await this.store.create({
      userId,
      name: input.name,
      tokenHash: hash,
      tokenHint: hint,
      shareAll: input.shareAll,
      includeTranscripts: input.includeTranscripts,
    });
    if (!input.shareAll && input.meetingIds.length > 0) {
      await this.store.replaceSharedMeetings(connection.id, [...new Set(input.meetingIds)]);
    }
    return { connection: await this.view(connection), token, mcpUrl: mcpUrl() };
  }

  async update(userId: string, id: string, body: unknown): Promise<AgentConnectionView> {
    const input = parseBody(updateSchema, body);
    const existing = await this.store.get(userId, id);
    if (!existing || existing.revokedAt) throw new NotFoundException("Connection not found");
    const { meetingIds: ids, ...patch } = input;
    const updated = Object.keys(patch).length > 0 ? await this.store.update(userId, id, patch) : existing;
    if (!updated) throw new NotFoundException("Connection not found");
    if (ids) await this.store.replaceSharedMeetings(id, [...new Set(ids)]);
    return this.view(updated);
  }

  async revoke(userId: string, id: string): Promise<void> {
    if (!(await this.store.revoke(userId, id))) throw new NotFoundException("Connection not found");
  }
}
