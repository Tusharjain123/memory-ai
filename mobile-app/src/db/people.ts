import { randomUUID } from "expo-crypto";
import { getDatabase } from "./database";
import {
  conversationsForPerson,
  conversationsMentioning,
  refreshKnowledge,
} from "./knowledge";
import { reindexPersonNotes } from "./personNotes";

type Database = Awaited<ReturnType<typeof getDatabase>>;

export type ConversationPerson = {
  conversationId: string;
  personId: string;
  name: string;
  speakerLabel: string;
  relationship: string | null;
  isPlaceholder: boolean;
};

export type PeopleConversationSection = {
  conversationId: string;
  title: string;
  durationMs: number;
  createdAt: string;
  people: ConversationPerson[];
};

export type PersonProfile = {
  id: string;
  name: string;
  relationship: string;
  email: string;
  phone: string;
  notes: string;
  isPlaceholder: boolean;
  lastInteractionAt: string;
  conversations: Array<{
    id: string;
    title: string;
    createdAt: string;
    speakerLabel: string;
  }>;
};

export type PersonProfileUpdate = {
  name: string;
  relationship: string;
  email: string;
  phone: string;
  notes: string;
};

type GroupedPersonRow = {
  conversation_id: string;
  title: string;
  duration_ms: number;
  created_at: string;
  person_id: string;
  name: string;
  speaker_label: string;
  relationship: string | null;
  is_placeholder: number;
};

export async function listPeopleByConversation(): Promise<PeopleConversationSection[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<GroupedPersonRow>(
    `SELECT c.id conversation_id,c.title,c.duration_ms,c.created_at,
            p.id person_id,p.name,cp.speaker_label,p.relationship,p.is_placeholder
     FROM conversations c
     JOIN conversation_people cp ON cp.conversation_id=c.id
     JOIN people p ON p.id=cp.person_id
     ORDER BY c.created_at DESC,cp.speaker_label COLLATE NOCASE`,
  );
  const sections = new Map<string, PeopleConversationSection>();
  for (const row of rows) {
    const section = sections.get(row.conversation_id) ?? {
      conversationId: row.conversation_id,
      title: row.title,
      durationMs: row.duration_ms,
      createdAt: row.created_at,
      people: [],
    };
    section.people.push({
      conversationId: row.conversation_id,
      personId: row.person_id,
      name: row.is_placeholder ? row.speaker_label : row.name,
      speakerLabel: row.speaker_label,
      relationship: row.relationship,
      isPlaceholder: row.is_placeholder === 1,
    });
    sections.set(row.conversation_id, section);
  }
  return [...sections.values()];
}

export async function getPerson(id: string): Promise<PersonProfile | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{
    id: string;
    name: string;
    relationship: string | null;
    email: string | null;
    phone: string | null;
    notes: string | null;
    is_placeholder: number;
    last_interaction_at: string;
  }>(
    `SELECT id,name,relationship,email,phone,notes,is_placeholder,last_interaction_at
     FROM people WHERE id=?`,
    id,
  );
  if (!row) return null;
  const conversations = await database.getAllAsync<{
    id: string;
    title: string;
    created_at: string;
    speaker_label: string;
  }>(
    `SELECT c.id,c.title,c.created_at,cp.speaker_label
     FROM conversation_people cp
     JOIN conversations c ON c.id=cp.conversation_id
     WHERE cp.person_id=?
     ORDER BY c.created_at DESC`,
    id,
  );
  return {
    id: row.id,
    name: row.is_placeholder ? "" : row.name,
    relationship: row.relationship ?? "",
    email: row.email ?? "",
    phone: row.phone ?? "",
    notes: row.notes ?? "",
    isPlaceholder: row.is_placeholder === 1,
    lastInteractionAt: row.last_interaction_at,
    conversations: conversations.map((item) => ({
      id: item.id,
      title: item.title,
      createdAt: item.created_at,
      speakerLabel: item.speaker_label,
    })),
  };
}

/** Thrown when a rename would give someone the same name as another person. */
export class DuplicatePersonNameError extends Error {
  constructor(readonly matches: KnownPerson[]) {
    super("Someone with this name already exists");
    this.name = "DuplicatePersonNameError";
  }
}

