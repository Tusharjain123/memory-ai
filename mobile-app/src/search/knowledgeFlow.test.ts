/// <reference types="node" />
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProcessedConversation } from "../contracts";
import { NodeSqliteDatabase } from "../test/nodeSqlite";

// End-to-end flow on a real SQLite engine (Node's built-in, FTS5 enabled):
// migrations -> save meeting -> knowledge index -> rename/match/merge ->
// hybrid + scoped retrieval -> Ask request payload.

let database: NodeSqliteDatabase;

vi.mock("expo-sqlite", () => ({ openDatabaseAsync: async () => database }));
vi.mock("expo-crypto", () => ({ randomUUID: () => randomUUID() }));
vi.mock("expo-file-system/legacy", () => ({ deleteAsync: async () => undefined }));
vi.mock("../config/api", () => ({ API_URL: "http://api.test" }));
vi.mock("../services/apiFetch", () => ({
  authHeaders: async () => ({}),
  readApiError: async () => new Error("request failed"),
}));

async function load() {
  return {
    schema: await import("../db/schema"),
    db: await import("../db/database"),
    conversations: await import("../db/conversations"),
    people: await import("../db/people"),
    knowledge: await import("../db/knowledge"),
    commitments: await import("../db/commitments"),
    askTurns: await import("../db/askTurns"),
    search: await import("./knowledgeSearch"),
    ai: await import("../services/ai"),
  };
}

type Segment = [speaker: string, text: string];

function meeting(input: {
  title: string;
  participants: Array<[name: string, speaker: string]>;
  segments: Segment[];
  topics?: string[];
  commitments?: ProcessedConversation["commitments"];
  memoryCandidates?: ProcessedConversation["memoryCandidates"];
  decisions?: ProcessedConversation["decisions"];
  vectors?: Record<string, number[]>;
}): ProcessedConversation {
  const segments = input.segments.map(([speakerLabel, text], index) => ({
    id: `s${index + 1}`,
    speakerLabel,
    startMs: index * 10_000,
    endMs: index * 10_000 + 9_000,
    rawText: text,
    cleanText: text,
    romanHinglishText: text,
  }));
  return {
    schemaVersion: 2,
    title: input.title,
    mainGoal: `Discuss ${input.title}`,
    summary: `${input.title} summary`,
    topics: input.topics ?? [],
    language: "en",
    durationMs: segments.length * 10_000,
    rawTranscript: input.segments.map(([, text]) => text).join("\n"),
    cleanTranscript: input.segments.map(([, text]) => text).join("\n"),
    romanHinglishTranscript: "",
    participants: input.participants.map(([name, speakerLabel]) => ({ name, speakerLabel })),
    segments,
    decisions: input.decisions ?? [],
    commitments: input.commitments ?? [],
    memoryCandidates: input.memoryCandidates ?? [],
    actionItems: [],
    embeddings: Object.entries(input.vectors ?? {}).map(([sourceId, vector]) => ({
      model: "test-embed",
      sourceType: "segment" as const,
      sourceId,
      vector,
      text: "",
    })),
  };
}

const PRICING = meeting({
  title: "Pricing sync",
  topics: ["Pricing", "Enterprise plan"],
  participants: [["Rahul", "Speaker 1"], ["Speaker 2", "Speaker 2"]],
  segments: [
    ["Speaker 1", "Thanks for joining, let's get started."],
    ["Speaker 2", "Where are we on the enterprise pricing?"],
    ["Speaker 1", "I will send the revised pricing proposal by Friday."],
    ["Speaker 2", "Great. Priya mentioned she prefers email over calls."],
    ["Speaker 1", "Noted, I will email Priya the summary."],
  ],
  commitments: [{
    id: "c1",
    text: "Send the revised pricing proposal by Friday",
    direction: "they_owe",
    ownerName: "Rahul",
    counterpartyName: null,
    dueAt: "2026-11-14",
    confidence: "high",
    status: "proposed",
    segmentId: "s3",
    quote: "I will send the revised pricing proposal by Friday.",
    startMs: 20_000,
    speakerLabel: "Speaker 1",
  }],
  memoryCandidates: [{
    id: "m1",
    personName: "Priya",
    kind: "preference",
    text: "Prefers email over calls",
    memoryClass: "transcript_fact",
    confidence: "high",
    segmentId: "s4",
    quote: "Priya mentioned she prefers email over calls.",
    startMs: 30_000,
    speakerLabel: "Speaker 2",
  }],
  decisions: [{
    id: "d1",
    text: "Enterprise plan gets annual billing",
    confidence: "medium",
    segmentId: "s2",
    quote: null,
    startMs: 10_000,
    speakerLabel: "Speaker 2",
  }],
  vectors: { s3: [1, 0, 0], s1: [0, 0, 1] },
});

