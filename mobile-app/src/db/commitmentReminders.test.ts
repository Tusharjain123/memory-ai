/// <reference types="node" />
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProcessedConversation } from "../contracts";
import { NodeSqliteDatabase } from "../test/nodeSqlite";

let database: NodeSqliteDatabase;
vi.mock("expo-sqlite", () => ({ openDatabaseAsync: async () => database }));
vi.mock("expo-crypto", () => ({ randomUUID: () => randomUUID() }));
vi.mock("expo-file-system/legacy", () => ({ deleteAsync: async () => undefined }));
vi.mock("../config/api", () => ({ API_URL: "http://api.test" }));
vi.mock("../services/apiFetch", () => ({ authHeaders: async () => ({}), readApiError: async () => new Error("x") }));

const meeting = {
  schemaVersion: 2, title: "Standup", mainGoal: "Plan", summary: "Plan the week", topics: [], language: "en",
  durationMs: 10_000, rawTranscript: "", cleanTranscript: "", romanHinglishTranscript: "",
  participants: [{ name: "Priya Shah", speakerLabel: "Speaker 1" }],
  segments: [{ id: "s1", speakerLabel: "Speaker 1", startMs: 0, endMs: 9_000, rawText: "I'll send it", cleanText: "I'll send it", romanHinglishText: "I'll send it" }],
  decisions: [], memoryCandidates: [], actionItems: [], embeddings: [],
  commitments: [
    { id: "p1", text: "Send the release notes", direction: "i_owe", ownerName: null, counterpartyName: "Priya Shah", dueAt: null, confidence: "high", status: "proposed", segmentId: "s1", quote: null, startMs: 0, speakerLabel: "Speaker 1" },
    { id: "p2", text: "Review the deck", direction: "they_owe", ownerName: "Priya Shah", counterpartyName: null, dueAt: null, confidence: "high", status: "proposed", segmentId: "s1", quote: null, startMs: 0, speakerLabel: "Speaker 1" },
  ],
} as unknown as ProcessedConversation;

async function setup() {
  const conversations = await import("./conversations");
  const commitments = await import("./commitments");
  const conversationId = await conversations.saveConversation(meeting, null);
  await database.runAsync("UPDATE commitments SET approval_status='approved'");
  const ids = (await database.getAllAsync<{ id: string; text: string }>("SELECT id, text FROM commitments ORDER BY text"))
    .reduce<Record<string, string>>((map, row) => ({ ...map, [row.text]: row.id }), {});
  return { commitments, conversationId, notes: ids["Send the release notes"]!, deck: ids["Review the deck"]! };
}

describe("promise reminders", () => {
  beforeEach(() => {
    vi.resetModules();
    database = new NodeSqliteDatabase();
  });

  it("migrates to v17 with reminder columns", async () => {
    const { getDatabase } = await import("./database");
    const db = await getDatabase();
    expect((await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version"))?.user_version).toBe(17);
    const columns = (await db.getAllAsync<{ name: string }>("PRAGMA table_info(commitments)")).map((column) => column.name);
    expect(columns).toEqual(expect.arrayContaining(["remind_at", "reminded_at"]));
  });

  it("sets, lists and clears reminders, and tells listeners", async () => {
    const { commitments, notes, deck } = await setup();
    const changed = vi.fn();
    commitments.onCommitmentsChanged(changed);

    await commitments.setCommitmentReminder(deck, "2026-12-02T03:30:00.000Z");
    await commitments.setCommitmentReminder(notes, "2026-12-01T03:30:00.000Z");
    expect(changed).toHaveBeenCalledTimes(2);

    const list = await commitments.listReminders();
    expect(list.map((item) => [item.text, item.remindAt])).toEqual([
      ["Send the release notes", "2026-12-01T03:30:00.000Z"],
      ["Review the deck", "2026-12-02T03:30:00.000Z"],
    ]);
    expect(list[0]!.personName).toBe("Priya Shah");
    expect((await commitments.listCommitments("open")).find((item) => item.id === notes)?.remindAt).toBe("2026-12-01T03:30:00.000Z");

    await commitments.setCommitmentReminder(deck, null);
    expect((await commitments.listReminders()).map((item) => item.id)).toEqual([notes]);
    await expect(commitments.setCommitmentReminder(notes, "not a date")).rejects.toThrow(/Invalid/);
  });

  it("only open promises ring; completing keeps the time so Undo restores it", async () => {
    const { commitments, notes } = await setup();
    await commitments.setCommitmentReminder(notes, "2026-12-01T03:30:00.000Z");
    await commitments.setCommitmentStatus(notes, "completed");
    expect(await commitments.listReminders()).toEqual([]);
    await commitments.setCommitmentStatus(notes, "proposed");
    expect((await commitments.listReminders()).map((item) => item.remindAt)).toEqual(["2026-12-01T03:30:00.000Z"]);
  });

  it("marks a reminder shown on this device and re-arms it when the time changes", async () => {
    const { commitments, notes } = await setup();
    await commitments.setCommitmentReminder(notes, "2026-12-01T03:30:00.000Z");
    await commitments.markReminderShown(notes, new Date("2026-12-01T03:30:05.000Z"));
    expect((await commitments.listReminders())[0]!.remindedAt).toBe("2026-12-01T03:30:05.000Z");
    await commitments.setCommitmentReminder(notes, "2026-12-03T03:30:00.000Z");
    expect((await commitments.listReminders())[0]!.remindedAt).toBeNull();
  });

  it("syncs the reminder time but never this device's 'already shown' mark", async () => {
    const { commitments, conversationId, notes } = await setup();
    await commitments.setCommitmentReminder(notes, "2026-12-01T03:30:00.000Z");
    await commitments.markReminderShown(notes);
    const { getDatabase } = await import("./database");
    const { buildBundle } = await import("./memoryBundles");
    const bundle = await buildBundle(await getDatabase(), conversationId);
    const row = (bundle!.commitments as Array<Record<string, unknown>>).find((item) => item.id === notes)!;
    expect(row.remind_at).toBe("2026-12-01T03:30:00.000Z");
    expect(row).not.toHaveProperty("reminded_at");
  });
});
