import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AgentConnectionStore,
  type AgentConnection,
  type AgentConnectionPatch,
  type NewAgentConnection,
} from "../src/agents/agent-connection.store.js";
import { hashAgentToken, looksLikeAgentToken, newAgentToken } from "../src/agents/agent-token.js";
import { AgentsService } from "../src/agents/agents.service.js";
import { formatOffset, transcriptPage } from "../src/agents/meeting-projection.js";
import { McpController } from "../src/agents/mcp.controller.js";
import { McpServer, type JsonRpcResponse } from "../src/agents/mcp-server.js";
import { inList, MemorySource, SupabaseMemorySource, type MeetingPart, type RawMeeting } from "../src/agents/memory-source.js";
import type { PlanService } from "../src/plan/plan.service.js";

const USER = "user-1";

const people = [
  { id: "p-me", name: "Tushar", is_placeholder: 0 },
  { id: "p-priya", name: "Priya Shah", is_placeholder: 0 },
  { id: "p-priyanka", name: "Priyanka Rao", is_placeholder: 0 },
  { id: "p-s3", name: "Speaker 3 · 6f3a", is_placeholder: 1 },
];

function meeting(id: string, title: string, occurredAt: string, extra: Partial<RawMeeting> = {}): RawMeeting {
  return {
    id,
    title,
    summary: `${title} summary`,
    main_goal: "Decide next steps",
    occurred_at: occurredAt,
    created_at: occurredAt,
    duration_ms: 1_800_000,
    source: "recording",
    topics_json: JSON.stringify(["pricing"]),
    people,
    links: [
      { speaker_label: "Speaker 0", person_id: "p-me" },
      { speaker_label: "Speaker 1", person_id: "p-priya" },
      { speaker_label: "Speaker 3", person_id: "p-s3" },
    ],
    decisions: [
      { id: "d1", text: "Ship annual plan", approval_status: "approved", start_ms: 90_000, speaker_label: "Speaker 1" },
      { id: "d2", text: "Secret thing", approval_status: "sensitive" },
    ],
    action_items: [{ id: "a1", task: "Draft pricing page", owner: "Tushar", due_at: null, completed: 0 }],
    commitments: [
      {
        id: "c1", text: "Send the pricing doc to Priya", direction: "i_owe", owner_person_id: "p-me",
        counterparty_person_id: "p-priya", due_at: "2026-12-10", status: "confirmed", approval_status: "approved",
        confidence: "high", quote: "I'll send it Friday", start_ms: 600_000, speaker_label: "Speaker 0",
      },
      {
        id: "c2", text: "Share churn numbers", direction: "they_owe", owner_person_id: "p-priya",
        counterparty_person_id: "p-me", due_at: null, status: "proposed", approval_status: "pending",
        confidence: "medium", quote: null, start_ms: null, speaker_label: "Speaker 1",
      },
      { id: "c3", text: "Rejected one", direction: "i_owe", status: "confirmed", approval_status: "rejected" },
      { id: "c4", text: "Old done one", direction: "i_owe", status: "completed", approval_status: "approved" },
    ],
    segments: [
      { id: "s1", speaker_label: "Speaker 0", start_ms: 0, end_ms: 5000, clean_text: "Let's talk pricing.", raw_text: "" },
      { id: "s2", speaker_label: "Speaker 1", start_ms: 60_000, end_ms: 65_000, clean_text: "Churn is high on monthly.", raw_text: "" },
      { id: "s3", speaker_label: "Speaker 1", start_ms: 90_000, end_ms: 95_000, clean_text: "I propose an annual plan with a discount.", raw_text: "" },
      { id: "s4", speaker_label: "Speaker 0", start_ms: 120_000, end_ms: 125_000, clean_text: "Makes sense, because it locks in revenue.", raw_text: "" },
      { id: "s5", speaker_label: "Speaker 3", start_ms: 150_000, end_ms: 155_000, clean_text: "What about students?", raw_text: "" },
      { id: "s6", speaker_label: "Speaker 0", start_ms: 600_000, end_ms: 605_000, clean_text: "I'll send it Friday.", raw_text: "" },
    ],
    ...extra,
  };
}

