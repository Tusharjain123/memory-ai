import { getDatabase } from "./database";
import { buildPassages, findMentionedPeople } from "../search/rank";

/**
 * Per-conversation knowledge index: searchable evidence docs (FTS5) plus a
 * small graph of who spoke, who was mentioned, who a fact is about, who owns a
 * commitment, which passage supports it, and which topics a meeting covered.
 *
 * Everything here is derived from the source tables and rebuilt per
 * conversation, so any change (new meeting, rename, merge, approval) is handled
 * the same way: mark the affected conversations stale and drain the queue.
 * Bump the version when the derived format changes; every conversation is then
 * re-indexed once in the background.
 */
export const KNOWLEDGE_INDEX_VERSION = 1;

type Database = Awaited<ReturnType<typeof getDatabase>>;

export type KnowledgeDocType = "passage" | "summary" | "commitment" | "memory" | "decision";
export type NodeType = "person" | "meeting" | "doc" | "topic";

type KnowledgeDoc = {
  id: string;
  type: KnowledgeDocType;
  status: "confirmed" | "pending";
  text: string;
  ordinal: number;
  segmentIds: string[];
  startMs: number | null;
  speakerLabel: string | null;
  quote: string | null;
  confidence: string | null;
  /** Named people this doc is directly about; their names are indexed for search. */
  peopleIds: string[];
};

type Edge = {
  srcType: NodeType;
  srcId: string;
  relation: string;
  dstType: NodeType;
  dstId: string;
};

type NamedPerson = { id: string; name: string; names: string[] };

const listeners = new Set<(indexing: boolean) => void>();
let running: Promise<void> | null = null;
let rerun = false;

export function isKnowledgeIndexing(): boolean {
  return running !== null;
}

/** Subscribe to background indexing start/stop (for an "updating memory" hint). */
export function onKnowledgeIndexing(listener: (indexing: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(indexing: boolean): void {
  for (const listener of listeners) listener(indexing);
}

export async function markKnowledgeStale(conversationIds: Iterable<string>): Promise<void> {
  const ids = [...new Set(conversationIds)].filter(Boolean);
  if (!ids.length) return;
  const database = await getDatabase();
  const now = new Date().toISOString();
  for (const id of ids) {
    await database.runAsync(
      `INSERT INTO knowledge_index_state (conversation_id,version,status,error,updated_at)
       VALUES (?,?,'stale',NULL,?)
       ON CONFLICT(conversation_id) DO UPDATE SET status='stale',updated_at=excluded.updated_at`,
      id, KNOWLEDGE_INDEX_VERSION, now,
    );
  }
}

/** Mark conversations stale and index them now. Never throws: failures stay queued for retry. */
export async function refreshKnowledge(conversationIds: Iterable<string> = []): Promise<void> {
  try {
    await markKnowledgeStale(conversationIds);
    await processKnowledgeQueue();
  } catch {
    // The state rows stay non-ready, so the next queue run retries them.
  }
}

/**
 * Indexes every conversation that is missing, stale, failed or on an older
 * version. Single-flight: concurrent callers share one run, and requests made
 * during a run trigger one more pass before it resolves.
 */
export function processKnowledgeQueue(): Promise<void> {
  if (running) {
    rerun = true;
    return running;
  }
  running = (async () => {
    notify(true);
    try {
      do {
        rerun = false;
        await drainQueue();
      } while (rerun);
    } finally {
      running = null;
      notify(false);
    }
  })();
  return running;
}

async function drainQueue(): Promise<void> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ id: string }>(
    `SELECT c.id FROM conversations c
     LEFT JOIN knowledge_index_state s ON s.conversation_id=c.id
     WHERE s.conversation_id IS NULL OR s.status<>'ready' OR s.version<>?
     ORDER BY COALESCE(c.occurred_at,c.created_at) DESC`,
    KNOWLEDGE_INDEX_VERSION,
  );
  if (!rows.length) return;
  const people = await loadNamedPeople(database);
  for (const row of rows) {
    try {
      await indexConversation(database, row.id, people);
    } catch (cause) {
      await database.runAsync(
        `INSERT INTO knowledge_index_state (conversation_id,version,status,error,updated_at)
         VALUES (?,?,'failed',?,?)
         ON CONFLICT(conversation_id) DO UPDATE SET status='failed',error=excluded.error,updated_at=excluded.updated_at`,
        row.id, KNOWLEDGE_INDEX_VERSION,
        cause instanceof Error ? cause.message.slice(0, 500) : "Indexing failed",
        new Date().toISOString(),
      ).catch(() => undefined);
    }
  }
}

