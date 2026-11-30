import { randomUUID } from "expo-crypto";
import { getDatabase } from "./database";

/**
 * Your own notes about a person: their editable knowledge base. Stored only on
 * this device. Each note is mirrored into the knowledge index as a confirmed
 * fact about the person, so Ask can answer from it like any other memory.
 */
export type PersonNoteKind = "note" | "preference" | "fact" | "follow_up";
export const NOTE_KINDS: Array<{ value: PersonNoteKind; label: string }> = [
  { value: "note", label: "Note" },
  { value: "preference", label: "Preference" },
  { value: "fact", label: "Fact" },
  { value: "follow_up", label: "Follow-up" },
];

export type PersonNote = { id: string; personId: string; kind: PersonNoteKind; text: string; createdAt: string; updatedAt: string };

/** knowledge_docs.conversation_id for notes (they have no recording). */
export const NOTES_SOURCE = "person-notes";
const MAX_LENGTH = 1000;

type Row = { id: string; person_id: string; kind: string; text: string; created_at: string; updated_at: string };
type Database = Awaited<ReturnType<typeof getDatabase>>;

function toNote(row: Row): PersonNote {
  const kind = NOTE_KINDS.some((item) => item.value === row.kind) ? (row.kind as PersonNoteKind) : "note";
  return { id: row.id, personId: row.person_id, kind, text: row.text, createdAt: row.created_at, updatedAt: row.updated_at };
}

function clean(text: string): string {
  const value = text.replace(/\s+/g, " ").trim();
  if (!value) throw new Error("Write something to save");
  return value.slice(0, MAX_LENGTH);
}

export async function listPersonNotes(personId: string): Promise<PersonNote[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<Row>(
    "SELECT * FROM person_notes WHERE person_id=? ORDER BY updated_at DESC",
    personId,
  );
  return rows.map(toNote);
}

export async function addPersonNote(personId: string, text: string, kind: PersonNoteKind = "note"): Promise<PersonNote> {
  const database = await getDatabase();
  const now = new Date().toISOString();
  const note: PersonNote = { id: randomUUID(), personId, kind, text: clean(text), createdAt: now, updatedAt: now };
  await database.runAsync(
    "INSERT INTO person_notes (id,person_id,kind,text,created_at,updated_at) VALUES (?,?,?,?,?,?)",
    note.id, note.personId, note.kind, note.text, now, now,
  );
  await indexNote(database, note);
  return note;
}

export async function updatePersonNote(id: string, patch: { text?: string; kind?: PersonNoteKind }): Promise<void> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<Row>("SELECT * FROM person_notes WHERE id=?", id);
  if (!row) return;
  const next = toNote({
    ...row,
    text: patch.text !== undefined ? clean(patch.text) : row.text,
    kind: patch.kind ?? row.kind,
    updated_at: new Date().toISOString(),
  });
  await database.runAsync("UPDATE person_notes SET text=?,kind=?,updated_at=? WHERE id=?", next.text, next.kind, next.updatedAt, id);
  await indexNote(database, next);
}

export async function deletePersonNote(id: string): Promise<void> {
  const database = await getDatabase();
  await unindexNote(database, id);
  await database.runAsync("DELETE FROM person_notes WHERE id=?", id);
}

/** Re-index every note of a person (after a rename or merge changes their name). */
export async function reindexPersonNotes(personId: string): Promise<void> {
  const database = await getDatabase();
  for (const note of await listPersonNotes(personId)) await indexNote(database, note);
}

async function unindexNote(database: Database, id: string): Promise<void> {
  await database.runAsync("DELETE FROM knowledge_fts WHERE doc_id=?", id);
  await database.runAsync("DELETE FROM knowledge_edges WHERE src_type='doc' AND src_id=?", id);
  await database.runAsync("DELETE FROM knowledge_docs WHERE id=?", id);
}

async function indexNote(database: Database, note: PersonNote): Promise<void> {
  const person = await database.getFirstAsync<{ name: string; is_placeholder: number }>(
    "SELECT name,is_placeholder FROM people WHERE id=?",
    note.personId,
  );
  if (!person) return;
  const aliases = await database.getAllAsync<{ alias: string }>("SELECT alias FROM person_aliases WHERE person_id=?", note.personId);
  const name = person.is_placeholder ? null : person.name;
  const label = NOTE_KINDS.find((item) => item.value === note.kind)?.label.toLowerCase() ?? "note";
  const text = `${name ? `About ${name}` : "About this person"} (your ${label}): ${note.text}`;
  await unindexNote(database, note.id);
  await database.runAsync(
    `INSERT INTO knowledge_docs
     (id,conversation_id,doc_type,status,title,text,ordinal,segment_ids_json,start_ms,speaker_label,quote,confidence,occurred_at)
     VALUES (?,?,'memory','confirmed',?,?,0,'[]',NULL,NULL,NULL,'high',?)`,
    note.id, NOTES_SOURCE, name ? `Your notes on ${name}` : "Your notes", text, note.updatedAt,
  );
  await database.runAsync(
    "INSERT INTO knowledge_fts (doc_id,conversation_id,title,people,body) VALUES (?,?,?,?,?)",
    note.id, NOTES_SOURCE, name ? `Your notes on ${name}` : "Your notes", [name, ...aliases.map((item) => item.alias)].filter(Boolean).join(" "), text,
  );
  await database.runAsync(
    `INSERT OR IGNORE INTO knowledge_edges (conversation_id,src_type,src_id,relation,dst_type,dst_id)
     VALUES (?,'doc',?,'about','person',?)`,
    NOTES_SOURCE, note.id, note.personId,
  );
}