/**
 * Renames/edits a person. The person ID never changes, so their meetings,
 * facts and commitments follow automatically; the previous name is kept as an
 * alias so searching the old name still finds them. A name already used by
 * someone else is refused unless the caller confirmed they are different
 * people (otherwise the caller should offer mergePeople instead).
 */
export async function updatePerson(
  id: string,
  update: PersonProfileUpdate,
  options: { allowDuplicateName?: boolean } = {},
): Promise<void> {
  const name = update.name.trim();
  if (!name) throw new Error("Name is required");
  const database = await getDatabase();
  const current = await database.getFirstAsync<{ name: string; is_placeholder: number }>(
    "SELECT name,is_placeholder FROM people WHERE id=?",
    id,
  );
  if (!current) throw new Error("Person not found");
  if (!options.allowDuplicateName) {
    const matches = await findPeopleByName(name, id);
    if (matches.length) throw new DuplicatePersonNameError(matches);
  }
  const renamed = current.is_placeholder === 1 || current.name.toLocaleLowerCase() !== name.toLocaleLowerCase();
  const now = new Date().toISOString();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      `UPDATE people
       SET name=?,relationship=?,email=?,phone=?,notes=?,is_placeholder=0,updated_at=?
       WHERE id=?`,
      name,
      nullable(update.relationship),
      nullable(update.email),
      nullable(update.phone),
      nullable(update.notes),
      now,
      id,
    );
    if (current.is_placeholder === 0 && renamed) {
      await database.runAsync(
        "INSERT OR IGNORE INTO person_aliases (person_id,alias,created_at) VALUES (?,?,?)",
        id, current.name, now,
      );
    }
    await database.runAsync("DELETE FROM person_aliases WHERE person_id=? AND alias=?", id, name);
    await database.runAsync(
      `UPDATE action_items
       SET owner=?
       WHERE owner IS NOT NULL
         AND (
           LOWER(TRIM(owner))=LOWER(TRIM(?))
           OR EXISTS (
             SELECT 1
             FROM conversation_people cp
             WHERE cp.person_id=?
               AND cp.conversation_id=action_items.conversation_id
               AND LOWER(TRIM(action_items.owner))=LOWER(TRIM(cp.speaker_label))
           )
         )`,
      name, current.name, id,
    );
  });
  if (renamed) {
    await refreshKnowledge([
      ...(await conversationsForPerson(id)),
      ...(await conversationsMentioning(current.is_placeholder ? [name] : [name, current.name])),
    ]);
    // Your notes are indexed under the person's name; keep them findable by the new one.
    await reindexPersonNotes(id);
  }
}

/**
 * Folds `sourceId` into `targetId`: the source's meetings, speaker links,
 * commitments and facts move to the target, its name becomes an alias, empty
 * profile fields are filled from it, and the source row is removed. Used both
 * to match an unnamed speaker to someone known and to merge duplicates.
 */
