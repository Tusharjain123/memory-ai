/**
 * A memory (one conversation and everything derived from it) as a single
 * portable document, for cloud sync. Search indexes are not included; each
 * device rebuilds them. Audio is not included (device-local files).
 */

type Value = string | number | null;
export type BundleRow = Record<string, Value>;

/** The async subset of expo-sqlite this module needs (also satisfied in tests). */
export type BundleDb = {
  getAllAsync<T>(source: string, ...params: Value[]): Promise<T[]>;
  getFirstAsync<T>(source: string, ...params: Value[]): Promise<T | null>;
  runAsync(source: string, ...params: Value[]): Promise<unknown>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
};

export const BUNDLE_VERSION = 1;

export type MemoryBundle = {
  v: typeof BUNDLE_VERSION;
  conversation: BundleRow;
  segments: BundleRow[];
  decisions: BundleRow[];
  actionItems: BundleRow[];
  commitments: BundleRow[];
  personMemories: BundleRow[];
  review: BundleRow | null;
  links: BundleRow[];
  people: BundleRow[];
  aliases: BundleRow[];
  embeddings: BundleRow[];
};

/** Child tables replaced wholesale when a newer copy arrives. */
const CHILDREN = [
  { key: "segments", table: "transcript_segments", order: "start_ms, id" },
  { key: "decisions", table: "decisions", order: "id" },
  { key: "actionItems", table: "action_items", order: "id" },
  { key: "commitments", table: "commitments", order: "id" },
  { key: "personMemories", table: "person_memories", order: "id" },
  { key: "links", table: "conversation_people", order: "speaker_label, person_id" },
  { key: "embeddings", table: "embeddings", order: "source_type, source_id, model" },
] as const;

/** Device-local or per-device columns that never travel. */
const LOCAL_COLUMNS: Record<string, readonly string[]> = {
  conversations: ["recording_uri"],
  // "Already shown" is per device; the reminder time itself (remind_at) syncs.
  commitments: ["reminded_at"],
  embeddings: ["id"],
  // Recomputed from this device's own meetings with the person.
  people: ["last_interaction_at"],
};

function strip(table: string, row: BundleRow, also: readonly string[] = []): BundleRow {
  const drop = new Set([...(LOCAL_COLUMNS[table] ?? []), ...also]);
  const out: BundleRow = {};
  for (const key of Object.keys(row).sort()) if (!drop.has(key)) out[key] = row[key] ?? null;
  return out;
}

export async function listConversationIds(db: BundleDb): Promise<string[]> {
  const rows = await db.getAllAsync<{ id: string }>("SELECT id FROM conversations ORDER BY id");
  return rows.map((row) => row.id);
}

export async function buildBundle(db: BundleDb, id: string): Promise<MemoryBundle | null> {
  const conversation = await db.getFirstAsync<BundleRow>("SELECT * FROM conversations WHERE id=?", id);
  if (!conversation) return null;
  const children: Record<string, BundleRow[]> = {};
  for (const child of CHILDREN) {
    const rows = await db.getAllAsync<BundleRow>(
      `SELECT * FROM ${child.table} WHERE conversation_id=? ORDER BY ${child.order}`,
      id,
    );
    children[child.key] = rows.map((row) => strip(child.table, row, ["conversation_id"]));
  }
  const review = await db.getFirstAsync<BundleRow>("SELECT * FROM memory_reviews WHERE conversation_id=?", id);
  const personIds = new Set<string>();
  for (const row of [...children.links!, ...children.personMemories!]) {
    if (typeof row.person_id === "string") personIds.add(row.person_id);
  }
  for (const row of children.commitments!) {
    for (const key of ["owner_person_id", "counterparty_person_id"]) {
      if (typeof row[key] === "string") personIds.add(row[key] as string);
    }
  }
  const people: BundleRow[] = [];
  const aliases: BundleRow[] = [];
  for (const personId of [...personIds].sort()) {
    const person = await db.getFirstAsync<BundleRow>("SELECT * FROM people WHERE id=?", personId);
    if (person) people.push(strip("people", person));
    const rows = await db.getAllAsync<BundleRow>(
      "SELECT person_id, alias, created_at FROM person_aliases WHERE person_id=? ORDER BY alias",
      personId,
    );
    aliases.push(...rows.map((row) => strip("person_aliases", row)));
  }
  return {
    v: BUNDLE_VERSION,
    conversation: strip("conversations", conversation),
    segments: children.segments!,
    decisions: children.decisions!,
    actionItems: children.actionItems!,
    commitments: children.commitments!,
    personMemories: children.personMemories!,
    review: review ? strip("memory_reviews", review, ["conversation_id"]) : null,
    links: children.links!,
    people,
    aliases,
    embeddings: children.embeddings!,
  };
}