async function loadNamedPeople(database: Database): Promise<NamedPerson[]> {
  const [rows, aliases] = await Promise.all([
    database.getAllAsync<{ id: string; name: string }>(
      "SELECT id,name FROM people WHERE is_placeholder=0",
    ),
    database.getAllAsync<{ person_id: string; alias: string }>(
      "SELECT person_id,alias FROM person_aliases",
    ),
  ]);
  const aliasMap = new Map<string, string[]>();
  for (const alias of aliases) {
    aliasMap.set(alias.person_id, [...(aliasMap.get(alias.person_id) ?? []), alias.alias]);
  }
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    names: [row.name, ...(aliasMap.get(row.id) ?? [])],
  }));
}

/** Removes every derived row for a conversation (used on delete and before re-indexing). */
export async function deleteKnowledgeForConversation(
  database: Database,
  conversationId: string,
  keepState = false,
): Promise<void> {
  await database.runAsync("DELETE FROM knowledge_fts WHERE conversation_id=?", conversationId);
  await database.runAsync("DELETE FROM knowledge_docs WHERE conversation_id=?", conversationId);
  await database.runAsync("DELETE FROM knowledge_edges WHERE conversation_id=?", conversationId);
  if (!keepState) {
    await database.runAsync("DELETE FROM knowledge_index_state WHERE conversation_id=?", conversationId);
  }
}

function approvalToStatus(approval: string): "confirmed" | "pending" | null {
  if (approval === "approved" || approval === "corrected") return "confirmed";
  if (approval === "pending") return "pending";
  // rejected / sensitive never become searchable knowledge.
  return null;
}

function quoteLine(quote: string | null): string {
  return quote?.trim() ? `\nQuote: "${quote.trim()}"` : "";
}