export async function mergePeople(sourceId: string, targetId: string): Promise<void> {
  if (sourceId === targetId) return;
  const database = await getDatabase();
  type PersonRow = {
    id: string; name: string; is_placeholder: number; relationship: string | null;
    email: string | null; phone: string | null; notes: string | null; last_interaction_at: string;
  };
  const select = `SELECT id,name,is_placeholder,relationship,email,phone,notes,last_interaction_at
                  FROM people WHERE id=?`;
  const [source, target] = await Promise.all([
    database.getFirstAsync<PersonRow>(select, sourceId),
    database.getFirstAsync<PersonRow>(select, targetId),
  ]);
  if (!source || !target) throw new Error("Person not found");
  if (target.is_placeholder) throw new Error("Choose a named person to merge into");
  const affected = new Set([
    ...(await conversationsForPerson(sourceId)),
    ...(await conversationsForPerson(targetId)),
  ]);
  const now = new Date().toISOString();
  await database.withTransactionAsync(async () => {
    const links = await database.getAllAsync<{ conversation_id: string; speaker_label: string }>(
      "SELECT conversation_id,speaker_label FROM conversation_people WHERE person_id=?",
      sourceId,
    );
    for (const link of links) {
      const targetPresent = await database.getFirstAsync<{ found: number }>(
        "SELECT 1 found FROM conversation_people WHERE conversation_id=? AND person_id=?",
        link.conversation_id, targetId,
      );
      if (targetPresent) {
        // One person per conversation in conversation_people; the target's
        // existing speaker label stays the canonical link for that meeting.
        await database.runAsync(
          "DELETE FROM conversation_people WHERE conversation_id=? AND person_id=?",
          link.conversation_id, sourceId,
        );
      } else {
        await database.runAsync(
          "UPDATE conversation_people SET person_id=? WHERE conversation_id=? AND person_id=?",
          targetId, link.conversation_id, sourceId,
        );
      }
    }
    await database.runAsync("UPDATE commitments SET owner_person_id=? WHERE owner_person_id=?", targetId, sourceId);
    await database.runAsync(
      "UPDATE commitments SET counterparty_person_id=? WHERE counterparty_person_id=?",
      targetId, sourceId,
    );
    await database.runAsync("UPDATE person_memories SET person_id=? WHERE person_id=?", targetId, sourceId);
    await database.runAsync("UPDATE person_notes SET person_id=? WHERE person_id=?", targetId, sourceId);
    await database.runAsync(
      `INSERT OR IGNORE INTO person_aliases (person_id,alias,created_at)
       SELECT ?,alias,created_at FROM person_aliases WHERE person_id=?`,
      targetId, sourceId,
    );
    await database.runAsync("DELETE FROM person_aliases WHERE person_id=?", sourceId);
    if (!source.is_placeholder && source.name.toLocaleLowerCase() !== target.name.toLocaleLowerCase()) {
      await database.runAsync(
        "INSERT OR IGNORE INTO person_aliases (person_id,alias,created_at) VALUES (?,?,?)",
        targetId, source.name, now,
      );
      await database.runAsync(
        "UPDATE action_items SET owner=? WHERE LOWER(TRIM(owner))=LOWER(TRIM(?))",
        target.name, source.name,
      );
    }
    await database.runAsync(
      `UPDATE people SET
         relationship=COALESCE(relationship,?),
         email=COALESCE(email,?),
         phone=COALESCE(phone,?),
         notes=CASE
           WHEN notes IS NULL THEN ?
           WHEN ? IS NULL OR notes=? THEN notes
           ELSE notes || char(10) || ?
         END,
         last_interaction_at=MAX(last_interaction_at,?),
         updated_at=?
       WHERE id=?`,
      source.relationship, source.email, source.phone,
      source.notes, source.notes, source.notes, source.notes,
      source.last_interaction_at, now, targetId,
    );
    await database.runAsync("DELETE FROM people WHERE id=?", sourceId);
  });
  await refreshKnowledge([
    ...affected,
    ...(await conversationsMentioning(source.is_placeholder ? [target.name] : [target.name, source.name])),
  ]);
  // The source's notes moved to the target: point their index entries at it too.
  await reindexPersonNotes(targetId);
}

/**
 * Forget a person: who they are and everything learned about them (facts,
 * notes, AI profile, previous names), while every conversation stays. In each
 * conversation their speaker becomes an unnamed "Speaker N" again, so it can be
 * named or linked later; promises stay, just without this name on them.
 *
 * Every reference is cleared explicitly (not left to foreign keys), so the
 * affected memories' bundles stop carrying the person and re-upload on the
 * next cloud sync.
 */