/** Stable JSON (sorted keys) so equal content always hashes equal. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.keys(value as object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** 64-bit non-cryptographic content hash (cyrb53 pair); only detects change. */
export function contentHash(value: unknown): string {
  const text = canonicalJson(value);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}`;
}

/**
 * The row uploaded to Supabase `memories` for one conversation: its bundle, or
 * a deletion marker when `bundle` is null. Both shapes carry every column, so a
 * batch mixing updates and deletions never sends a column as null.
 */
export function remoteMemoryRow(userId: string, id: string, bundle: MemoryBundle | null, now: string) {
  return {
    user_id: userId,
    id,
    payload: bundle,
    schema_version: bundle ? bundle.v : BUNDLE_VERSION,
    updated_at: now,
    deleted_at: bundle ? null : now,
  };
}

export function isMemoryBundle(value: unknown): value is MemoryBundle {
  const bundle = value as Partial<MemoryBundle> | null;
  return Boolean(
    bundle &&
      bundle.v === BUNDLE_VERSION &&
      bundle.conversation &&
      typeof bundle.conversation.id === "string" &&
      CHILDREN.every((child) => Array.isArray(bundle[child.key])) &&
      Array.isArray(bundle.people) &&
      Array.isArray(bundle.aliases),
  );
}

const columnCache = new Map<string, Set<string>>();

/** Only columns this device's schema has; remote keys never reach SQL unchecked. */
async function columnsOf(db: BundleDb, table: string): Promise<Set<string>> {
  let columns = columnCache.get(table);
  if (!columns) {
    const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
    columns = new Set(rows.map((row) => row.name));
    if (columns.size) columnCache.set(table, columns);
  }
  return columns;
}

async function insertRow(db: BundleDb, table: string, row: BundleRow, verb = "INSERT"): Promise<void> {
  const allowed = await columnsOf(db, table);
  const keys = Object.keys(row).filter((key) => allowed.has(key));
  if (!keys.length) return;
  await db.runAsync(
    `${verb} INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`,
    ...keys.map((key) => row[key] ?? null),
  );
}

/**
 * Makes the local copy of one memory match the bundle, keeping this device's
 * audio file and newer local edits to shared people.
 */
export async function applyBundle(db: BundleDb, bundle: MemoryBundle): Promise<void> {
  const id = String(bundle.conversation.id);
  const occurredAt = String(bundle.conversation.occurred_at ?? bundle.conversation.created_at ?? new Date().toISOString());
  await db.withTransactionAsync(async () => {
    for (const person of bundle.people) {
      const existing = await db.getFirstAsync<{ updated_at: string; last_interaction_at: string }>(
        "SELECT updated_at, last_interaction_at FROM people WHERE id=?",
        String(person.id),
      );
      if (!existing) {
        await insertRow(db, "people", { ...person, last_interaction_at: occurredAt });
        continue;
      }
      if (String(person.updated_at ?? "") > existing.updated_at) {
        const allowed = await columnsOf(db, "people");
        const keys = Object.keys(person).filter((key) => key !== "id" && allowed.has(key));
        if (keys.length) await db.runAsync(
          `UPDATE people SET ${keys.map((key) => `${key}=?`).join(",")} WHERE id=?`,
          ...keys.map((key) => person[key] ?? null),
          String(person.id),
        );
      }
      if (occurredAt > existing.last_interaction_at) {
        await db.runAsync("UPDATE people SET last_interaction_at=? WHERE id=?", occurredAt, String(person.id));
      }
    }
    for (const alias of bundle.aliases) await insertRow(db, "person_aliases", alias, "INSERT OR IGNORE");

    const conversation: BundleRow = { ...bundle.conversation };
    delete conversation.recording_uri;
    if (typeof conversation.external_id === "string") {
      // Another local memory already claims this import id (e.g. the same meeting saved twice).
      const clash = await db.getFirstAsync<{ id: string }>(
        "SELECT id FROM conversations WHERE external_id=? AND id<>?",
        conversation.external_id,
        id,
      );
      if (clash) conversation.external_id = null;
    }
    const exists = await db.getFirstAsync<{ id: string }>("SELECT id FROM conversations WHERE id=?", id);
    if (exists) {
      // UPDATE, not REPLACE: a replace would cascade-delete this device's Ask history.
      const allowed = await columnsOf(db, "conversations");
      const keys = Object.keys(conversation).filter((key) => key !== "id" && allowed.has(key));
      await db.runAsync(
        `UPDATE conversations SET ${keys.map((key) => `${key}=?`).join(",")} WHERE id=?`,
        ...keys.map((key) => conversation[key] ?? null),
        id,
      );
    } else {
      await insertRow(db, "conversations", conversation);
    }

    for (const child of CHILDREN) {
      await db.runAsync(`DELETE FROM ${child.table} WHERE conversation_id=?`, id);
      for (const row of bundle[child.key]) await insertRow(db, child.table, { ...row, conversation_id: id });
    }
    await db.runAsync("DELETE FROM memory_reviews WHERE conversation_id=?", id);
    if (bundle.review) await insertRow(db, "memory_reviews", { ...bundle.review, conversation_id: id });
  });
}

// --- Sync bookkeeping ---------------------------------------------------------

export async function getSyncedHashes(db: BundleDb): Promise<Map<string, string>> {
  const rows = await db.getAllAsync<{ conversation_id: string; hash: string }>(
    "SELECT conversation_id, hash FROM memory_sync",
  );
  return new Map(rows.map((row) => [row.conversation_id, row.hash]));
}

export async function setSyncedHash(db: BundleDb, id: string, hash: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO memory_sync (conversation_id, hash, synced_at) VALUES (?,?,?)
     ON CONFLICT(conversation_id) DO UPDATE SET hash=excluded.hash, synced_at=excluded.synced_at`,
    id,
    hash,
    new Date().toISOString(),
  );
}

