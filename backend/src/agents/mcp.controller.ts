import { Controller, Delete, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { bearerToken } from "../auth/optional-auth.guard.js";
import { AgentConnectionStore, type AgentConnection } from "./agent-connection.store.js";
import { hashAgentToken, looksLikeAgentToken } from "./agent-token.js";
import { McpServer } from "./mcp-server.js";

/** last_used_at is informational; write it at most this often per connection. */
const TOUCH_INTERVAL_MS = 5 * 60_000;
const MAX_BATCH = 20;

function methodNotAllowed(reply: FastifyReply): void {
  void reply.status(405).header("Allow", "POST").send({ message: "Use POST for MCP requests." });
}

/**
 * Remote MCP endpoint for connected agents: POST /mcp with
 * `Authorization: Bearer rwv_agent_…`. Stateless, so GET (SSE) and DELETE
 * (session end) are not offered.
 */
@Controller("mcp")
export class McpController {
  constructor(
    private readonly connections: AgentConnectionStore,
    @Inject(McpServer) private readonly server: McpServer,
  ) {}

  @Post()
  async post(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    let connection: AgentConnection | null;
    try {
      connection = await this.authenticate(request.headers.authorization);
    } catch {
      void reply.status(503).header("Retry-After", "30").send({ message: "Reweave is temporarily unavailable. Try again shortly." });
      return;
    }
    if (!connection) {
      void reply
        .status(401)
        .header("WWW-Authenticate", 'Bearer realm="reweave", error="invalid_token"')
        .send({ error: "invalid_token", message: "Use the access token from Reweave → Connected agents." });
      return;
    }
    this.touch(connection);

    const body: unknown = request.body;
    if (Array.isArray(body)) {
      if (body.length === 0 || body.length > MAX_BATCH) {
        void reply.status(400).send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid batch" } });
        return;
      }
      const responses = (await Promise.all(body.map((message) => this.server.handle(message, connection))))
        .filter((response) => response !== null);
      if (responses.length === 0) void reply.status(202).send();
      else void reply.status(200).header("Content-Type", "application/json").send(responses);
      return;
    }
    const response = await this.server.handle(body, connection);
    if (response === null) void reply.status(202).send();
    else void reply.status(200).header("Content-Type", "application/json").send(response);
  }

  /** No server-initiated stream and no sessions to end. */
  @Get()
  stream(@Res() reply: FastifyReply): void {
    methodNotAllowed(reply);
  }

  @Delete()
  endSession(@Res() reply: FastifyReply): void {
    methodNotAllowed(reply);
  }

  private async authenticate(header: string | string[] | undefined): Promise<AgentConnection | null> {
    const token = bearerToken(header);
    if (!token || !looksLikeAgentToken(token)) return null;
    return this.connections.findActiveByTokenHash(hashAgentToken(token));
  }

  private touch(connection: AgentConnection): void {
    const last = connection.lastUsedAt ? Date.parse(connection.lastUsedAt) : 0;
    if (Date.now() - last < TOUCH_INTERVAL_MS) return;
    void this.connections.touch(connection.id).catch(() => undefined);
  }
}
