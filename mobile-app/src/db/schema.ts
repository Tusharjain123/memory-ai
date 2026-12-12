export const DATABASE_NAME = "memory-ai.db";
export const SCHEMA_VERSION = 19;

export const MIGRATION_1 = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  main_goal TEXT NOT NULL,
  summary TEXT NOT NULL,
  topics_json TEXT NOT NULL,
  language TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  raw_transcript TEXT NOT NULL,
  clean_transcript TEXT NOT NULL,
  roman_hinglish_transcript TEXT NOT NULL,
  recording_uri TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  last_interaction_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversation_people (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  speaker_label TEXT NOT NULL,
  PRIMARY KEY (conversation_id, person_id)
);

CREATE TABLE IF NOT EXISTS transcript_segments (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  speaker_label TEXT NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  raw_text TEXT NOT NULL,
  clean_text TEXT NOT NULL,
  roman_hinglish_text TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  text TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS action_items (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  task TEXT NOT NULL,
  owner TEXT,
  due_at TEXT,
  completed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS embeddings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  text TEXT NOT NULL,
  vector_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conversations_created ON conversations(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_segments_conversation ON transcript_segments(conversation_id);
CREATE INDEX IF NOT EXISTS idx_actions_completed ON action_items(completed);
CREATE INDEX IF NOT EXISTS idx_embeddings_source ON embeddings(source_type, source_id);
`;

export const MIGRATION_2 = `
CREATE TABLE IF NOT EXISTS pending_recordings (
  id TEXT PRIMARY KEY NOT NULL,
  recording_uri TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_pending_recordings_created
ON pending_recordings(created_at DESC);
`;

export const MIGRATION_3 = `
ALTER TABLE embeddings
ADD COLUMN model TEXT NOT NULL DEFAULT 'legacy';

CREATE INDEX IF NOT EXISTS idx_embeddings_model
ON embeddings(model);
`;

export const MIGRATION_4 = `
CREATE TABLE IF NOT EXISTS user_profile (
  id TEXT PRIMARY KEY NOT NULL CHECK (id = 'me'),
  name TEXT,
  age INTEGER CHECK (age IS NULL OR (age >= 1 AND age <= 120)),
  gender TEXT,
  email TEXT,
  phone TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export const MIGRATION_5 = `
ALTER TABLE people ADD COLUMN relationship TEXT;
ALTER TABLE people ADD COLUMN email TEXT;
ALTER TABLE people ADD COLUMN phone TEXT;
ALTER TABLE people ADD COLUMN notes TEXT;
ALTER TABLE people ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
ALTER TABLE people ADD COLUMN is_placeholder INTEGER NOT NULL DEFAULT 0;

UPDATE people
SET updated_at = last_interaction_at
WHERE updated_at = '';

DELETE FROM conversation_people
WHERE rowid NOT IN (
  SELECT MIN(rowid)
  FROM conversation_people
  GROUP BY conversation_id, speaker_label
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversation_people_speaker
ON conversation_people(conversation_id, speaker_label);

INSERT OR IGNORE INTO people
  (id,name,last_interaction_at,updated_at,is_placeholder)
SELECT
  c.id || ':speaker:' || ts.speaker_label,
  ts.speaker_label || ' · ' || c.id,
  c.created_at,
  c.created_at,
  1
FROM conversations c
JOIN transcript_segments ts ON ts.conversation_id = c.id
LEFT JOIN conversation_people cp
  ON cp.conversation_id = c.id AND cp.speaker_label = ts.speaker_label
WHERE cp.person_id IS NULL
GROUP BY c.id, ts.speaker_label;

INSERT OR IGNORE INTO conversation_people
  (conversation_id,person_id,speaker_label)
SELECT
  c.id,
  c.id || ':speaker:' || ts.speaker_label,
  ts.speaker_label
FROM conversations c
JOIN transcript_segments ts ON ts.conversation_id = c.id
LEFT JOIN conversation_people cp
  ON cp.conversation_id = c.id AND cp.speaker_label = ts.speaker_label
WHERE cp.person_id IS NULL
GROUP BY c.id, ts.speaker_label;
`;

export const MIGRATION_6 = `
CREATE TABLE IF NOT EXISTS commitments (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  direction TEXT NOT NULL,
  owner_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  counterparty_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  due_at TEXT,
  confidence TEXT NOT NULL,
  status TEXT NOT NULL,
  memory_class TEXT NOT NULL,
  approval_status TEXT NOT NULL,
  segment_id TEXT,
  quote TEXT,
  start_ms INTEGER,
  speaker_label TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_commitments_status ON commitments(status, approval_status);
CREATE INDEX IF NOT EXISTS idx_commitments_conversation ON commitments(conversation_id);
CREATE INDEX IF NOT EXISTS idx_commitments_owner ON commitments(owner_person_id);
CREATE INDEX IF NOT EXISTS idx_commitments_counterparty ON commitments(counterparty_person_id);

CREATE TABLE IF NOT EXISTS person_memories (
  id TEXT PRIMARY KEY NOT NULL,
  person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  memory_class TEXT NOT NULL,
  approval_status TEXT NOT NULL,
  confidence TEXT NOT NULL,
  segment_id TEXT,
  quote TEXT,
  start_ms INTEGER,
  speaker_label TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_person_memories_person ON person_memories(person_id, approval_status);
CREATE INDEX IF NOT EXISTS idx_person_memories_conversation ON person_memories(conversation_id);

CREATE TABLE IF NOT EXISTS memory_reviews (
  conversation_id TEXT PRIMARY KEY NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  pending_count INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_at TEXT NOT NULL
);

ALTER TABLE decisions ADD COLUMN confidence TEXT NOT NULL DEFAULT 'medium';
ALTER TABLE decisions ADD COLUMN segment_id TEXT;
ALTER TABLE decisions ADD COLUMN quote TEXT;
ALTER TABLE decisions ADD COLUMN start_ms INTEGER;
ALTER TABLE decisions ADD COLUMN speaker_label TEXT;
ALTER TABLE decisions ADD COLUMN memory_class TEXT NOT NULL DEFAULT 'ai_inference';
ALTER TABLE decisions ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved';

INSERT INTO commitments
  (id,conversation_id,text,direction,owner_person_id,counterparty_person_id,due_at,
   confidence,status,memory_class,approval_status,segment_id,quote,start_ms,speaker_label,
   expires_at,created_at,updated_at)
SELECT
  a.id,
  a.conversation_id,
  a.task,
  'unclear',
  NULL,
  NULL,
  a.due_at,
  'medium',
  CASE WHEN a.completed=1 THEN 'completed' ELSE 'proposed' END,
  'ai_inference',
  'approved',
  NULL,
  NULL,
  NULL,
  NULL,
  NULL,
  c.created_at,
  c.updated_at
FROM action_items a
JOIN conversations c ON c.id = a.conversation_id;

UPDATE commitments
SET owner_person_id = (
  SELECT p.id FROM people p
  JOIN action_items a ON a.id = commitments.id
  WHERE a.owner IS NOT NULL
    AND p.name = a.owner COLLATE NOCASE
  LIMIT 1
)
WHERE EXISTS (
  SELECT 1 FROM action_items a
  WHERE a.id = commitments.id AND a.owner IS NOT NULL
);

INSERT INTO memory_reviews (conversation_id, pending_count, completed_at, created_at)
SELECT id, 0, created_at, created_at FROM conversations;
`;

export const MIGRATION_7 = `
ALTER TABLE pending_recordings ADD COLUMN upload_id TEXT;
ALTER TABLE pending_recordings ADD COLUMN upload_part_index INTEGER;
ALTER TABLE pending_recordings ADD COLUMN processing_job_id TEXT;
ALTER TABLE pending_recordings ADD COLUMN duration_ms INTEGER;
`;

export const MIGRATION_8 = `
ALTER TABLE user_profile ADD COLUMN occupation TEXT;
ALTER TABLE user_profile ADD COLUMN onboarding_goal TEXT;
`;

export const MIGRATION_9 = `
CREATE TABLE IF NOT EXISTS ask_turns (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  answer TEXT,
  citations_json TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ask_turns_conversation
  ON ask_turns(conversation_id, created_at);

CREATE INDEX IF NOT EXISTS idx_ask_turns_global
  ON ask_turns(created_at)
  WHERE conversation_id IS NULL;
`;

/**
 * Folders work offline with no account. dirty/deleted_at let them sync to the
 * optional cloud mirror (backend/supabase/folders.sql) when the user opts in.
 * Links have no FK to conversations so a deleted memory still leaves a
 * tombstone the cloud can learn about.
 */
export const MIGRATION_10 = `
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  dirty INTEGER NOT NULL DEFAULT 1
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_folders_live_name
  ON folders(name COLLATE NOCASE)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS folder_recordings (
  folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL,
  added_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  dirty INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (folder_id, conversation_id)
);

CREATE INDEX IF NOT EXISTS idx_folder_recordings_conversation
  ON folder_recordings(conversation_id);

CREATE TABLE IF NOT EXISTS sync_state (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT
);
`;

export const MIGRATION_11 = `
ALTER TABLE conversations ADD COLUMN source TEXT NOT NULL DEFAULT 'recording';
ALTER TABLE conversations ADD COLUMN external_id TEXT;
ALTER TABLE conversations ADD COLUMN occurred_at TEXT;
ALTER TABLE conversations ADD COLUMN calendar_event_json TEXT;
ALTER TABLE pending_recordings ADD COLUMN calendar_event_json TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_external_id
ON conversations(external_id) WHERE external_id IS NOT NULL;
`;

/**
 * Person identity + knowledge graph.
 *
 * - `people` is rebuilt without UNIQUE(name): two different people can share a
 *   name, so a name match only suggests identity. Must run with foreign keys
 *   OFF, otherwise DROP TABLE people would cascade-delete their links.
 * - `person_aliases` keeps old names after renames/merges so search still finds them.
 * - `knowledge_docs` + `knowledge_fts` are the searchable evidence (passages,
 *   summaries, commitments, facts, decisions); `knowledge_edges` is the graph
 *   linking people, meetings, evidence and topics. Both are derived data,
 *   rebuilt per conversation by src/db/knowledge.ts.
 * - `knowledge_index_state` makes indexing durable: anything not `ready` at the
 *   current version is (re)indexed on the next run, including after a crash.
 */
export const MIGRATION_12 = `
CREATE TABLE people_v12 (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  last_interaction_at TEXT NOT NULL,
  relationship TEXT,
  email TEXT,
  phone TEXT,
  notes TEXT,
  updated_at TEXT NOT NULL DEFAULT '',
  is_placeholder INTEGER NOT NULL DEFAULT 0
);

INSERT INTO people_v12
  (id,name,last_interaction_at,relationship,email,phone,notes,updated_at,is_placeholder)
SELECT id,name,last_interaction_at,relationship,email,phone,notes,updated_at,is_placeholder
FROM people;

DROP TABLE people;
ALTER TABLE people_v12 RENAME TO people;

CREATE INDEX IF NOT EXISTS idx_people_name ON people(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS person_aliases (
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  alias TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (person_id, alias)
);

CREATE INDEX IF NOT EXISTS idx_person_aliases_alias ON person_aliases(alias COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS knowledge_docs (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL,
  doc_type TEXT NOT NULL,
  status TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  ordinal INTEGER NOT NULL DEFAULT 0,
  segment_ids_json TEXT NOT NULL DEFAULT '[]',
  start_ms INTEGER,
  speaker_label TEXT,
  quote TEXT,
  confidence TEXT,
  occurred_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_knowledge_docs_conversation
  ON knowledge_docs(conversation_id, doc_type, ordinal);

CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
  doc_id UNINDEXED,
  conversation_id UNINDEXED,
  title,
  people,
  body,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '3'
);

CREATE TABLE IF NOT EXISTS knowledge_edges (
  conversation_id TEXT NOT NULL,
  src_type TEXT NOT NULL,
  src_id TEXT NOT NULL,
  relation TEXT NOT NULL,
  dst_type TEXT NOT NULL,
  dst_id TEXT NOT NULL,
  PRIMARY KEY (src_type, src_id, relation, dst_type, dst_id)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_edges_dst
  ON knowledge_edges(dst_type, dst_id, relation);
CREATE INDEX IF NOT EXISTS idx_knowledge_edges_conversation
  ON knowledge_edges(conversation_id);

CREATE TABLE IF NOT EXISTS knowledge_index_state (
  conversation_id TEXT PRIMARY KEY NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  updated_at TEXT NOT NULL
);

ALTER TABLE ask_turns ADD COLUMN scope_json TEXT;
`;

/**
 * Memory sync bookkeeping (cloud sync on): the content hash each memory had
 * when it last matched the cloud, so edits are found by comparison instead of
 * dirty flags on every table. A row whose memory is gone is a pending delete.
 */
export const MIGRATION_13 = `
CREATE TABLE IF NOT EXISTS memory_sync (
  conversation_id TEXT PRIMARY KEY NOT NULL,
  hash TEXT NOT NULL,
  synced_at TEXT NOT NULL
);
`;

/**
 * Ask chats (on this device only): each global Ask question belongs to a chat,
 * so "New chat" starts fresh and older chats stay in the history. Questions
 * asked before chats existed are kept together as one "Earlier questions"
 * chat. Per-memory questions (conversation_id set) are unchanged.
 */
export const MIGRATION_14 = `
CREATE TABLE IF NOT EXISTS ask_chats (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ask_chats_updated
  ON ask_chats(updated_at);

ALTER TABLE ask_turns ADD COLUMN chat_id TEXT REFERENCES ask_chats(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_ask_turns_chat
  ON ask_turns(chat_id, created_at);

INSERT OR IGNORE INTO ask_chats (id, title, created_at, updated_at)
  SELECT 'earlier-questions', 'Earlier questions', MIN(created_at), MAX(updated_at)
  FROM ask_turns
  WHERE conversation_id IS NULL
  GROUP BY conversation_id;

UPDATE ask_turns SET chat_id = 'earlier-questions'
  WHERE conversation_id IS NULL AND chat_id IS NULL;
`;

/**
 * Your own notes about a person (their knowledge base), on this device only.
 * Unlike person_memories they don't come from a recording, so there is no
 * conversation. They're also indexed for Ask (see db/personNotes).
 */
export const MIGRATION_15 = `
CREATE TABLE IF NOT EXISTS person_notes (
  id TEXT PRIMARY KEY NOT NULL,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'note',
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_person_notes_person
  ON person_notes(person_id, updated_at);
`;

/**
 * Each person's living profile (their knowledge base), rewritten by the AI as
 * new conversations with them arrive. covered_json lists the conversations
 * already folded in, so each meeting is merged exactly once.
 */
export const MIGRATION_16 = `
CREATE TABLE IF NOT EXISTS person_profiles (
  person_id TEXT PRIMARY KEY NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  profile_json TEXT NOT NULL,
  covered_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);
`;

/**
 * Promise reminders. remind_at travels with the memory (synced, so every
 * device reminds); reminded_at is this device's "already shown" mark and
 * never leaves the device (memoryBundles LOCAL_COLUMNS).
 */
export const MIGRATION_17 = `
ALTER TABLE commitments ADD COLUMN remind_at TEXT;
ALTER TABLE commitments ADD COLUMN reminded_at TEXT;
CREATE INDEX IF NOT EXISTS idx_commitments_remind ON commitments(remind_at);
`;

/* Why the last processing attempt stopped (signin | balance), so the screen
   doesn't guess from the message; and the transcript a failed job handed
   back (with its signed receipt), so a retry skips upload and speech-to-text. */
export const MIGRATION_18 = `
ALTER TABLE pending_recordings ADD COLUMN error_kind TEXT;
ALTER TABLE pending_recordings ADD COLUMN resume_json TEXT;
`;

/**
 * Memory sync change tracking: triggers mark a memory dirty whenever any row
 * its cloud bundle is built from changes, so a sync pass rebuilds only those
 * instead of every memory. The token changes on every write, letting a pass
 * clear only marks it has seen (a write during the upload stays dirty).
 * Existing memories start dirty: the first pass after upgrading is a full check.
 */
export const MIGRATION_19 = `
CREATE TABLE IF NOT EXISTS memory_dirty (
  conversation_id TEXT PRIMARY KEY NOT NULL,
  token TEXT NOT NULL
);
INSERT OR REPLACE INTO memory_dirty (conversation_id, token)
  SELECT id, lower(hex(randomblob(8))) FROM conversations;
CREATE TRIGGER IF NOT EXISTS memory_dirty_conversations_ins AFTER INSERT ON conversations BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_conversations_upd AFTER UPDATE ON conversations BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_transcript_segments_ins AFTER INSERT ON transcript_segments BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_transcript_segments_upd AFTER UPDATE ON transcript_segments BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_transcript_segments_del AFTER DELETE ON transcript_segments BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_decisions_ins AFTER INSERT ON decisions BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_decisions_upd AFTER UPDATE ON decisions BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_decisions_del AFTER DELETE ON decisions BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_action_items_ins AFTER INSERT ON action_items BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_action_items_upd AFTER UPDATE ON action_items BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_action_items_del AFTER DELETE ON action_items BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_commitments_ins AFTER INSERT ON commitments BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_commitments_upd AFTER UPDATE ON commitments BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_commitments_del AFTER DELETE ON commitments BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_person_memories_ins AFTER INSERT ON person_memories BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_person_memories_upd AFTER UPDATE ON person_memories BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_person_memories_del AFTER DELETE ON person_memories BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_conversation_people_ins AFTER INSERT ON conversation_people BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_conversation_people_upd AFTER UPDATE ON conversation_people BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_conversation_people_del AFTER DELETE ON conversation_people BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_embeddings_ins AFTER INSERT ON embeddings BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_embeddings_upd AFTER UPDATE ON embeddings BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_embeddings_del AFTER DELETE ON embeddings BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_memory_reviews_ins AFTER INSERT ON memory_reviews BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_memory_reviews_upd AFTER UPDATE ON memory_reviews BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (NEW.conversation_id, lower(hex(randomblob(8))));
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_memory_reviews_del AFTER DELETE ON memory_reviews BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token) VALUES (OLD.conversation_id, lower(hex(randomblob(8))));
END;
-- A person's details travel inside every memory that mentions them. Only
-- last_interaction_at is device-local, so its updates alone don't count.
CREATE TRIGGER IF NOT EXISTS memory_dirty_people_upd AFTER UPDATE ON people
WHEN NOT (NEW.id IS OLD.id AND NEW.name IS OLD.name AND NEW.relationship IS OLD.relationship
  AND NEW.email IS OLD.email AND NEW.phone IS OLD.phone AND NEW.notes IS OLD.notes
  AND NEW.updated_at IS OLD.updated_at AND NEW.is_placeholder IS OLD.is_placeholder)
BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token)
    SELECT conversation_id, lower(hex(randomblob(8))) FROM (
      SELECT conversation_id FROM conversation_people WHERE person_id = NEW.id
      UNION SELECT conversation_id FROM person_memories WHERE person_id = NEW.id
      UNION SELECT conversation_id FROM commitments WHERE owner_person_id = NEW.id OR counterparty_person_id = NEW.id
    );
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_person_aliases_ins AFTER INSERT ON person_aliases BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token)
    SELECT conversation_id, lower(hex(randomblob(8))) FROM (
      SELECT conversation_id FROM conversation_people WHERE person_id = NEW.person_id
      UNION SELECT conversation_id FROM person_memories WHERE person_id = NEW.person_id
      UNION SELECT conversation_id FROM commitments WHERE owner_person_id = NEW.person_id OR counterparty_person_id = NEW.person_id
    );
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_person_aliases_upd AFTER UPDATE ON person_aliases BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token)
    SELECT conversation_id, lower(hex(randomblob(8))) FROM (
      SELECT conversation_id FROM conversation_people WHERE person_id = NEW.person_id
      UNION SELECT conversation_id FROM person_memories WHERE person_id = NEW.person_id
      UNION SELECT conversation_id FROM commitments WHERE owner_person_id = NEW.person_id OR counterparty_person_id = NEW.person_id
    );
END;
CREATE TRIGGER IF NOT EXISTS memory_dirty_person_aliases_del AFTER DELETE ON person_aliases BEGIN
  INSERT OR REPLACE INTO memory_dirty (conversation_id, token)
    SELECT conversation_id, lower(hex(randomblob(8))) FROM (
      SELECT conversation_id FROM conversation_people WHERE person_id = OLD.person_id
      UNION SELECT conversation_id FROM person_memories WHERE person_id = OLD.person_id
      UNION SELECT conversation_id FROM commitments WHERE owner_person_id = OLD.person_id OR counterparty_person_id = OLD.person_id
    );
END;
`;
