import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  applyBundle,
  buildBundle,
  clearDirty,
  contentHash,
  forgetAllSynced,
  listDirtyMemories,
  isMemoryBundle,
  remoteMemoryRow,
  type BundleDb,
} from "./memoryBundles";
import * as schema from "./schema";

type Value = string | number | null;

/** expo-sqlite's async API over node's built-in SQLite, with the app's real migrations. */
function openDb(): BundleDb {
  const db = new DatabaseSync(":memory:");
  for (let version = 1; version <= schema.SCHEMA_VERSION; version += 1) {
    const sql = (schema as Record<string, unknown>)[`MIGRATION_${version}`] as string;
    if (version === 12) db.exec("PRAGMA foreign_keys = OFF");
    db.exec(sql);
    if (version === 12) db.exec("PRAGMA foreign_keys = ON");
  }
  return {
    async getAllAsync<T>(source: string, ...params: Value[]) {
      return db.prepare(source).all(...params) as T[];
    },
    async getFirstAsync<T>(source: string, ...params: Value[]) {
      return (db.prepare(source).get(...params) as T | undefined) ?? null;
    },
    async runAsync(source: string, ...params: Value[]) {
      return db.prepare(source).run(...params);
    },
    async withTransactionAsync(task: () => Promise<void>) {
      db.exec("BEGIN");
      try {
        await task();
        db.exec("COMMIT");
      } catch (cause) {
        db.exec("ROLLBACK");
        throw cause;
      }
    },
  };
}

const T0 = "2026-11-20T10:00:00.000Z";

