import { authorizedFetch, readApiError } from "./apiFetch";

/** An AI agent (Claude, Cursor, …) connected to Reweave over MCP. */
export type AgentConnection = {
  id: string;
  name: string;
  /** Last characters of the token, to tell connections apart. */
  tokenHint: string;
  /** true: every synced memory; false: only meetingIds. */
  shareAll: boolean;
  includeTranscripts: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  meetingIds: string[];
};

export type AgentConnectionsSummary = {
  mcpUrl: string;
  cloudSyncEnabled: boolean;
  connections: AgentConnection[];
};

export type AgentConnectionInput = {
  name: string;
  includeTranscripts: boolean;
  shareAll: boolean;
  meetingIds: string[];
};

export async function listAgentConnections(): Promise<AgentConnectionsSummary> {
  const response = await authorizedFetch("/v1/me/agents");
  if (!response.ok) throw await readApiError(response, "Could not load connected agents");
  return (await response.json()) as AgentConnectionsSummary;
}

/** The token comes back only here, once; the server keeps just its hash. */
export async function createAgentConnection(
  input: AgentConnectionInput,
): Promise<{ connection: AgentConnection; token: string; mcpUrl: string }> {
  const response = await authorizedFetch("/v1/me/agents", { method: "POST", body: JSON.stringify(input) });
  if (!response.ok) throw await readApiError(response, "Could not connect the agent");
  return (await response.json()) as { connection: AgentConnection; token: string; mcpUrl: string };
}

export async function updateAgentConnection(
  id: string,
  patch: Partial<AgentConnectionInput>,
): Promise<AgentConnection> {
  const response = await authorizedFetch(`/v1/me/agents/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
  if (!response.ok) throw await readApiError(response, "Could not update the connection");
  return (await response.json()) as AgentConnection;
}

export async function revokeAgentConnection(id: string): Promise<void> {
  const response = await authorizedFetch(`/v1/me/agents/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!response.ok && response.status !== 404) throw await readApiError(response, "Could not revoke the connection");
}
