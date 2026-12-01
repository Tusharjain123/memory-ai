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

function meeting(title: string, people: Array<[string, string]>, lines: Array<[string, string]>, topics: string[], extra: Partial<ProcessedConversation> = {}): ProcessedConversation {
  const segments = lines.map(([speakerLabel, text], i) => ({ id: `s${i + 1}`, speakerLabel, startMs: i * 10_000, endMs: i * 10_000 + 9_000, rawText: text, cleanText: text, romanHinglishText: text }));
  return {
    schemaVersion: 2, title, mainGoal: `Discuss ${title}`, summary: `${title} summary`, topics, language: "en",
    durationMs: segments.length * 10_000, rawTranscript: "", cleanTranscript: "", romanHinglishTranscript: "",
    participants: people.map(([name, speakerLabel]) => ({ name, speakerLabel })), segments,
    decisions: [], commitments: [], memoryCandidates: [], actionItems: [], embeddings: [], ...extra,
  } as ProcessedConversation;
}

async function load() {
  return {
    conversations: await import("./conversations"),
    people: await import("./people"),
    notes: await import("./personNotes"),
    graph: await import("./personGraph"),
    memories: await import("./personMemories"),
    search: await import("../search/knowledgeSearch"),
    knowledge: await import("./knowledge"),
  };
}

async function idOf(name: string): Promise<string> {
  const row = await database.getFirstAsync<{ id: string }>("SELECT id FROM people WHERE name=? AND is_placeholder=0", name);
  return row!.id;
}