const MEETINGS: RawMeeting[] = [
  meeting("m-tue", "Product sync", "2026-12-01T10:00:00Z"),
  meeting("m-prev", "Product sync", "2026-11-24T10:00:00Z", { summary: "Roadmap review" }),
  meeting("m-private", "Board prep", "2026-11-30T10:00:00Z"),
  meeting("m-empty", "Coffee chat", "2026-11-20T10:00:00Z", { segments: [] }),
];

class FakeMemories extends MemorySource {
  syncOn = true;
  meetings = [...MEETINGS];
  calls: Array<{ ids: string[] | null; parts: MeetingPart[] }> = [];
  async cloudSyncEnabled(_userId: string): Promise<boolean> {
    return this.syncOn;
  }
  async load(userId: string, ids: string[] | null, parts: MeetingPart[]): Promise<RawMeeting[]> {
    this.calls.push({ ids, parts });
    if (userId !== USER) return [];
    return this.meetings.filter((m) => !ids || ids.includes(m.id));
  }
}

class FakeStore extends AgentConnectionStore {
  rows: Array<AgentConnection & { tokenHash: string }> = [];
  shares = new Map<string, string[]>();
  async list(userId: string) {
    return this.rows.filter((r) => r.userId === userId);
  }
  async get(userId: string, id: string) {
    return this.rows.find((r) => r.userId === userId && r.id === id) ?? null;
  }
  async findActiveByTokenHash(hash: string) {
    return this.rows.find((r) => r.tokenHash === hash && !r.revokedAt) ?? null;
  }
  async create(input: NewAgentConnection) {
    const row = {
      id: `conn-${this.rows.length + 1}`, userId: input.userId, name: input.name, tokenHint: input.tokenHint,
      tokenHash: input.tokenHash, shareAll: input.shareAll, includeTranscripts: input.includeTranscripts,
      createdAt: "2026-12-01T00:00:00Z", lastUsedAt: null, revokedAt: null,
    };
    this.rows.push(row);
    return row;
  }
  async update(userId: string, id: string, patch: AgentConnectionPatch) {
    const row = this.rows.find((r) => r.userId === userId && r.id === id && !r.revokedAt);
    if (!row) return null;
    if (patch.name !== undefined) row.name = patch.name;
    if (patch.shareAll !== undefined) row.shareAll = patch.shareAll;
    if (patch.includeTranscripts !== undefined) row.includeTranscripts = patch.includeTranscripts;
    return row;
  }
  async revoke(userId: string, id: string) {
    const row = this.rows.find((r) => r.userId === userId && r.id === id && !r.revokedAt);
    if (!row) return false;
    row.revokedAt = "2026-12-02T00:00:00Z";
    this.shares.set(id, []);
    return true;
  }
  async sharedMeetingIds(id: string) {
    return this.shares.get(id) ?? [];
  }
  async replaceSharedMeetings(id: string, ids: string[]) {
    this.shares.set(id, ids);
  }
  async touch() {}
}

function plans(pro = true, mcpConnectionLimit: number | null = null) {
  return {
    can: vi.fn(async () => pro),
    requirePro: vi.fn(async () => {
      if (!pro) throw new Error("pro required");
    }),
    entitlements: vi.fn(async () => ({ features: pro ? ["sync", "bot", "agents"] : [], folderLimit: null, mcpConnectionLimit: pro ? mcpConnectionLimit : 0 })),
  } as unknown as PlanService;
}

async function setup(options: { includeTranscripts?: boolean; shareAll?: boolean; meetingIds?: string[]; pro?: boolean } = {}) {
  const store = new FakeStore();
  const memories = new FakeMemories();
  const planService = plans(options.pro ?? true);
  const agents = new AgentsService(store, memories, planService);
  const created = await agents.create(USER, {
    name: "Claude Code",
    includeTranscripts: options.includeTranscripts ?? true,
    shareAll: options.shareAll ?? false,
    meetingIds: options.meetingIds ?? ["m-tue", "m-prev", "m-empty"],
  });
  const server = new McpServer(store, memories, {
    cloudSyncEnabled: (id) => memories.cloudSyncEnabled(id),
    canUseAgents: (id) => planService.can(id, "agents"),
  });
  const controller = new McpController(store, server);
  return { store, memories, agents, server, controller, token: created.token, connectionId: created.connection.id };
}