export async function deletePerson(personId: string): Promise<void> {
  const database = await getDatabase();
  const person = await database.getFirstAsync<{ id: string; name: string; is_placeholder: number }>(
    "SELECT id,name,is_placeholder FROM people WHERE id=?",
    personId,
  );
  if (!person) return;
  const affected = await conversationsForPerson(personId);
  const mentioned = person.is_placeholder ? [] : await conversationsMentioning([person.name]);
  const notes = await database.getAllAsync<{ id: string }>("SELECT id FROM person_notes WHERE person_id=?", personId);
  const now = new Date().toISOString();

  await database.withTransactionAsync(async () => {
    // Each speaker they were becomes an unnamed placeholder again.
    const links = await database.getAllAsync<{ conversation_id: string; speaker_label: string }>(
      "SELECT conversation_id,speaker_label FROM conversation_people WHERE person_id=?",
      personId,
    );
    for (const link of links) {
      const placeholderId = randomUUID();
      await database.runAsync(
        `INSERT INTO people (id,name,last_interaction_at,updated_at,is_placeholder) VALUES (?,?,?,?,1)`,
        placeholderId, `${link.speaker_label} · ${link.conversation_id}`, now, now,
      );
      await database.runAsync(
        "UPDATE conversation_people SET person_id=? WHERE conversation_id=? AND person_id=?",
        placeholderId, link.conversation_id, personId,
      );
    }
    await database.runAsync("UPDATE commitments SET owner_person_id=NULL WHERE owner_person_id=?", personId);
    await database.runAsync("UPDATE commitments SET counterparty_person_id=NULL WHERE counterparty_person_id=?", personId);
    await database.runAsync("DELETE FROM person_memories WHERE person_id=?", personId);

    // Notes and the AI profile live outside conversations: drop them and their search entries.
    for (const docId of [...notes.map((note) => note.id), `profile:${personId}`]) {
      await database.runAsync("DELETE FROM knowledge_fts WHERE doc_id=?", docId);
      await database.runAsync("DELETE FROM knowledge_edges WHERE src_type='doc' AND src_id=?", docId);
      await database.runAsync("DELETE FROM knowledge_docs WHERE id=?", docId);
    }
    await database.runAsync("DELETE FROM person_notes WHERE person_id=?", personId);
    await database.runAsync("DELETE FROM person_profiles WHERE person_id=?", personId);
    await database.runAsync("DELETE FROM person_aliases WHERE person_id=?", personId);
    await database.runAsync(
      "DELETE FROM knowledge_edges WHERE (src_type='person' AND src_id=?) OR (dst_type='person' AND dst_id=?)",
      personId, personId,
    );
    await database.runAsync("DELETE FROM people WHERE id=?", personId);
  });
  // Rebuild search for every conversation they were in or named in.
  await refreshKnowledge([...new Set([...affected, ...mentioned])]);
}

function nullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed || null;
}

export type KnownPerson = {
  id: string;
  name: string;
  relationship?: string | null;
  lastInteractionAt: string;
  conversationCount: number;
};

type KnownPersonRow = {
  id: string;
  name: string;
  relationship: string | null;
  last_interaction_at: string;
  conversation_count: number;
};

const KNOWN_PERSON_SELECT = `
SELECT p.id,p.name,p.relationship,p.last_interaction_at,
       (SELECT COUNT(*) FROM conversation_people cp WHERE cp.person_id=p.id) conversation_count
FROM people p`;

function mapKnownPerson(row: KnownPersonRow): KnownPerson {
  return {
    id: row.id,
    name: row.name,
    relationship: row.relationship,
    lastInteractionAt: row.last_interaction_at,
    conversationCount: row.conversation_count,
  };
}

/**
 * A few things an unnamed speaker said in one conversation, so you can tell
 * who they are before naming or linking them. Prefers real sentences over
 * "yeah"/"ok", in the order they were said.
 */
export async function getSpeakerSample(conversationId: string, speakerLabel: string, limit = 2): Promise<string[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ text: string; start_ms: number }>(
    `SELECT clean_text text, start_ms FROM transcript_segments
     WHERE conversation_id=? AND speaker_label=? AND length(trim(clean_text)) >= 12
     ORDER BY length(clean_text) DESC LIMIT ?`,
    conversationId, speakerLabel, limit * 4,
  );
  return rows
    .slice(0, limit)
    .sort((a, b) => a.start_ms - b.start_ms)
    .map((row) => row.text.trim().replace(/\s+/g, " "))
    .map((text) => (text.length > 90 ? `${text.slice(0, 88).trimEnd()}…` : text));
}