export async function forgetSynced(db: BundleDb, id: string): Promise<void> {
  await db.runAsync("DELETE FROM memory_sync WHERE conversation_id=?", id);
}

/** After an account switch or a cloud wipe: treat every memory as never uploaded. */
export async function forgetAllSynced(db: BundleDb): Promise<void> {
  await db.runAsync("DELETE FROM memory_sync");
  await markAllDirty(db);
}

// --- Change tracking (triggers in MIGRATION_19 keep memory_dirty current) ------

export type DirtyMark = { conversationId: string; token: string };

/** Memories changed since a pass last looked at them. */
export async function listDirtyMemories(db: BundleDb): Promise<DirtyMark[]> {
  const rows = await db.getAllAsync<{ conversation_id: string; token: string }>(
    "SELECT conversation_id, token FROM memory_dirty ORDER BY conversation_id",
  );
  return rows.map((row) => ({ conversationId: row.conversation_id, token: row.token }));
}

/** Clears a mark only if nothing wrote to the memory since it was read. */
export async function clearDirty(db: BundleDb, mark: DirtyMark): Promise<void> {
  await db.runAsync("DELETE FROM memory_dirty WHERE conversation_id=? AND token=?", mark.conversationId, mark.token);
}

export async function markAllDirty(db: BundleDb): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO memory_dirty (conversation_id, token)
     SELECT id, lower(hex(randomblob(8))) FROM conversations`,
  );
}