async function seed(db: BundleDb, id = "conv-1", recordingUri: string | null = "file:///phone/a.m4a") {
  await db.runAsync(
    `INSERT INTO conversations (id,title,main_goal,summary,topics_json,language,duration_ms,raw_transcript,
      clean_transcript,roman_hinglish_transcript,recording_uri,created_at,updated_at,source,external_id,occurred_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, "Weekly sync", "Plan launch", "We agreed to ship.", "[\"launch\"]", "en", 60_000, "raw", "clean", "roman",
    recordingUri, T0, T0, "recording", `meeting_recording:${id}`, T0,
  );
  await db.runAsync(
    "INSERT OR IGNORE INTO people (id,name,last_interaction_at,updated_at,is_placeholder) VALUES (?,?,?,?,0)",
    "person-priya", "Priya", T0, T0,
  );
  await db.runAsync("INSERT OR IGNORE INTO person_aliases (person_id,alias,created_at) VALUES (?,?,?)", "person-priya", "PK", T0);
  await db.runAsync("INSERT INTO conversation_people VALUES (?,?,?)", id, "person-priya", "Speaker 1");
  await db.runAsync(
    "INSERT INTO transcript_segments VALUES (?,?,?,?,?,?,?,?)",
    `${id}:seg-1`, id, "Speaker 1", 0, 4_000, "hello", "Hello.", "hello",
  );
  await db.runAsync(
    `INSERT INTO commitments (id,conversation_id,text,direction,owner_person_id,counterparty_person_id,confidence,
      status,memory_class,approval_status,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    `${id}:c1`, id, "Send deck by Fri", "they_owe", "person-priya", null, "high", "proposed", "explicit", "approved", T0, T0,
  );
  await db.runAsync(
    "INSERT INTO embeddings (conversation_id,source_type,source_id,text,vector_json,model) VALUES (?,?,?,?,?,?)",
    id, "segment", `${id}:seg-1`, "Hello.", "[0.1,0.2]", "m1",
  );
  await db.runAsync("INSERT INTO memory_reviews VALUES (?,?,?,?)", id, 0, T0, T0);
}

describe("memory bundles", () => {
  it("copies a memory to another device exactly, without the audio path", async () => {
    const phone = openDb();
    const desktop = openDb();
    await seed(phone);
    const bundle = (await buildBundle(phone, "conv-1"))!;
    expect(isMemoryBundle(bundle)).toBe(true);
    expect(bundle.conversation.recording_uri).toBeUndefined();
    expect(bundle.people).toHaveLength(1);

    await applyBundle(desktop, bundle);
    const copied = (await buildBundle(desktop, "conv-1"))!;
    expect(contentHash(copied)).toBe(contentHash(bundle));
    expect(await desktop.getFirstAsync("SELECT recording_uri FROM conversations")).toEqual({ recording_uri: null });
  });

  it("updates in place, keeping this device's audio and Ask history", async () => {
    const phone = openDb();
    const desktop = openDb();
    await seed(phone);
    await seed(desktop, "conv-1", "file:///desktop/a.flac");
    await desktop.runAsync(
      "INSERT INTO ask_turns (id,conversation_id,question,created_at,updated_at) VALUES ('ask-1','conv-1','what?',?,?)", T0, T0,
    );
    await phone.runAsync("UPDATE conversations SET title='Renamed' WHERE id='conv-1'");
    await phone.runAsync("DELETE FROM commitments");

    await applyBundle(desktop, (await buildBundle(phone, "conv-1"))!);
    expect(await desktop.getFirstAsync("SELECT title, recording_uri FROM conversations")).toEqual({
      title: "Renamed",
      recording_uri: "file:///desktop/a.flac",
    });
    expect(await desktop.getAllAsync("SELECT id FROM commitments")).toEqual([]);
    expect(await desktop.getAllAsync("SELECT id FROM ask_turns")).toEqual([{ id: "ask-1" }]);
  });

  it("keeps a newer local edit to a shared person", async () => {
    const phone = openDb();
    const desktop = openDb();
    await seed(phone);
    await seed(desktop);
    await desktop.runAsync("UPDATE people SET name='Priya K', updated_at='2026-11-21T00:00:00.000Z'");
    await applyBundle(desktop, (await buildBundle(phone, "conv-1"))!);
    expect(await desktop.getFirstAsync("SELECT name FROM people")).toEqual({ name: "Priya K" });
  });

  it("ignores columns this device doesn't have and an import id another memory owns", async () => {
    const phone = openDb();
    const desktop = openDb();
    await seed(phone);
    await seed(desktop, "conv-local");
    await desktop.runAsync("UPDATE conversations SET external_id='meeting_recording:conv-1'");
    const bundle = (await buildBundle(phone, "conv-1"))!;
    bundle.conversation["evil) VALUES (1); DROP TABLE people; --"] = "x";
    await applyBundle(desktop, bundle);
    expect(await desktop.getAllAsync("SELECT id, external_id FROM conversations ORDER BY id")).toEqual([
      { id: "conv-1", external_id: null },
      { id: "conv-local", external_id: "meeting_recording:conv-1" },
    ]);
    expect(await desktop.getAllAsync("SELECT count(*) AS n FROM people")).toEqual([{ n: 1 }]);
  });

  it("hashes by content, not key order", () => {
    expect(contentHash({ a: 1, b: [1, { c: 2, d: null }] })).toBe(contentHash({ b: [1, { d: null, c: 2 }], a: 1 }));
    expect(contentHash({ a: 1 })).not.toBe(contentHash({ a: 2 }));
  });
});

describe("remoteMemoryRow", () => {
  it("gives deletions and updates the same columns, so mixed upload batches never send nulls", () => {
    const bundle = { v: 1 } as Parameters<typeof remoteMemoryRow>[2];
    const live = remoteMemoryRow("u", "a", bundle, "t");
    const deleted = remoteMemoryRow("u", "b", null, "t");
    expect(Object.keys(deleted).sort()).toEqual(Object.keys(live).sort());
    expect(deleted.schema_version).toBe(1);
    expect(deleted).toMatchObject({ payload: null, deleted_at: "t" });
    expect(live).toMatchObject({ deleted_at: null, schema_version: 1 });
  });
});

describe("same memory saved on two devices", () => {
  it("merges into the one local memory instead of duplicating it", async () => {
    const phone = openDb();
    const laptop = openDb();
    // Both saved the same delivery, so both have the same (deterministic) id.
    await seed(phone, "shared-id");
    await seed(laptop, "shared-id", null);
    await phone.runAsync("UPDATE conversations SET title='Phone title' WHERE id='shared-id'");

    await applyBundle(laptop, (await buildBundle(phone, "shared-id"))!);

    expect(await laptop.getAllAsync("SELECT id, title FROM conversations")).toEqual([{ id: "shared-id", title: "Phone title" }]);
    expect(await laptop.getAllAsync("SELECT id FROM transcript_segments")).toHaveLength(1);
    expect(await laptop.getAllAsync("SELECT id FROM commitments")).toHaveLength(1);
  });
});

describe("memory change tracking", () => {
  async function dirtyIds(db: BundleDb) {
    return (await listDirtyMemories(db)).map((mark) => mark.conversationId);
  }

  async function settle(db: BundleDb) {
    for (const mark of await listDirtyMemories(db)) await clearDirty(db, mark);
  }

  it("marks a memory when it or any row of its bundle changes", async () => {
    const db = openDb();
    await seed(db, "conv-1");
    await seed(db, "conv-2");
    expect(await dirtyIds(db)).toEqual(["conv-1", "conv-2"]);
    await settle(db);
    expect(await dirtyIds(db)).toEqual([]);

    await db.runAsync("UPDATE transcript_segments SET clean_text='Hi.' WHERE conversation_id='conv-2'");
    expect(await dirtyIds(db)).toEqual(["conv-2"]);
    await settle(db);
    await db.runAsync("UPDATE conversations SET title='Renamed' WHERE id='conv-1'");
    await db.runAsync("DELETE FROM memory_reviews WHERE conversation_id='conv-2'");
    expect(await dirtyIds(db)).toEqual(["conv-1", "conv-2"]);
  });

  it("marks every memory that mentions a person whose shared details change", async () => {
    const db = openDb();
    await seed(db, "conv-1");
    await seed(db, "conv-2");
    await settle(db);

    // Device-local only: no upload needed.
    await db.runAsync("UPDATE people SET last_interaction_at='2026-12-01' WHERE id='person-priya'");
    expect(await dirtyIds(db)).toEqual([]);

    await db.runAsync("UPDATE people SET name='Priya K' WHERE id='person-priya'");
    expect(await dirtyIds(db)).toEqual(["conv-1", "conv-2"]);
    await settle(db);
    await db.runAsync("INSERT INTO person_aliases (person_id,alias,created_at) VALUES ('person-priya','PKay',?)", T0);
    expect(await dirtyIds(db)).toEqual(["conv-1", "conv-2"]);
  });

  it("keeps a mark that was rewritten after the pass read it", async () => {
    const db = openDb();
    await seed(db, "conv-1");
    const [seen] = await listDirtyMemories(db);
    await db.runAsync("UPDATE conversations SET summary='Edited mid-upload' WHERE id='conv-1'");
    await clearDirty(db, seen!);
    expect(await dirtyIds(db)).toEqual(["conv-1"]);
  });

  it("marks everything again after an account switch", async () => {
    const db = openDb();
    await seed(db, "conv-1");
    await settle(db);
    await forgetAllSynced(db);
    expect(await dirtyIds(db)).toEqual(["conv-1"]);
  });

  it("covers every shared people column (update the trigger when people gains one)", async () => {
    const db = openDb();
    const columns = (await db.getAllAsync<{ name: string }>("PRAGMA table_info(people)")).map((row) => row.name).sort();
    expect(columns).toEqual(
      ["email", "id", "is_placeholder", "last_interaction_at", "name", "notes", "phone", "relationship", "updated_at"],
    );
  });
});
