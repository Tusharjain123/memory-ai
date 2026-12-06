import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { supabaseConfig, supabaseHeaders } from "../supabase/supabase-rest.js";

const TIMEOUT_MS = 15_000;

export type AgentConnection = {
  id: string;
  userId: string;
  name: string;
  tokenHint: string;
  shareAll: boolean;
  includeTranscripts: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export type NewAgentConnection = {
  userId: string;
  name: string;
  tokenHash: string;
  tokenHint: string;
  shareAll: boolean;
  includeTranscripts: boolean;
};

export type AgentConnectionPatch = {
  name?: string | undefined;
  shareAll?: boolean | undefined;
  includeTranscripts?: boolean | undefined;
};

/** Persistence for connected agents. Abstract so tests can run without Supabase. */
export abstract class AgentConnectionStore {
  abstract list(userId: string): Promise<AgentConnection[]>;
  abstract get(userId: string, id: string): Promise<AgentConnection | null>;
  /** Active (not revoked) connection for a token hash. */
  abstract findActiveByTokenHash(tokenHash: string): Promise<AgentConnection | null>;
  abstract create(input: NewAgentConnection): Promise<AgentConnection>;
  abstract update(userId: string, id: string, patch: AgentConnectionPatch): Promise<AgentConnection | null>;
  abstract revoke(userId: string, id: string): Promise<boolean>;
  abstract sharedMeetingIds(connectionId: string): Promise<string[]>;
  abstract replaceSharedMeetings(connectionId: string, memoryIds: string[]): Promise<void>;
  abstract touch(connectionId: string): Promise<void>;
}

type Row = {
  id: string;
  user_id: string;
  name: string;
  token_hint: string;
  share_all: boolean;
  include_transcripts: boolean;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

const COLUMNS = "id,user_id,name,token_hint,share_all,include_transcripts,created_at,last_used_at,revoked_at";

function fromRow(row: Row): AgentConnection {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    tokenHint: row.token_hint,
    shareAll: row.share_all,
    includeTranscripts: row.include_transcripts,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
  };
}

const enc = encodeURIComponent;

@Injectable()
export class SupabaseAgentConnectionStore extends AgentConnectionStore {
  private async request(path: string, init: RequestInit = {}, prefer?: string): Promise<Response> {
    const { url, secret } = supabaseConfig("manage connected agents");
    const response = await fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: supabaseHeaders(secret, prefer ? { Prefer: prefer } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new ServiceUnavailableException(`Connected agents are unavailable (${response.status})`);
    }
    return response;
  }

  async list(userId: string): Promise<AgentConnection[]> {
    const response = await this.request(
      `agent_connections?user_id=eq.${enc(userId)}&select=${COLUMNS}&order=created_at.desc&limit=50`,
    );
    return ((await response.json()) as Row[]).map(fromRow);
  }

  async get(userId: string, id: string): Promise<AgentConnection | null> {
    const response = await this.request(
      `agent_connections?user_id=eq.${enc(userId)}&id=eq.${enc(id)}&select=${COLUMNS}&limit=1`,
    );
    const [row] = (await response.json()) as Row[];
    return row ? fromRow(row) : null;
  }

  async findActiveByTokenHash(tokenHash: string): Promise<AgentConnection | null> {
    const response = await this.request(
      `agent_connections?token_hash=eq.${enc(tokenHash)}&revoked_at=is.null&select=${COLUMNS}&limit=1`,
    );
    const [row] = (await response.json()) as Row[];
    return row ? fromRow(row) : null;
  }

  async create(input: NewAgentConnection): Promise<AgentConnection> {
    const response = await this.request(
      `agent_connections?select=${COLUMNS}`,
      {
        method: "POST",
        body: JSON.stringify({
          user_id: input.userId,
          name: input.name,
          token_hash: input.tokenHash,
          token_hint: input.tokenHint,
          share_all: input.shareAll,
          include_transcripts: input.includeTranscripts,
        }),
      },
      "return=representation",
    );
    const [row] = (await response.json()) as Row[];
    if (!row) throw new ServiceUnavailableException("Connection was not created");
    return fromRow(row);
  }

  async update(userId: string, id: string, patch: AgentConnectionPatch): Promise<AgentConnection | null> {
    const body: Record<string, unknown> = {};
    if (patch.name !== undefined) body.name = patch.name;
    if (patch.shareAll !== undefined) body.share_all = patch.shareAll;
    if (patch.includeTranscripts !== undefined) body.include_transcripts = patch.includeTranscripts;
    const response = await this.request(
      `agent_connections?user_id=eq.${enc(userId)}&id=eq.${enc(id)}&revoked_at=is.null&select=${COLUMNS}`,
      { method: "PATCH", body: JSON.stringify(body) },
      "return=representation",
    );
    const [row] = (await response.json()) as Row[];
    return row ? fromRow(row) : null;
  }

  async revoke(userId: string, id: string): Promise<boolean> {
    const response = await this.request(
      `agent_connections?user_id=eq.${enc(userId)}&id=eq.${enc(id)}&revoked_at=is.null&select=id`,
      { method: "PATCH", body: JSON.stringify({ revoked_at: new Date().toISOString(), share_all: false, include_transcripts: false }) },
      "return=representation",
    );
    const revoked = ((await response.json()) as unknown[]).length > 0;
    if (revoked) await this.replaceSharedMeetings(id, []);
    return revoked;
  }

  async sharedMeetingIds(connectionId: string): Promise<string[]> {
    const response = await this.request(
      `agent_connection_meetings?connection_id=eq.${enc(connectionId)}&select=memory_id&order=created_at.desc&limit=1000`,
    );
    return ((await response.json()) as Array<{ memory_id: string }>).map((row) => row.memory_id);
  }

  async replaceSharedMeetings(connectionId: string, memoryIds: string[]): Promise<void> {
    await this.request("rpc/replace_agent_connection_meetings", {
      method: "POST",
      body: JSON.stringify({ p_connection_id: connectionId, p_memory_ids: memoryIds }),
    });
  }

  async touch(connectionId: string): Promise<void> {
    await this.request(
      `agent_connections?id=eq.${enc(connectionId)}`,
      { method: "PATCH", body: JSON.stringify({ last_used_at: new Date().toISOString() }) },
      "return=minimal",
    );
  }
}
