import type { PersonProfile, PersonProfileMeeting } from "../contracts";
import { getDatabase } from "./database";

/**
 * Stored living profiles (one per person) and the meeting inputs that build
 * them. The AI call itself lives in services/personProfileSync.
 */
export type StoredProfile = { profile: PersonProfile; covered: string[]; updatedAt: string };

/** knowledge_docs.conversation_id for profiles, so Ask can answer from them. */
export const PROFILE_SOURCE = "person-profile";

type Database = Awaited<ReturnType<typeof getDatabase>>;

function parseList(json: string): string[] {
  try {
    const value = JSON.parse(json) as unknown;
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export async function getPersonProfile(personId: string): Promise<StoredProfile | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ profile_json: string; covered_json: string; updated_at: string }>(
    "SELECT profile_json, covered_json, updated_at FROM person_profiles WHERE person_id=?",
    personId,
  );
  if (!row) return null;
  try {
    return { profile: JSON.parse(row.profile_json) as PersonProfile, covered: parseList(row.covered_json), updatedAt: row.updated_at };
  } catch {
    return null;
  }
}

export async function savePersonProfile(personId: string, profile: PersonProfile, covered: string[]): Promise<void> {
  const database = await getDatabase();
  const now = new Date().toISOString();
  await database.runAsync(
    `INSERT INTO person_profiles (person_id, profile_json, covered_json, updated_at) VALUES (?,?,?,?)
     ON CONFLICT(person_id) DO UPDATE SET profile_json=excluded.profile_json, covered_json=excluded.covered_json, updated_at=excluded.updated_at`,
    personId, JSON.stringify(profile), JSON.stringify(covered), now,
  );
  await indexProfile(database, personId, profile, now);
}

export async function clearPersonProfile(personId: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync("DELETE FROM person_profiles WHERE person_id=?", personId);
  await unindexProfile(database, personId);
}

/** The person's conversations, oldest first (the order they're merged in). */
export async function listPersonConversationIds(personId: string): Promise<string[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ id: string }>(
    `SELECT c.id FROM conversation_people cp JOIN conversations c ON c.id=cp.conversation_id
     WHERE cp.person_id=? ORDER BY COALESCE(c.occurred_at, c.created_at) ASC`,
    personId,
  );
  return rows.map((row) => row.id);
}

/** Named people in a conversation (unnamed speakers get no profile). */
export async function listNamedPeopleIn(conversationId: string): Promise<string[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ person_id: string }>(
    `SELECT cp.person_id FROM conversation_people cp JOIN people p ON p.id=cp.person_id
     WHERE cp.conversation_id=? AND p.is_placeholder=0`,
    conversationId,
  );
  return rows.map((row) => row.person_id);
}

/** What one meeting adds about one person: its summary plus their facts, promises and the decisions. */
export async function buildProfileMeeting(personId: string, conversationId: string): Promise<PersonProfileMeeting | null> {
  const database = await getDatabase();
  const conversation = await database.getFirstAsync<{ title: string; summary: string; at: string }>(
    "SELECT title, summary, COALESCE(occurred_at, created_at) at FROM conversations WHERE id=?",
    conversationId,
  );
  if (!conversation) return null;
  const [facts, promises, decisions] = await Promise.all([
    database.getAllAsync<{ kind: string; text: string }>(
      `SELECT kind, text FROM person_memories
       WHERE conversation_id=? AND person_id=? AND approval_status NOT IN ('rejected','sensitive')`,
      conversationId, personId,
    ),
    database.getAllAsync<{ text: string; direction: string; owner_person_id: string | null }>(
      `SELECT text, direction, owner_person_id FROM commitments
       WHERE conversation_id=? AND (owner_person_id=? OR counterparty_person_id=?) AND approval_status<>'rejected'`,
      conversationId, personId, personId,
    ),
    database.getAllAsync<{ text: string }>(
      "SELECT text FROM decisions WHERE conversation_id=? AND approval_status<>'rejected'",
      conversationId,
    ),
  ]);
  return {
    title: conversation.title,
    date: conversation.at.slice(0, 10),
    summary: conversation.summary,
    facts: facts.map((item) => `(${item.kind.replace("_", " ")}) ${item.text}`).slice(0, 30),
    promises: promises.map((item) => `${item.owner_person_id === personId ? "They promised" : "You promised them"}: ${item.text}`).slice(0, 30),
    decisions: decisions.map((item) => item.text).slice(0, 30),
  };
}

async function unindexProfile(database: Database, personId: string): Promise<void> {
  const id = `profile:${personId}`;
  await database.runAsync("DELETE FROM knowledge_fts WHERE doc_id=?", id);
  await database.runAsync("DELETE FROM knowledge_edges WHERE src_type='doc' AND src_id=?", id);
  await database.runAsync("DELETE FROM knowledge_docs WHERE id=?", id);
}

/** Index the profile as one confirmed fact about the person, so plain Ask questions can use it. */
async function indexProfile(database: Database, personId: string, profile: PersonProfile, at: string): Promise<void> {
  const person = await database.getFirstAsync<{ name: string; is_placeholder: number }>("SELECT name, is_placeholder FROM people WHERE id=?", personId);
  if (!person || person.is_placeholder) return;
  const id = `profile:${personId}`;
  const text = [
    `Profile of ${person.name}: ${profile.summary}`,
    profile.about.length ? `About: ${profile.about.join("; ")}` : "",
    profile.preferences.length ? `Preferences: ${profile.preferences.join("; ")}` : "",
    profile.topics.length ? `Recurring topics: ${profile.topics.join("; ")}` : "",
    profile.openThreads.length ? `Open threads: ${profile.openThreads.join("; ")}` : "",
  ].filter(Boolean).join("\n");
  await unindexProfile(database, personId);
  await database.runAsync(
    `INSERT INTO knowledge_docs (id,conversation_id,doc_type,status,title,text,ordinal,segment_ids_json,start_ms,speaker_label,quote,confidence,occurred_at)
     VALUES (?,?,'memory','confirmed',?,?,0,'[]',NULL,NULL,NULL,'high',?)`,
    id, PROFILE_SOURCE, `Profile: ${person.name}`, text, at,
  );
  await database.runAsync(
    "INSERT INTO knowledge_fts (doc_id,conversation_id,title,people,body) VALUES (?,?,?,?,?)",
    id, PROFILE_SOURCE, `Profile: ${person.name}`, person.name, text,
  );
  await database.runAsync(
    "INSERT OR IGNORE INTO knowledge_edges (conversation_id,src_type,src_id,relation,dst_type,dst_id) VALUES (?,'doc',?,'about','person',?)",
    PROFILE_SOURCE, id, personId,
  );
}

export type PersonMeeting = { id: string; title: string; summary: string; at: string };

/** The person's conversations with their summaries, newest first (the knowledge base timeline). */
export async function listPersonMeetings(personId: string): Promise<PersonMeeting[]> {
  const database = await getDatabase();
  return database.getAllAsync<PersonMeeting>(
    `SELECT c.id, c.title, c.summary, COALESCE(c.occurred_at, c.created_at) at
     FROM conversation_people cp JOIN conversations c ON c.id=cp.conversation_id
     WHERE cp.person_id=? ORDER BY at DESC`,
    personId,
  );
}