describe("person knowledge base and map", () => {
  beforeEach(() => {
    vi.resetModules();
    database = new NodeSqliteDatabase();
  });

  it("deletes a person but keeps their conversations, with the speaker unnamed again", async () => {
    const { conversations, people, notes, search, knowledge } = await load();
    const conversationId = await conversations.saveConversation(
      meeting("Planning", [["Priya Shah", "Speaker 1"], ["Arjun Rao", "Speaker 2"]], [["Speaker 1", "Hi."], ["Speaker 2", "Hello."]], ["Roadmap"]),
      null,
    );
    await knowledge.processKnowledgeQueue();
    const priya = await idOf("Priya Shah");
    const arjun = await idOf("Arjun Rao");
    const note = await notes.addPersonNote(priya, "Prefers WhatsApp over email", "preference");

    await people.deletePerson(priya);

    expect(await database.getFirstAsync("SELECT id FROM people WHERE id=?", priya)).toBeNull();
    expect(await database.getFirstAsync("SELECT id FROM person_notes WHERE person_id=?", priya)).toBeNull();
    // The conversation stays; Priya's speaker is an unnamed placeholder again, Arjun is untouched.
    expect(await database.getFirstAsync("SELECT id FROM conversations WHERE id=?", conversationId)).not.toBeNull();
    const speaker1 = await database.getFirstAsync<{ is_placeholder: number }>(
      `SELECT p.is_placeholder FROM conversation_people cp JOIN people p ON p.id=cp.person_id
       WHERE cp.conversation_id=? AND cp.speaker_label='Speaker 1'`,
      conversationId,
    );
    expect(speaker1?.is_placeholder).toBe(1);
    expect(await idOf("Arjun Rao")).toBe(arjun);
    // Her note no longer shows up in Ask.
    const found = await search.hybridSearch({ question: "whatsapp over email" });
    expect(found.some((item) => item.id === note.id)).toBe(false);
  });

  it("adds, edits and deletes your notes, and Ask finds them", async () => {
    const { conversations, notes, search, knowledge } = await load();
    await conversations.saveConversation(meeting("Standup", [["Priya Shah", "Speaker 1"]], [["Speaker 1", "Morning."]], ["Release"]), null);
    await knowledge.processKnowledgeQueue();
    const priya = await idOf("Priya Shah");

    const note = await notes.addPersonNote(priya, "  Prefers   WhatsApp over email ", "preference");
    expect(note.text).toBe("Prefers WhatsApp over email");
    await expect(notes.addPersonNote(priya, "   ")).rejects.toThrow();

    const found = await search.hybridSearch({ question: "how does she like to be contacted on whatsapp" });
    expect(found.some((item) => item.id === note.id)).toBe(true);
    // Also when the question is tagged with her.
    const scoped = await search.hybridSearch({ question: "whatsapp", scope: { people: [{ id: priya, name: "Priya Shah" }], meetings: [] } });
    expect(scoped.some((item) => item.id === note.id)).toBe(true);

    await notes.updatePersonNote(note.id, { text: "Prefers Signal now" });
    expect((await notes.listPersonNotes(priya))[0]!.text).toBe("Prefers Signal now");
    expect((await search.hybridSearch({ question: "whatsapp" })).some((item) => item.id === note.id)).toBe(false);
    expect((await search.hybridSearch({ question: "signal" })).some((item) => item.id === note.id)).toBe(true);

    await notes.deletePersonNote(note.id);
    expect(await notes.listPersonNotes(priya)).toEqual([]);
    expect(await database.getFirstAsync("SELECT id FROM knowledge_docs WHERE id=?", note.id)).toBeNull();
  });

  it("moves notes when people are merged", async () => {
    const { conversations, people, notes } = await load();
    await conversations.saveConversation(meeting("A", [["Priya", "Speaker 1"]], [["Speaker 1", "Hi"]], []), null);
    await conversations.saveConversation(meeting("B", [["Priya Shah", "Speaker 1"]], [["Speaker 1", "Hi"]], []), null);
    const short = await idOf("Priya");
    const full = await idOf("Priya Shah");
    await notes.addPersonNote(short, "Daughter is Aarav");
    await people.mergePeople(short, full);
    expect((await notes.listPersonNotes(full)).map((note) => note.text)).toEqual(["Daughter is Aarav"]);
    const edge = await database.getFirstAsync<{ dst_id: string }>("SELECT dst_id FROM knowledge_edges WHERE conversation_id='person-notes'");
    expect(edge?.dst_id).toBe(full);
  });

  it("builds the person-centred map", async () => {
    const { conversations, notes, graph } = await load();
    await conversations.saveConversation(meeting("Standup", [["Priya Shah", "Speaker 1"], ["Arjun Mehta", "Speaker 2"]],
      [["Speaker 1", "We ship Friday."], ["Speaker 2", "Agreed."]], ["Release", "Android"], {
        commitments: [{ id: "c1", text: "Send release notes", direction: "they_owe", ownerName: "Priya Shah", counterpartyName: null, dueAt: null, confidence: "high", status: "proposed", segmentId: "s1", quote: null, startMs: 0, speakerLabel: "Speaker 1" }],
      } as Partial<ProcessedConversation>), null);
    await conversations.saveConversation(meeting("Design review", [["Priya Shah", "Speaker 1"], ["Speaker 2", "Speaker 2"]],
      [["Speaker 1", "Onboarding is long."]], ["Onboarding", "Release"]), null);
    const priya = await idOf("Priya Shah");
    await notes.addPersonNote(priya, "Prefers WhatsApp");

    // Approve the promise so it counts as kept.
    await database.runAsync("UPDATE commitments SET approval_status='approved'");

    const map = (await graph.getPersonGraph(priya))!;
    const byType = (type: string) => map.nodes.filter((node) => node.type === type).map((node) => node.label).sort();
    expect(byType("person")).toEqual(["Priya Shah"]);
    expect(byType("conversation")).toEqual(["Design review", "Standup"]);
    expect(byType("topic")).toEqual(["Android", "Onboarding", "Release"]);
    expect(byType("other")).toEqual(["Arjun Mehta"]); // the unnamed "Speaker 2" is not a person node
    expect(byType("note")).toEqual(["Prefers WhatsApp"]);
    expect(byType("promise")).toEqual(["Send release notes"]);

    const standup = map.nodes.find((node) => node.label === "Standup")!;
    expect(standup.detail).toBe("Standup summary");
    const ids = new Set(map.nodes.map((node) => node.id));
    expect(map.links.every((link) => ids.has(link.source) && ids.has(link.target))).toBe(true);
    // Release is shared by both conversations.
    expect(map.links.filter((link) => link.source === "topic:release")).toHaveLength(2);
    expect(await graph.getPersonGraph("missing")).toBeNull();
  });
});