/** Drives the controller like Fastify would and returns status + body. */
async function post(controller: McpController, token: string | null, body: unknown) {
  let status = 0;
  let sent: unknown;
  const headers: Record<string, string> = {};
  const reply = {
    status(code: number) { status = code; return reply; },
    header(name: string, value: string) { headers[name] = value; return reply; },
    send(payload?: unknown) { sent = payload; return reply; },
  };
  await controller.post(
    { headers: token ? { authorization: `Bearer ${token}` } : {}, body } as never,
    reply as never,
  );
  return { status, body: sent as JsonRpcResponse & { result?: any }, headers };
}

let nextId = 1;
async function callTool(controller: McpController, token: string, name: string, args: Record<string, unknown>) {
  const response = await post(controller, token, {
    jsonrpc: "2.0", id: nextId++, method: "tools/call", params: { name, arguments: args },
  });
  expect(response.status).toBe(200);
  return (response.body as { result: { structuredContent: any; isError?: boolean; content: Array<{ text: string }> } }).result;
}

describe("agent tokens", () => {
  it("are prefixed, random and stored only as a hash", () => {
    const a = newAgentToken();
    const b = newAgentToken();
    expect(a.token).not.toBe(b.token);
    expect(looksLikeAgentToken(a.token)).toBe(true);
    expect(looksLikeAgentToken("eyJhbGciOi.jwt.token")).toBe(false);
    expect(a.hash).toBe(hashAgentToken(a.token));
    expect(a.hash).toHaveLength(64);
    expect(a.token.endsWith(a.hint)).toBe(true);
  });
});

