/// <reference types="node" />
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NodeSqliteDatabase } from "../test/nodeSqlite";

let database: NodeSqliteDatabase;
vi.mock("expo-sqlite", () => ({ openDatabaseAsync: async () => database }));
vi.mock("expo-crypto", () => ({ randomUUID: () => randomUUID() }));
vi.mock("expo-file-system/legacy", () => ({ deleteAsync: async () => undefined }));
vi.mock("../config/api", () => ({ API_URL: "http://api.test" }));
vi.mock("../services/apiFetch", () => ({ authHeaders: async () => ({}), readApiError: async () => new Error("x") }));

describe("Ask chats", () => {
  beforeEach(() => {
    vi.resetModules();
    database = new NodeSqliteDatabase();
  });

  it("keeps questions asked before chats existed as one 'Earlier questions' chat", async () => {
    const schema = await import("./schema");
    // A v13 database with two global questions and one per-memory question.
    for (const migration of [schema.MIGRATION_1, schema.MIGRATION_2, schema.MIGRATION_3, schema.MIGRATION_4, schema.MIGRATION_5,
      schema.MIGRATION_6, schema.MIGRATION_7, schema.MIGRATION_8, schema.MIGRATION_9, schema.MIGRATION_10, schema.MIGRATION_11,
      schema.MIGRATION_12, schema.MIGRATION_13]) await database.execAsync(migration);
    await database.execAsync("PRAGMA user_version = 13");
    await database.execAsync(`INSERT INTO conversations (id,title,summary,created_at,updated_at,duration_ms,recording_uri,raw_transcript,clean_transcript,roman_hinglish_transcript,topics_json,language,main_goal)
      VALUES ('c1','Call','',  '2026-11-01','2026-11-01',0,NULL,'','','','[]','en','')`).catch(() => undefined);
    await database.execAsync(`INSERT INTO ask_turns (id,conversation_id,question,created_at,updated_at) VALUES
      ('t1',NULL,'What did I promise?','2026-11-01T10:00:00Z','2026-11-01T10:00:00Z'),
      ('t2',NULL,'And Priya?','2026-11-02T10:00:00Z','2026-11-02T10:00:00Z')`);

    const askTurns = await import("./askTurns");
    const chats = await askTurns.listAskChats();
    expect(chats).toEqual([expect.objectContaining({ id: "earlier-questions", title: "Earlier questions", turnCount: 2 })]);
    expect((await askTurns.listChatTurns("earlier-questions")).map((turn) => turn.id)).toEqual(["t1", "t2"]);
  });

  it("creates, orders, renames and deletes chats", async () => {
    const askTurns = await import("./askTurns");
    const changes = vi.fn();
    askTurns.onAskChatsChanged(changes);

    const first = await askTurns.createAskChat("What did we decide about the launch date with the design team last week?");
    await askTurns.createAskTurn({ chatId: first, question: "What did we decide about the launch date?" });
    const second = await askTurns.createAskChat("Brief me on Priya");
    await askTurns.createAskTurn({ chatId: second, question: "Brief me on Priya" });

    let chats = await askTurns.listAskChats();
    expect(chats.map((chat) => chat.id)).toEqual([second, first]); // most recent first
    expect(chats[1]!.title.endsWith("…")).toBe(true);
    expect(chats[1]!.title.length).toBeLessThanOrEqual(61);

    // Asking again in the older chat moves it to the top.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await askTurns.createAskTurn({ chatId: first, question: "Who owns it?" });
    chats = await askTurns.listAskChats();
    expect(chats[0]!.id).toBe(first);
    expect(chats[0]!.turnCount).toBe(2);

    await askTurns.renameAskChat(first, "  Launch   plan ");
    expect((await askTurns.listAskChats())[0]!.title).toBe("Launch plan");

    await askTurns.deleteAskChat(first);
    expect((await askTurns.listAskChats()).map((chat) => chat.id)).toEqual([second]);
    expect(await askTurns.listChatTurns(first)).toEqual([]);
    expect(changes).toHaveBeenCalled();
  });

  it("names a chat after its first question", async () => {
    const { chatTitleFrom } = await import("./askTurns");
    expect(chatTitleFrom("  What   did I promise? ")).toBe("What did I promise?");
    expect(chatTitleFrom("")).toBe("New chat");
  });
});