/** Named people whose name or a previous name (alias) equals `name`, most recent first. */
export async function findPeopleByName(name: string, excludeId?: string): Promise<KnownPerson[]> {
  const clean = name.trim();
  if (!clean) return [];
  const database = await getDatabase();
  const rows = await database.getAllAsync<KnownPersonRow>(
    `${KNOWN_PERSON_SELECT}
     WHERE p.is_placeholder=0 AND p.id<>?
       AND (p.name=? COLLATE NOCASE
         OR EXISTS (SELECT 1 FROM person_aliases a WHERE a.person_id=p.id AND a.alias=? COLLATE NOCASE))
     ORDER BY p.last_interaction_at DESC`,
    excludeId ?? "", clean, clean,
  );
  return rows.map(mapKnownPerson);
}

/** Named people whose name or alias starts with (or has a word starting with) `query`. */
export async function suggestPeople(query: string, excludeId?: string, limit = 5): Promise<KnownPerson[]> {
  const clean = query.trim().replace(/[%_\\]/g, "");
  const database = await getDatabase();
  const rows = await database.getAllAsync<KnownPersonRow>(
    `${KNOWN_PERSON_SELECT}
     WHERE p.is_placeholder=0 AND p.id<>?
       AND (? = ''
         OR p.name LIKE ? OR p.name LIKE ?
         OR EXISTS (SELECT 1 FROM person_aliases a WHERE a.person_id=p.id AND (a.alias LIKE ? OR a.alias LIKE ?)))
     ORDER BY p.last_interaction_at DESC
     LIMIT ?`,
    excludeId ?? "", clean, `${clean}%`, `% ${clean}%`, `${clean}%`, `% ${clean}%`, limit,
  );
  return rows.map(mapKnownPerson);
}

/**
 * Person a name refers to when saving a new meeting: exact name first, then a
 * previous name, most recently seen first. Ambiguous names attach to the most
 * recent match; the user can correct that with mergePeople/updatePerson.
 */
export async function resolvePersonByName(database: Database, name: string): Promise<string | null> {
  const row = await database.getFirstAsync<{ id: string }>(
    `SELECT p.id FROM people p
     WHERE p.is_placeholder=0
       AND (p.name=? COLLATE NOCASE
         OR EXISTS (SELECT 1 FROM person_aliases a WHERE a.person_id=p.id AND a.alias=? COLLATE NOCASE))
     ORDER BY CASE WHEN p.name=? COLLATE NOCASE THEN 0 ELSE 1 END, p.last_interaction_at DESC
     LIMIT 1`,
    name, name, name,
  );
  return row?.id ?? null;
}

/** Named people already in Memory that match meeting attendees (by email or exact name). */
export async function findKnownPeople(attendees: Array<{ name: string | null; email: string | null }>): Promise<KnownPerson[]> {
  const emails = attendees.map((person) => (person.email ?? "").trim().toLowerCase()).filter(Boolean);
  const names = attendees.map((person) => (person.name ?? "").trim().toLowerCase()).filter(Boolean);
  if (!emails.length && !names.length) return [];
  const database = await getDatabase();
  const params = [...emails, ...names];
  const emailClause = emails.length ? `lower(p.email) IN (${emails.map(() => "?").join(",")})` : "0";
  const nameClause = names.length ? `lower(p.name) IN (${names.map(() => "?").join(",")})` : "0";
  const rows = await database.getAllAsync<{ id: string; name: string; last_interaction_at: string; conversation_count: number }>(
    `SELECT p.id,p.name,p.last_interaction_at,COUNT(cp.conversation_id) conversation_count
     FROM people p
     LEFT JOIN conversation_people cp ON cp.person_id=p.id
     WHERE p.is_placeholder=0 AND (${emailClause} OR ${nameClause})
     GROUP BY p.id
     ORDER BY p.last_interaction_at DESC`,
    ...params,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    lastInteractionAt: row.last_interaction_at,
    conversationCount: row.conversation_count,
  }));
}

/** Count of named (non-placeholder) people. */
export async function countKnownPeople(): Promise<number> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ total: number }>("SELECT COUNT(*) total FROM people WHERE is_placeholder=0");
  return row?.total ?? 0;
}