async function indexConversation(
  database: Database,
  conversationId: string,
  namedPeople: NamedPerson[],
): Promise<void> {
  const conversation = await database.getFirstAsync<{
    title: string; main_goal: string; summary: string; topics_json: string; occurred_at: string;
  }>(
    `SELECT title,main_goal,summary,topics_json,COALESCE(occurred_at,created_at) occurred_at
     FROM conversations WHERE id=?`,
    conversationId,
  );
  if (!conversation) {
    await deleteKnowledgeForConversation(database, conversationId);
    return;
  }
  const [participants, segments, commitments, memories, decisions] = await Promise.all([
    database.getAllAsync<{ person_id: string; speaker_label: string; name: string; is_placeholder: number }>(
      `SELECT cp.person_id,cp.speaker_label,p.name,p.is_placeholder
       FROM conversation_people cp JOIN people p ON p.id=cp.person_id
       WHERE cp.conversation_id=?`,
      conversationId,
    ),
    database.getAllAsync<{ id: string; speaker_label: string; start_ms: number; clean_text: string; raw_text: string }>(
      `SELECT id,speaker_label,start_ms,clean_text,raw_text FROM transcript_segments
       WHERE conversation_id=? ORDER BY start_ms`,
      conversationId,
    ),
    database.getAllAsync<{
      id: string; text: string; direction: string; status: string; approval_status: string;
      owner_person_id: string | null; counterparty_person_id: string | null;
      owner_name: string | null; counterparty_name: string | null; due_at: string | null;
      segment_id: string | null; quote: string | null; start_ms: number | null;
      speaker_label: string | null; confidence: string;
    }>(
      `SELECT cm.id,cm.text,cm.direction,cm.status,cm.approval_status,
              cm.owner_person_id,cm.counterparty_person_id,
              CASE WHEN op.is_placeholder=1 THEN NULL ELSE op.name END owner_name,
              CASE WHEN cpp.is_placeholder=1 THEN NULL ELSE cpp.name END counterparty_name,
              cm.due_at,cm.segment_id,cm.quote,cm.start_ms,cm.speaker_label,cm.confidence
       FROM commitments cm
       LEFT JOIN people op ON op.id=cm.owner_person_id
       LEFT JOIN people cpp ON cpp.id=cm.counterparty_person_id
       WHERE cm.conversation_id=?`,
      conversationId,
    ),
    database.getAllAsync<{
      id: string; person_id: string | null; person_name: string | null; kind: string; text: string;
      approval_status: string; segment_id: string | null; quote: string | null;
      start_ms: number | null; speaker_label: string | null; confidence: string; expires_at: string | null;
    }>(
      `SELECT pm.id,pm.person_id,
              CASE WHEN p.is_placeholder=1 THEN NULL ELSE p.name END person_name,
              pm.kind,pm.text,pm.approval_status,pm.segment_id,pm.quote,pm.start_ms,
              pm.speaker_label,pm.confidence,pm.expires_at
       FROM person_memories pm LEFT JOIN people p ON p.id=pm.person_id
       WHERE pm.conversation_id=?`,
      conversationId,
    ),
    database.getAllAsync<{
      id: string; text: string; approval_status: string; segment_id: string | null;
      quote: string | null; start_ms: number | null; speaker_label: string | null; confidence: string;
    }>(
      `SELECT id,text,approval_status,segment_id,quote,start_ms,speaker_label,confidence
       FROM decisions WHERE conversation_id=?`,
      conversationId,
    ),
  ]);

  const personBySpeaker = new Map(participants.map((row) => [row.speaker_label, row] as const));
  const namedById = new Map(namedPeople.map((person) => [person.id, person] as const));
  const speakerName = (label: string) => {
    const participant = personBySpeaker.get(label);
    return participant && !participant.is_placeholder ? participant.name : label;
  };
  const speakerPersonId = (label: string | null) =>
    (label ? personBySpeaker.get(label)?.person_id : undefined) ?? null;

  const docs: KnowledgeDoc[] = [];
  const edges: Edge[] = [];
  const meetingId = conversationId;

  for (const participant of participants) {
    edges.push({ srcType: "person", srcId: participant.person_id, relation: "participated_in", dstType: "meeting", dstId: meetingId });
  }

  const topics = (JSON.parse(conversation.topics_json) as unknown[])
    .filter((topic): topic is string => typeof topic === "string" && Boolean(topic.trim()));
  for (const topic of topics) {
    edges.push({ srcType: "meeting", srcId: meetingId, relation: "discusses", dstType: "topic", dstId: topic.trim().toLocaleLowerCase() });
  }

  const namedParticipantIds = [...new Set(
    participants.filter((row) => !row.is_placeholder).map((row) => row.person_id),
  )];
  docs.push({
    id: `${conversationId}:summary`,
    type: "summary",
    status: "confirmed",
    text: [
      conversation.main_goal ? `Goal: ${conversation.main_goal}` : "",
      conversation.summary ? `Summary: ${conversation.summary}` : "",
      topics.length ? `Topics: ${topics.join(", ")}` : "",
      namedParticipantIds.length
        ? `People: ${namedParticipantIds.map((id) => namedById.get(id)?.name).filter(Boolean).join(", ")}`
        : "",
    ].filter(Boolean).join("\n"),
    ordinal: 0,
    segmentIds: [],
    startMs: null,
    speakerLabel: null,
    quote: null,
    confidence: null,
    peopleIds: namedParticipantIds,
  });

  const passages = buildPassages(
    segments.map((segment) => ({
      id: segment.id,
      speakerLabel: segment.speaker_label,
      startMs: segment.start_ms,
      text: segment.clean_text || segment.raw_text,
    })),
    speakerName,
  );
  const passageBySegment = new Map<string, string>();
  for (const passage of passages) {
    const docId = `${conversationId}:passage:${passage.ordinal}`;
    // First passage wins so a fact points at the window that starts with its evidence.
    for (const segmentId of passage.segmentIds) {
      if (!passageBySegment.has(segmentId)) passageBySegment.set(segmentId, docId);
    }
    const speakerIds = [...new Set(passage.speakerLabels.map(speakerPersonId).filter((id): id is string => Boolean(id)))];
    for (const personId of speakerIds) {
      edges.push({ srcType: "person", srcId: personId, relation: "spoke", dstType: "doc", dstId: docId });
    }
    // Mentions are matched on what was said, not the "Name:" speaker prefixes.
    const spokenText = segments
      .filter((segment) => passage.segmentIds.includes(segment.id))
      .map((segment) => segment.clean_text || segment.raw_text)
      .join("\n");
    const mentioned = findMentionedPeople(spokenText, namedPeople);
    for (const personId of mentioned) {
      edges.push({ srcType: "doc", srcId: docId, relation: "mentions", dstType: "person", dstId: personId });
    }
    docs.push({
      id: docId,
      type: "passage",
      status: "confirmed",
      text: passage.text,
      ordinal: passage.ordinal + 1,
      segmentIds: passage.segmentIds,
      startMs: passage.startMs,
      speakerLabel: passage.speakerLabels.length === 1 ? passage.speakerLabels[0]! : null,
      quote: null,
      confidence: null,
      peopleIds: [...new Set([...speakerIds.filter((id) => namedById.has(id)), ...mentioned])],
    });
  }

  const supportedBy = (docId: string, segmentId: string | null) => {
    const passageId = segmentId ? passageBySegment.get(segmentId) : undefined;
    if (passageId) edges.push({ srcType: "doc", srcId: docId, relation: "supported_by", dstType: "doc", dstId: passageId });
  };

  for (const item of commitments) {
    const status = approvalToStatus(item.approval_status);
    if (!status) continue;
    const owner = item.owner_name ?? (item.direction === "i_owe" ? "You" : null);
    const counterparty = item.counterparty_name ?? (item.direction === "they_owe" ? "You" : null);
    docs.push({
      id: item.id,
      type: "commitment",
      status,
      text: [
        `Commitment: ${item.text}`,
        owner ? `Owner: ${owner}` : "",
        counterparty ? `Owed to: ${counterparty}` : "",
        `Status: ${item.status === "completed" ? "completed" : item.status === "cancelled" ? "cancelled" : "open"}`,
        item.due_at ? `Due: ${item.due_at}` : "",
      ].filter(Boolean).join("\n") + quoteLine(item.quote),
      ordinal: 0,
      segmentIds: item.segment_id ? [item.segment_id] : [],
      startMs: item.start_ms,
      speakerLabel: item.speaker_label,
      quote: item.quote,
      confidence: item.confidence,
      peopleIds: [item.owner_person_id, item.counterparty_person_id]
        .filter((id): id is string => Boolean(id && namedById.has(id))),
    });
    if (item.owner_person_id) edges.push({ srcType: "person", srcId: item.owner_person_id, relation: "owns", dstType: "doc", dstId: item.id });
    if (item.counterparty_person_id) edges.push({ srcType: "doc", srcId: item.id, relation: "owed_to", dstType: "person", dstId: item.counterparty_person_id });
    supportedBy(item.id, item.segment_id);
  }

  const now = new Date().toISOString();
  for (const item of memories) {
    const status = approvalToStatus(item.approval_status);
    if (!status || (item.expires_at && item.expires_at <= now)) continue;
    docs.push({
      id: item.id,
      type: "memory",
      status,
      text: `${item.person_name ? `About ${item.person_name}` : "Remembered"} (${item.kind.replace("_", " ")}): ${item.text}${quoteLine(item.quote)}`,
      ordinal: 0,
      segmentIds: item.segment_id ? [item.segment_id] : [],
      startMs: item.start_ms,
      speakerLabel: item.speaker_label,
      quote: item.quote,
      confidence: item.confidence,
      peopleIds: item.person_id && namedById.has(item.person_id) ? [item.person_id] : [],
    });
    if (item.person_id) edges.push({ srcType: "doc", srcId: item.id, relation: "about", dstType: "person", dstId: item.person_id });
    supportedBy(item.id, item.segment_id);
  }

  for (const item of decisions) {
    const status = approvalToStatus(item.approval_status);
    if (!status) continue;
    const speakerId = speakerPersonId(item.speaker_label);
    docs.push({
      id: item.id,
      type: "decision",
      status,
      text: `Decision: ${item.text}${quoteLine(item.quote)}`,
      ordinal: 0,
      segmentIds: item.segment_id ? [item.segment_id] : [],
      startMs: item.start_ms,
      speakerLabel: item.speaker_label,
      quote: item.quote,
      confidence: item.confidence,
      peopleIds: speakerId && namedById.has(speakerId) ? [speakerId] : [],
    });
    if (speakerId) edges.push({ srcType: "person", srcId: speakerId, relation: "stated", dstType: "doc", dstId: item.id });
    supportedBy(item.id, item.segment_id);
  }

  await database.withTransactionAsync(async () => {
    await deleteKnowledgeForConversation(database, conversationId, true);
    for (const doc of docs) {
      await database.runAsync(
        `INSERT INTO knowledge_docs
         (id,conversation_id,doc_type,status,title,text,ordinal,segment_ids_json,start_ms,
          speaker_label,quote,confidence,occurred_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        doc.id, conversationId, doc.type, doc.status, conversation.title, doc.text, doc.ordinal,
        JSON.stringify(doc.segmentIds), doc.startMs, doc.speakerLabel, doc.quote, doc.confidence,
        conversation.occurred_at,
      );
      const peopleNames = doc.peopleIds.flatMap((id) => namedById.get(id)?.names ?? []);
      await database.runAsync(
        "INSERT INTO knowledge_fts (doc_id,conversation_id,title,people,body) VALUES (?,?,?,?,?)",
        doc.id, conversationId, conversation.title, peopleNames.join(" "), doc.text,
      );
    }
    for (const edge of edges) {
      await database.runAsync(
        `INSERT OR IGNORE INTO knowledge_edges
         (conversation_id,src_type,src_id,relation,dst_type,dst_id) VALUES (?,?,?,?,?,?)`,
        conversationId, edge.srcType, edge.srcId, edge.relation, edge.dstType, edge.dstId,
      );
    }
    await database.runAsync(
      `INSERT INTO knowledge_index_state (conversation_id,version,status,error,updated_at)
       VALUES (?,?,'ready',NULL,?)
       ON CONFLICT(conversation_id) DO UPDATE SET version=excluded.version,status='ready',
         error=NULL,updated_at=excluded.updated_at`,
      conversationId, KNOWLEDGE_INDEX_VERSION, new Date().toISOString(),
    );
  });
}

/** Re-index the conversation owning a reviewed/edited commitment, fact or decision. */
export async function refreshKnowledgeForRow(
  table: "decisions" | "commitments" | "person_memories",
  id: string,
): Promise<void> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ conversation_id: string }>(
    `SELECT conversation_id FROM ${table} WHERE id=?`,
    id,
  );
  if (row) await refreshKnowledge([row.conversation_id]);
}

/** FTS phrase for a literal name: quoted, with embedded quotes doubled. */
function ftsPhrase(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/**
 * Conversations whose transcript mentions any of these names. Used after a
 * rename/merge so "mentions" edges in other meetings point at the right person.
 */
export async function conversationsMentioning(names: string[]): Promise<string[]> {
  const clean = [...new Set(names.map((name) => name.trim()).filter((name) => name.length >= 3))];
  if (!clean.length) return [];
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ conversation_id: string }>(
    `SELECT DISTINCT conversation_id FROM knowledge_fts
     WHERE knowledge_fts MATCH ?`,
    `body : (${clean.map(ftsPhrase).join(" OR ")})`,
  );
  return rows.map((row) => row.conversation_id);
}

/** Conversations whose derived knowledge references this person. */
export async function conversationsForPerson(personId: string): Promise<string[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ conversation_id: string }>(
    `SELECT conversation_id FROM conversation_people WHERE person_id=?
     UNION SELECT conversation_id FROM commitments WHERE owner_person_id=? OR counterparty_person_id=?
     UNION SELECT conversation_id FROM person_memories WHERE person_id=?
     UNION SELECT conversation_id FROM knowledge_edges
       WHERE (src_type='person' AND src_id=?) OR (dst_type='person' AND dst_id=?)`,
    personId, personId, personId, personId, personId, personId,
  );
  return rows.map((row) => row.conversation_id);
}