const HIRING = meeting({
  title: "Hiring catch-up",
  topics: ["Hiring"],
  participants: [["rahul", "Speaker 1"]],
  segments: [
    ["Speaker 1", "We need two backend engineers before the launch."],
    ["Speaker 1", "The interview loop starts next week."],
  ],
  vectors: { s1: [0, 1, 0] },
});

const BUDGET = meeting({
  title: "Budget review",
  topics: ["Budget"],
  participants: [["Speaker 1", "Speaker 1"]],
  segments: [
    ["Speaker 1", "The marketing budget is capped at forty thousand for Q1."],
  ],
});

async function personIdByName(name: string): Promise<string> {
  const row = await database.getFirstAsync<{ id: string }>(
    "SELECT id FROM people WHERE name=? COLLATE NOCASE AND is_placeholder=0", name,
  );
  if (!row) throw new Error(`no person ${name}`);
  return row.id;
}

describe("person knowledge + hybrid search flow", () => {
  beforeEach(() => {
    vi.resetModules();
    database = new NodeSqliteDatabase();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("migrates a v11 database without losing people links and allows duplicate names", async () => {
    const { schema } = await load();
    const legacy = [
      schema.MIGRATION_1, schema.MIGRATION_2, schema.MIGRATION_3, schema.MIGRATION_4,
      schema.MIGRATION_5, schema.MIGRATION_6, schema.MIGRATION_7, schema.MIGRATION_8,
      schema.MIGRATION_9, schema.MIGRATION_10, schema.MIGRATION_11,
    ];
    for (const sql of legacy) await database.execAsync(sql);
    await database.execAsync("PRAGMA user_version = 11; PRAGMA foreign_keys = ON;");
    const now = new Date().toISOString();
    await database.runAsync(
      `INSERT INTO conversations (id,title,main_goal,summary,topics_json,language,duration_ms,raw_transcript,
        clean_transcript,roman_hinglish_transcript,recording_uri,created_at,updated_at)
       VALUES ('conv-1','Old meeting','','','[]','en',0,'','','',NULL,?,?)`, now, now,
    );
    await database.runAsync(
      "INSERT INTO people (id,name,last_interaction_at,updated_at,is_placeholder) VALUES ('p-1','Rahul',?,?,0)", now, now,
    );
    await database.runAsync(
      "INSERT INTO conversation_people (conversation_id,person_id,speaker_label) VALUES ('conv-1','p-1','Speaker 1')",
    );
    await expect(database.runAsync(
      "INSERT INTO people (id,name,last_interaction_at,updated_at,is_placeholder) VALUES ('p-2','rahul',?,?,0)", now, now,
    )).rejects.toThrow(/UNIQUE/);

    const { db, knowledge } = await load();
    await db.getDatabase();

    expect((await database.getFirstAsync<{ user_version: number }>("PRAGMA user_version"))?.user_version).toBe(18);
    // DROP TABLE people must not have cascaded into conversation_people.
    expect(await database.getAllAsync("SELECT person_id FROM conversation_people")).toEqual([{ person_id: "p-1" }]);
    expect((await database.getFirstAsync<{ foreign_keys: number }>("PRAGMA foreign_keys"))?.foreign_keys).toBe(1);
    await database.runAsync(
      "INSERT INTO people (id,name,last_interaction_at,updated_at,is_placeholder) VALUES ('p-2','rahul',?,?,0)", now, now,
    );

    // Existing meetings are backfilled into the knowledge index.
    await knowledge.processKnowledgeQueue();
    expect(await database.getFirstAsync("SELECT status FROM knowledge_index_state WHERE conversation_id='conv-1'"))
      .toEqual({ status: "ready" });
  });

  it("builds and updates each person's knowledge as meetings are saved, matched, renamed and merged", async () => {
    const { conversations, people, search } = await load();

    // 1. Meeting saved -> indexed immediately.
    const pricingId = await conversations.saveConversation(PRICING, null);
    expect(await database.getFirstAsync("SELECT status FROM knowledge_index_state WHERE conversation_id=?", pricingId))
      .toEqual({ status: "ready" });
    const rahulId = await personIdByName("Rahul");
    const priyaId = await personIdByName("Priya");

    const docTypes = await database.getAllAsync<{ doc_type: string; n: number }>(
      "SELECT doc_type, COUNT(*) n FROM knowledge_docs WHERE conversation_id=? GROUP BY doc_type ORDER BY doc_type", pricingId,
    );
    expect(docTypes.map((row) => row.doc_type)).toEqual(["commitment", "decision", "memory", "passage", "summary"]);

    // Graph: Rahul spoke + owns the commitment; Priya is only *mentioned* and the fact is *about* her.
    const edges = await database.getAllAsync<{ relation: string; src_id: string; dst_id: string }>(
      "SELECT relation,src_id,dst_id FROM knowledge_edges WHERE conversation_id=?", pricingId,
    );
    const relationsFor = (personId: string) => [...new Set(edges
      .filter((edge) => edge.src_id === personId || edge.dst_id === personId)
      .map((edge) => edge.relation))].sort();
    expect(relationsFor(rahulId)).toEqual(["owns", "participated_in", "spoke"]);
    expect(relationsFor(priyaId)).toEqual(["about", "mentions"]);
    expect(edges.filter((edge) => edge.relation === "supported_by").length).toBe(3);
    expect(edges.some((edge) => edge.relation === "discusses" && edge.dst_id === "enterprise plan")).toBe(true);

    // 2. Unscoped hybrid search: commitment + its evidence passage rank on top.
    const pricing = await search.hybridSearch({
      question: "What did Rahul promise about pricing?",
      queryVector: { model: "test-embed", vector: [1, 0, 0] },
    });
    expect(pricing[0]?.docType).toBe("commitment");
    expect(pricing[0]?.status).toBe("pending");
    expect(pricing.slice(0, 3).some((item) => item.docType === "passage" && item.text.includes("revised pricing proposal"))).toBe(true);
    expect(pricing.find((item) => item.docType === "passage")?.text).toMatch(/^Rahul: |\nRahul: /);

    // 3. Same name in a new meeting -> same person, knowledge extended.
    const hiringId = await conversations.saveConversation(HIRING, null);
    expect(await personIdByName("Rahul")).toBe(rahulId);
    expect((await people.getPerson(rahulId))?.conversations.map((item) => item.id).sort())
      .toEqual([pricingId, hiringId].sort());

    // 4. Unnamed speaker matched to Rahul (merge) -> their budget talk becomes Rahul's.
    const budgetId = await conversations.saveConversation(BUDGET, null);
    const placeholder = await database.getFirstAsync<{ person_id: string }>(
      "SELECT person_id FROM conversation_people WHERE conversation_id=?", budgetId,
    );
    const rahulScope = { people: [{ id: rahulId, name: "Rahul" }], meetings: [] };
    expect((await search.hybridSearch({ question: "marketing budget", scope: rahulScope }))
      .some((item) => item.conversationId === budgetId)).toBe(false);
    await people.mergePeople(placeholder!.person_id, rahulId);
    const budget = await search.hybridSearch({ question: "marketing budget", scope: rahulScope });
    expect(budget.find((item) => item.conversationId !== "profile")?.conversationId).toBe(budgetId);
    expect(budget.find((item) => item.docType === "passage")?.text).toContain("Rahul: The marketing budget");
    expect(await database.getFirstAsync("SELECT COUNT(*) n FROM people WHERE id=?", placeholder!.person_id)).toEqual({ n: 0 });

    // 5. Rename keeps identity; old name becomes an alias that still resolves and searches.
    await people.updatePerson(rahulId, { name: "Rahul Sharma", relationship: "Account lead", email: "", phone: "", notes: "" });
    expect(await database.getAllAsync("SELECT alias FROM person_aliases WHERE person_id=?", rahulId)).toEqual([{ alias: "Rahul" }]);
    expect(await people.resolvePersonByName(await (await import("../db/database")).getDatabase(), "rahul")).toBe(rahulId);
    const followUp = await conversations.saveConversation(meeting({
      title: "Follow-up",
      participants: [["Rahul", "Speaker 1"]],
      segments: [["Speaker 1", "Proposal is attached."]],
    }), null);
    expect((await people.getPerson(rahulId))?.conversations.some((item) => item.id === followUp)).toBe(true);
    const renamed = await search.hybridSearch({ question: "What did Rahul Sharma promise?" });
    expect(renamed.some((item) => item.docType === "commitment")).toBe(true);
    const fts = await database.getFirstAsync<{ people: string }>(
      "SELECT people FROM knowledge_fts WHERE doc_id=?", `${pricingId}:commitment:c1`,
    );
    expect(fts?.people).toBe("Rahul Sharma Rahul");

    // 6. Different person, same name: refused by default, allowed when confirmed.
    const other = await conversations.saveConversation(meeting({
      title: "Vendor call",
      participants: [["Speaker 1", "Speaker 1"]],
      segments: [["Speaker 1", "Our invoices are due monthly."]],
    }), null);
    const otherPlaceholder = (await database.getFirstAsync<{ person_id: string }>(
      "SELECT person_id FROM conversation_people WHERE conversation_id=?", other,
    ))!.person_id;
    const profile = { name: "Rahul Sharma", relationship: "", email: "", phone: "", notes: "" };
    await expect(people.updatePerson(otherPlaceholder, profile)).rejects.toBeInstanceOf(people.DuplicatePersonNameError);
    await people.updatePerson(otherPlaceholder, profile, { allowDuplicateName: true });
    expect(await database.getFirstAsync("SELECT COUNT(*) n FROM people WHERE name='Rahul Sharma'")).toEqual({ n: 2 });
    // Each Rahul Sharma keeps their own knowledge.
    const vendorScope = { people: [{ id: otherPlaceholder, name: "Rahul Sharma" }], meetings: [] };
    const vendor = await search.hybridSearch({ question: "pricing proposal invoices", scope: vendorScope });
    expect(new Set(vendor.filter((item) => item.conversationId !== "profile").map((item) => item.conversationId)))
      .toEqual(new Set([other]));
  });

  it("applies person and meeting tags as strict filters", async () => {
    const { conversations, search } = await load();
    const pricingId = await conversations.saveConversation(PRICING, null);
    const hiringId = await conversations.saveConversation(HIRING, null);
    const rahulId = await personIdByName("Rahul");
    const priyaId = await personIdByName("Priya");

    const evidence = (items: Awaited<ReturnType<typeof search.hybridSearch>>) =>
      items.filter((item) => item.conversationId !== "profile");

    // Meeting tag: only that meeting, and a generic question still gets its summary.
    const inHiring = evidence(await search.hybridSearch({
      question: "summarize this",
      scope: { people: [], meetings: [{ id: hiringId, title: "Hiring catch-up" }] },
    }));
    expect(inHiring.length).toBeGreaterThan(0);
    expect(inHiring.every((item) => item.conversationId === hiringId)).toBe(true);
    expect(inHiring.some((item) => item.docType === "summary")).toBe(true);

    // Person tag for someone only mentioned: their fact + the passage mentioning them, not Rahul's hiring talk.
    const priya = await search.hybridSearch({
      question: "how should I contact her?",
      scope: { people: [{ id: priyaId, name: "Priya" }], meetings: [] },
    });
    expect(priya[0]?.conversationId).toBe("profile");
    expect(evidence(priya).some((item) => item.docType === "memory" && item.text.includes("Prefers email"))).toBe(true);
    expect(evidence(priya).every((item) => item.conversationId === pricingId)).toBe(true);

    // Person + meeting intersect: Rahul in Hiring never returns pricing evidence.
    const both = evidence(await search.hybridSearch({
      question: "pricing proposal engineers",
      scope: { people: [{ id: rahulId, name: "Rahul" }], meetings: [{ id: hiringId, title: "Hiring catch-up" }] },
    }));
    expect(both.length).toBeGreaterThan(0);
    expect(both.every((item) => item.conversationId === hiringId)).toBe(true);

    // Folder tag: only memories filed in the folder; an empty folder finds nothing (never "everything").
    const folders = await import("../db/folders");
    const hiringFolder = await folders.createFolder("Hiring");
    await folders.setConversationFolders(hiringId, [hiringFolder.id]);
    const inFolder = evidence(await search.hybridSearch({
      question: "pricing proposal engineers interview",
      scope: { people: [], meetings: [], folders: [{ id: hiringFolder.id, name: "Hiring" }] },
    }));
    expect(inFolder.length).toBeGreaterThan(0);
    expect(inFolder.every((item) => item.conversationId === hiringId)).toBe(true);
    const emptyFolder = await folders.createFolder("Empty");
    const none = evidence(await search.hybridSearch({
      question: "pricing proposal",
      scope: { people: [], meetings: [], folders: [{ id: emptyFolder.id, name: "Empty" }] },
    }));
    expect(none).toEqual([]);

    // Question that names a person without a tag: graph boost, no filtering.
    const named = await search.hybridSearch({ question: "What does Priya prefer?" });
    expect(named[0]?.docType).toBe("memory");
  });

  it("keeps the index in sync with review decisions and deletes", async () => {
    const { conversations, commitments, knowledge } = await load();
    const pricingId = await conversations.saveConversation(PRICING, null);
    const commitmentId = `${pricingId}:commitment:c1`;
    const status = async () => (await database.getFirstAsync<{ status: string }>(
      "SELECT status FROM knowledge_docs WHERE id=?", commitmentId,
    ))?.status ?? null;

    expect(await status()).toBe("pending");
    await commitments.setCommitmentApproval(commitmentId, "corrected", { text: "Send pricing deck by Monday" });
    expect(await status()).toBe("confirmed");
    expect(await database.getFirstAsync("SELECT body FROM knowledge_fts WHERE doc_id=?", commitmentId))
      .toEqual({ body: expect.stringContaining("Send pricing deck by Monday") });
    await commitments.setCommitmentApproval(commitmentId, "rejected");
    expect(await status()).toBeNull();

    // Crash recovery / backfill: anything not ready is rebuilt on the next run.
    await database.runAsync("DELETE FROM knowledge_docs");
    await database.runAsync("DELETE FROM knowledge_fts");
    await database.runAsync("UPDATE knowledge_index_state SET status='stale'");
    await knowledge.processKnowledgeQueue();
    expect(await database.getFirstAsync<{ n: number }>("SELECT COUNT(*) n FROM knowledge_fts")).not.toEqual({ n: 0 });

    await conversations.deleteConversation(pricingId);
    for (const table of ["knowledge_docs", "knowledge_fts", "knowledge_edges", "knowledge_index_state"]) {
      expect(await database.getFirstAsync(`SELECT COUNT(*) n FROM ${table}`)).toEqual({ n: 0 });
    }
  });

  it("sends scoped evidence to Ask and answers locally when a scope has nothing", async () => {
    const { conversations, ai, askTurns } = await load();
    const pricingId = await conversations.saveConversation(PRICING, null);
    const rahulId = await personIdByName("Rahul");
    const requests: Array<{ path: string; body: { question?: string; context?: Array<{ id: string; text: string }> } }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
      const path = new URL(url).pathname;
      requests.push({ path, body: JSON.parse(init.body) });
      const payload = path === "/v1/ai/embed"
        ? { model: "test-embed", vector: [1, 0, 0] }
        : { answer: "Rahul will send the revised pricing proposal by Friday.", citations: [] };
      return new Response(JSON.stringify(payload), { status: 200 });
    }));

    const scope = { people: [{ id: rahulId, name: "Rahul" }], meetings: [] };
    const memories = await ai.retrieveMemories("What did he promise on pricing?", scope);
    expect(memories.some((item) => item.conversationId === "analytics")).toBe(false);
    const response = await ai.askGlobalWithContext("What did he promise on pricing?", memories, [], scope);
    expect(response.answer).toContain("Friday");
    const ask = requests.find((request) => request.path === "/v1/ai/ask")!;
    expect(ask.body.context?.[0]).toEqual({ id: "scope:current", text: expect.stringContaining("Rahul") });
    expect(ask.body.context?.some((item) => item.id.startsWith(`${pricingId}:`) && item.text.includes("unconfirmed AI extraction"))).toBe(true);
    expect(ask.body.context?.length).toBeLessThanOrEqual(30);

    // Empty scope result: no model call, explicit "not found".
    requests.length = 0;
    const emptyScope = { people: [], meetings: [{ id: "missing", title: "Nothing" }] };
    const none = await ai.retrieveMemories("pricing", emptyScope);
    expect(none).toEqual([]);
    const local = await ai.askGlobalWithContext("pricing", none, [], emptyScope);
    expect(local.answer).toMatch(/couldn't find anything/);
    expect(requests.some((request) => request.path === "/v1/ai/ask")).toBe(false);

    // Scope is saved with the turn so the thread can show and filter it.
    const turnId = await askTurns.createAskTurn({ question: "What did he promise?", scope });
    const [turn] = await askTurns.listAskTurns(null);
    expect(turn?.id).toBe(turnId);
    expect(turn?.scope).toEqual(scope);
  });
});