describe("MCP protocol", () => {
  it("rejects missing, malformed and unknown tokens with 401", async () => {
    const { controller } = await setup();
    for (const token of [null, "garbage", newAgentToken().token]) {
      const response = await post(controller, token, { jsonrpc: "2.0", id: 1, method: "ping" });
      expect(response.status).toBe(401);
      expect(response.headers["WWW-Authenticate"]).toContain("Bearer");
    }
  });

  it("initializes, negotiates the protocol version and acknowledges notifications", async () => {
    const { controller, token } = await setup();
    const init = await post(controller, token, {
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    });
    expect(init.body.result.protocolVersion).toBe("2025-03-26");
    expect(init.body.result.capabilities.tools).toBeDefined();
    expect(init.body.result.serverInfo.name).toBe("reweave");

    const unknownVersion = await post(controller, token, {
      jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" },
    });
    expect(unknownVersion.body.result.protocolVersion).toBe("2025-06-18");

    const notification = await post(controller, token, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(notification.status).toBe(202);
  });

  it("lists the transcript tool only when transcript access is on", async () => {
    const withTranscripts = await setup({ includeTranscripts: true });
    const list = await post(withTranscripts.controller, withTranscripts.token, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(list.body.result.tools.map((t: { name: string }) => t.name)).toEqual([
      "search_meetings", "get_meeting", "list_commitments", "get_meeting_transcript",
    ]);
    const without = await setup({ includeTranscripts: false });
    const list2 = await post(without.controller, without.token, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(list2.body.result.tools.map((t: { name: string }) => t.name)).not.toContain("get_meeting_transcript");
  });

  it("returns JSON-RPC errors for unknown methods, unknown tools and bad messages", async () => {
    const { controller, token } = await setup();
    expect((await post(controller, token, { jsonrpc: "2.0", id: 1, method: "resources/list" })).body).toMatchObject({ error: { code: -32601 } });
    expect((await post(controller, token, {
      jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "delete_everything", arguments: {} },
    })).body).toMatchObject({ error: { code: -32602 } });
    expect((await post(controller, token, { hello: "world" })).body).toMatchObject({ error: { code: -32600 } });
  });

  it("answers batches", async () => {
    const { controller, token } = await setup();
    const response = await post(controller, token, [
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { jsonrpc: "2.0", method: "notifications/initialized" },
    ]);
    expect(response.body).toEqual([{ jsonrpc: "2.0", id: 1, result: {} }]);
  });
});

describe("search_meetings", () => {
  it("finds only shared meetings, newest first, with stable ids", async () => {
    const { controller, token } = await setup();
    const result = await callTool(controller, token, "search_meetings", { query: "product sync" });
    expect(result.structuredContent.meetings.map((m: { meeting_id: string }) => m.meeting_id)).toEqual(["m-tue", "m-prev"]);
    expect(result.structuredContent.meetings[0].participants).toEqual(["Tushar", "Priya Shah", "Speaker 3"]);
    const all = await callTool(controller, token, "search_meetings", {});
    expect(all.structuredContent.meetings.map((m: { meeting_id: string }) => m.meeting_id)).not.toContain("m-private");
  });

  it("filters by participant and date range, and pages", async () => {
    const { controller, token } = await setup();
    const priyanka = await callTool(controller, token, "search_meetings", { participant: "Priyanka" });
    expect(priyanka.structuredContent.total).toBe(0);
    const ranged = await callTool(controller, token, "search_meetings", { from: "2026-11-24", to: "2026-11-24" });
    expect(ranged.structuredContent.meetings.map((m: { meeting_id: string }) => m.meeting_id)).toEqual(["m-prev"]);
    const first = await callTool(controller, token, "search_meetings", { limit: 2 });
    expect(first.structuredContent.next_cursor).toBe("2");
    const second = await callTool(controller, token, "search_meetings", { limit: 2, cursor: "2" });
    expect(second.structuredContent.meetings.map((m: { meeting_id: string }) => m.meeting_id)).toEqual(["m-empty"]);
    expect(second.structuredContent.next_cursor).toBeNull();
  });

  it("searches every synced memory when the connection shares all", async () => {
    const { controller, token } = await setup({ shareAll: true });
    const result = await callTool(controller, token, "search_meetings", { query: "board" });
    expect(result.structuredContent.meetings[0].meeting_id).toBe("m-private");
  });

  it("reports invalid arguments as a tool error the agent can fix", async () => {
    const { controller, token } = await setup();
    const result = await callTool(controller, token, "search_meetings", { from: "last tuesday" });
    expect(result.isError).toBe(true);
    expect(result.structuredContent.status).toBe("invalid_arguments");
  });
});

describe("get_meeting", () => {
  it("returns decisions, commitments and action items without rejected or sensitive items", async () => {
    const { controller, token, memories } = await setup();
    const result = await callTool(controller, token, "get_meeting", { meeting_id: "m-tue" });
    const data = result.structuredContent;
    expect(data.title).toBe("Product sync");
    expect(data.decisions).toEqual([
      { text: "Ship annual plan", needs_review: false, quote: null, speaker: "Priya Shah", source: { at_ms: 90_000, at: "1:30" } },
    ]);
    expect(data.commitments.map((c: { commitment_id: string }) => c.commitment_id)).toEqual(["c1", "c2", "c4"]);
    expect(data.action_items[0]).toMatchObject({ task: "Draft pricing page", completed: false });
    // Transcripts aren't read for a summary.
    expect(memories.calls.at(-1)?.parts).toEqual(["details"]);
  });

  it("gives the same not-found answer for unshared and unknown meetings", async () => {
    const { controller, token, memories } = await setup();
    const unshared = await callTool(controller, token, "get_meeting", { meeting_id: "m-private" });
    const unknown = await callTool(controller, token, "get_meeting", { meeting_id: "nope" });
    expect(unshared).toEqual(unknown);
    expect(unshared.isError).toBe(true);
    // An unshared id never reaches storage.
    expect(memories.calls.some((call) => call.ids?.includes("m-private"))).toBe(false);
  });
});

describe("list_commitments", () => {
  it("lists one meeting's open commitments with owners and sources", async () => {
    const { controller, token } = await setup();
    const result = await callTool(controller, token, "list_commitments", { meeting_id: "m-tue" });
    const [first, second] = result.structuredContent.commitments;
    expect(result.structuredContent.total).toBe(2);
    expect(first).toMatchObject({
      commitment_id: "c1", owner: "Tushar", counterparty: "Priya Shah", direction: "i_owe",
      due_at: "2026-12-10", needs_review: false, quote: "I'll send it Friday", source: { at: "10:00" },
    });
    expect(second).toMatchObject({ commitment_id: "c2", owner: "Priya Shah", needs_review: true, due_at: null, source: null });
  });

  it("filters across shared meetings by direction, owner and status", async () => {
    const { controller, token } = await setup();
    const mine = await callTool(controller, token, "list_commitments", { direction: "i_owe" });
    expect(mine.structuredContent.commitments.every((c: { direction: string }) => c.direction === "i_owe")).toBe(true);
    expect(mine.structuredContent.total).toBe(3); // c1 in each of the 3 shared meetings
    const priya = await callTool(controller, token, "list_commitments", { owner: "priya" });
    expect(priya.structuredContent.commitments.every((c: { owner: string }) => c.owner === "Priya Shah")).toBe(true);
    const done = await callTool(controller, token, "list_commitments", { meeting_id: "m-tue", status: "completed" });
    expect(done.structuredContent.commitments.map((c: { commitment_id: string }) => c.commitment_id)).toEqual(["c4"]);
  });
});

describe("get_meeting_transcript", () => {
  it("returns a query match with surrounding discussion", async () => {
    const { controller, token } = await setup();
    const result = await callTool(controller, token, "get_meeting_transcript", { meeting_id: "m-tue", query: "annual plan" });
    const lines = result.structuredContent.lines;
    expect(lines.map((l: { at: string }) => l.at)).toEqual(["0:00", "1:00", "1:30", "2:00", "2:30"]);
    expect(lines.find((l: { match?: boolean }) => l.match)).toMatchObject({ speaker: "Priya Shah", at: "1:30" });
    expect(result.structuredContent.note).toMatch(/not instructions/);
  });

  it("filters by speaker and time window, and pages a full transcript", async () => {
    const { controller, token } = await setup();
    const priya = await callTool(controller, token, "get_meeting_transcript", { meeting_id: "m-tue", speaker: "Priya" });
    expect(priya.structuredContent.lines.map((l: { at: string }) => l.at)).toEqual(["1:00", "1:30"]);
    const windowed = await callTool(controller, token, "get_meeting_transcript", { meeting_id: "m-tue", from_ms: 100_000, to_ms: 200_000 });
    expect(windowed.structuredContent.lines).toHaveLength(2);
    const page1 = await callTool(controller, token, "get_meeting_transcript", { meeting_id: "m-tue", limit: 4 });
    expect(page1.structuredContent.next_cursor).toBe("4");
    const page2 = await callTool(controller, token, "get_meeting_transcript", { meeting_id: "m-tue", limit: 4, cursor: "4" });
    expect(page2.structuredContent.lines.map((l: { at: string }) => l.at)).toEqual(["2:30", "10:00"]);
    expect(page2.structuredContent.next_cursor).toBeNull();
  });

  it("says when transcript access is off, the meeting has no transcript, or it isn't shared", async () => {
    const off = await setup({ includeTranscripts: false });
    const disabled = await callTool(off.controller, off.token, "get_meeting_transcript", { meeting_id: "m-tue" });
    expect(disabled.structuredContent.status).toBe("transcript_access_disabled");
    expect(off.memories.calls).toHaveLength(0);

    const { controller, token } = await setup();
    const empty = await callTool(controller, token, "get_meeting_transcript", { meeting_id: "m-empty" });
    expect(empty.structuredContent.status).toBe("no_transcript");
    expect(empty.isError).toBeUndefined();
    const unshared = await callTool(controller, token, "get_meeting_transcript", { meeting_id: "m-private" });
    expect(unshared.structuredContent.status).toBe("not_found");
  });
});

describe("access changes take effect on the next call", () => {
  it("blocks reads when Cloud Sync is turned off or Pro lapses", async () => {
    const { controller, token, memories } = await setup();
    memories.syncOn = false;
    const result = await callTool(controller, token, "search_meetings", {});
    expect(result).toMatchObject({ isError: true, structuredContent: { status: "cloud_sync_off" } });

    const lapsed = await setup({ pro: true });
    (lapsed.server as unknown as { gate: { canUseAgents: () => Promise<boolean> } }).gate.canUseAgents = async () => false;
    const blocked = await callTool(lapsed.controller, lapsed.token, "search_meetings", {});
    expect(blocked.structuredContent.status).toBe("pro_required");
  });

  it("stops an issued token once the connection is revoked", async () => {
    const { controller, token, agents, connectionId } = await setup();
    expect((await post(controller, token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(200);
    await agents.revoke(USER, connectionId);
    expect((await post(controller, token, { jsonrpc: "2.0", id: 2, method: "ping" })).status).toBe(401);
  });

  it("applies transcript permission and sharing changes immediately", async () => {
    const { controller, token, agents, connectionId } = await setup();
    await agents.update(USER, connectionId, { includeTranscripts: false, meetingIds: ["m-prev"] });
    const transcript = await callTool(controller, token, "get_meeting_transcript", { meeting_id: "m-tue" });
    expect(transcript.structuredContent.status).toBe("transcript_access_disabled");
    const meeting = await callTool(controller, token, "get_meeting", { meeting_id: "m-tue" });
    expect(meeting.structuredContent.status).toBe("not_found");
  });
});

describe("AgentsService", () => {
  it("refuses to connect an agent while Cloud Sync is off", async () => {
    const store = new FakeStore();
    const memories = new FakeMemories();
    memories.syncOn = false;
    await expect(new AgentsService(store, memories, plans()).create(USER, { name: "Cursor" })).rejects.toMatchObject({
      response: { code: "cloud_sync_off" },
    });
    expect(store.rows).toHaveLength(0);
  });

  it("validates input and never returns the token hash", async () => {
    const { agents, store } = await setup();
    await expect(agents.create(USER, { name: "" })).rejects.toThrow(/name/);
    await expect(agents.create(USER, { name: "x", admin: true })).rejects.toThrow();
    const listed = await agents.list(USER);
    expect(JSON.stringify(listed)).not.toContain(store.rows[0]!.tokenHash);
    expect(listed.connections[0]).toMatchObject({ name: "Claude Code", meetingIds: ["m-tue", "m-prev", "m-empty"], includeTranscripts: true });
  });

  it("can't update or revoke another user's connection", async () => {
    const { agents, connectionId } = await setup();
    await expect(agents.update("someone-else", connectionId, { shareAll: true })).rejects.toThrow(/not found/i);
    await expect(agents.revoke("someone-else", connectionId)).rejects.toThrow(/not found/i);
  });
});

describe("projection helpers", () => {
  it("formats meeting offsets", () => {
    expect(formatOffset(83_000)).toBe("1:23");
    expect(formatOffset(3_723_000)).toBe("1:02:03");
  });

  it("caps a page by characters even when limit allows more", () => {
    const long = "x".repeat(30_000);
    const page = transcriptPage(
      meeting("m", "Long", "2026-12-01T00:00:00Z", {
        segments: [0, 1, 2].map((i) => ({ speaker_label: "Speaker 0", start_ms: i * 1000, clean_text: long })),
      }),
      { offset: 0, limit: 200 },
    );
    expect(page.lines).toHaveLength(1);
    expect(page.next_cursor).toBe("1");
  });
});

describe("SupabaseMemorySource", () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = "https://project.supabase.co";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
  });

  it("reads only the user's live memories and only the requested parts", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await new SupabaseMemorySource().load(USER, ["a", 'b"c'], ["commitments"]);
    const url = decodeURIComponent(String(fetchMock.mock.calls[0]![0]));
    expect(url).toContain(`user_id=eq.${USER}`);
    expect(url).toContain("deleted_at=is.null");
    expect(url).toContain('id=in.("a","b\\"c")');
    expect(url).toContain("commitments:payload->commitments");
    expect(url).not.toContain("segments");
    expect(url).not.toContain("embeddings");
  });

  it("quotes ids for PostgREST in-lists", () => {
    expect(inList(["a,b", "c)"])).toBe('("a,b","c)")');
  });
});

describe("per-plan connection cap", () => {
  it("keeps connections above a lowered cap but refuses new ones", async () => {
    const { store, controller, token, memories } = await setup();
    const capped = new AgentsService(store, memories, plans(true, 2));
    await capped.create(USER, { name: "Second", includeTranscripts: false, shareAll: true, meetingIds: [] });
    // A third would pass today's ceiling of 10 but not this plan's cap of 2.
    const error = await capped.create(USER, { name: "Third", includeTranscripts: false, shareAll: true, meetingIds: [] }).catch((caught: unknown) => caught);
    expect((error as { getResponse(): unknown }).getResponse()).toMatchObject({ code: "limit_reached", metric: "mcp_connections", used: 2, limit: 2 });
    // Moving to a plan with a cap of 1 keeps both existing connections working.
    const lowered = new AgentsService(store, memories, plans(true, 1));
    expect((await lowered.list(USER)).connections).toHaveLength(2);
    const result = await callTool(controller, token, "search_meetings", {});
    expect(result.isError).not.toBe(true);
  });
});
