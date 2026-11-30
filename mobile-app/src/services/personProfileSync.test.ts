/// <reference types="node" />
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PersonProfile, PersonProfileRequest, ProcessedConversation } from "../contracts";
import { NodeSqliteDatabase } from "../test/nodeSqlite";

let database: NodeSqliteDatabase;
vi.mock("expo-sqlite", () => ({ openDatabaseAsync: async () => database }));
vi.mock("expo-crypto", () => ({ randomUUID: () => randomUUID() }));
vi.mock("expo-file-system/legacy", () => ({ deleteAsync: async () => undefined }));
vi.mock("../config/api", () => ({ API_URL: "http://api.test" }));
vi.mock("./apiFetch", () => ({ authHeaders: async () => ({}), authorizedFetch: async () => new Response("{}"), readApiError: async () => new Error("x") }));

function meeting(title: string, people: Array<[string, string]>, at: string): [ProcessedConversation, string] {
  return [{
    schemaVersion: 2, title, mainGoal: "", summary: `${title} summary`, topics: [], language: "en", durationMs: 60_000,
    rawTranscript: "", cleanTranscript: "", romanHinglishTranscript: "",
    participants: people.map(([name, speakerLabel]) => ({ name, speakerLabel })),
    segments: [{ id: "s1", speakerLabel: "Speaker 1", startMs: 0, endMs: 1000, rawText: "Hi", cleanText: "Hi", romanHinglishText: "Hi" }],
    decisions: [], commitments: [], memoryCandidates: [], actionItems: [], embeddings: [],
  } as ProcessedConversation, at];
}

/** A fake AI: the profile summary lists every meeting merged so far, in order. */
function fakeAi() {
  const calls: PersonProfileRequest[] = [];
  const merge = vi.fn(async (request: PersonProfileRequest): Promise<PersonProfile> => {
    calls.push(request);
    const before = request.previous?.summary ? `${request.previous.summary} + ` : "";
    return { summary: `${before}${request.meeting.title}`, about: [], preferences: [], topics: [], openThreads: [] };
  });
  return { calls, merge, deps: { merge, signedIn: () => true } };
}

async function setup() {
  const conversations = await import("../db/conversations");
  const sync = await import("./personProfileSync");
  const profiles = await import("../db/personProfiles");
  const save = async ([result, at]: [ProcessedConversation, string]) => conversations.saveConversation(result, null, undefined, { occurredAt: at });
  return { conversations, sync, profiles, save };
}
const idOf = async (name: string) => (await database.getFirstAsync<{ id: string }>("SELECT id FROM people WHERE name=? AND is_placeholder=0", name))!.id;

describe("person profile updates", () => {
  beforeEach(() => {
    vi.resetModules();
    database = new NodeSqliteDatabase();
  });

  it("merges each meeting once, oldest first, building on the previous profile", async () => {
    const { sync, profiles, save } = await setup();
    await save(meeting("Second", [["Priya", "Speaker 1"]], "2026-11-10T10:00:00Z"));
    await save(meeting("First", [["Priya", "Speaker 1"]], "2026-11-01T10:00:00Z"));
    const priya = await idOf("Priya");
    const ai = fakeAi();

    await sync.refreshPersonProfile(priya, ai.deps);
    expect(ai.calls.map((call) => call.meeting.title)).toEqual(["First", "Second"]);
    expect(ai.calls[0]!.previous).toBeNull();
    expect(ai.calls[1]!.previous?.summary).toBe("First");
    expect((await profiles.getPersonProfile(priya))!.profile.summary).toBe("First + Second");

    // Nothing new: no AI call.
    await sync.refreshPersonProfile(priya, ai.deps);
    expect(ai.merge).toHaveBeenCalledTimes(2);

    // A new meeting is merged on top.
    await save(meeting("Third", [["Priya", "Speaker 1"]], "2026-11-20T10:00:00Z"));
    await sync.refreshPersonProfile(priya, ai.deps);
    expect(ai.calls.at(-1)!.meeting.title).toBe("Third");
    expect((await profiles.getPersonProfile(priya))!.profile.summary).toBe("First + Second + Third");

    // The profile is indexed so Ask can find it.
    const doc = await database.getFirstAsync<{ text: string }>("SELECT text FROM knowledge_docs WHERE id=?", `profile:${priya}`);
    expect(doc?.text).toContain("First + Second + Third");
  });

  it("rebuilds without a meeting that was deleted", async () => {
    const { sync, profiles, conversations, save } = await setup();
    const first = await save(meeting("First", [["Priya", "Speaker 1"]], "2026-11-01T10:00:00Z"));
    await save(meeting("Second", [["Priya", "Speaker 1"]], "2026-11-10T10:00:00Z"));
    const priya = await idOf("Priya");
    const ai = fakeAi();
    await sync.refreshPersonProfile(priya, ai.deps);

    await conversations.deleteConversation(first);
    await sync.refreshPersonProfile(priya, ai.deps);
    expect((await profiles.getPersonProfile(priya))!.profile.summary).toBe("Second");
  });

  it("keeps finished work and reports the error when a merge fails", async () => {
    const { sync, profiles, save } = await setup();
    await save(meeting("First", [["Priya", "Speaker 1"]], "2026-11-01T10:00:00Z"));
    await save(meeting("Second", [["Priya", "Speaker 1"]], "2026-11-10T10:00:00Z"));
    const priya = await idOf("Priya");
    let n = 0;
    const merge = vi.fn(async (request: PersonProfileRequest) => {
      n += 1;
      if (n === 2) throw new Error("Not enough tokens");
      return { summary: request.meeting.title, about: [], preferences: [], topics: [], openThreads: [] };
    });
    await sync.refreshPersonProfile(priya, { merge, signedIn: () => true });
    expect(sync.profileStatus(priya)).toEqual({ state: "error", message: "Not enough tokens" });
    expect((await profiles.getPersonProfile(priya))!.covered).toHaveLength(1);
  });

  it("skips unnamed speakers and waits for sign-in", async () => {
    const { sync, save } = await setup();
    const id = await save(meeting("Call", [["Speaker 2", "Speaker 2"], ["Priya", "Speaker 1"]], "2026-11-01T10:00:00Z"));
    const placeholder = (await database.getFirstAsync<{ person_id: string }>(
      "SELECT cp.person_id FROM conversation_people cp JOIN people p ON p.id=cp.person_id WHERE cp.conversation_id=? AND p.is_placeholder=1", id,
    ))!.person_id;
    const ai = fakeAi();
    await sync.refreshPersonProfile(placeholder, ai.deps);
    expect(ai.merge).not.toHaveBeenCalled();

    const priya = await idOf("Priya");
    await sync.refreshPersonProfile(priya, { merge: ai.merge, signedIn: () => false });
    expect(ai.merge).not.toHaveBeenCalled();
    expect(sync.profileStatus(priya).state).toBe("error");
  });

  it("announces saved conversations", async () => {
    const { conversations, save } = await setup();
    const seen: string[] = [];
    conversations.onConversationSaved((id) => seen.push(id));
    const id = await save(meeting("Call", [["Priya", "Speaker 1"]], "2026-11-01T10:00:00Z"));
    expect(seen).toEqual([id]);
  });
});
