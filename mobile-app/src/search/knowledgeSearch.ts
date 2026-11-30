import type { SQLiteBindValue } from "expo-sqlite";
import { getDatabase } from "../db/database";
import type { SearchMemory } from "../db/insights";
import { processKnowledgeQueue } from "../db/knowledge";
import {
  buildFtsQuery,
  cosineSimilarity,
  findMentionedPeople,
  queryTerms,
  reciprocalRankFusion,
  tokenize,
} from "./rank";

type Database = Awaited<ReturnType<typeof getDatabase>>;

/** Optional Ask filters. Labels are stored so saved turns can show their scope. */
export type AskScope = {
  people: Array<{ id: string; name: string }>;
  meetings: Array<{ id: string; title: string }>;
  /** Folders: only memories filed in them. Optional so older saved scopes still parse. */
  folders?: Array<{ id: string; name: string }>;
};

export const EMPTY_SCOPE: AskScope = { people: [], meetings: [], folders: [] };

export function isScoped(scope: AskScope): boolean {
  return scope.people.length > 0 || scope.meetings.length > 0 || (scope.folders?.length ?? 0) > 0;
}

/** Stable identity of a scope, used to keep chat history within the same scope. */
export function scopeKey(scope: AskScope | null | undefined): string {
  if (!scope) return "";
  const people = scope.people.map((item) => item.id).sort();
  const meetings = scope.meetings.map((item) => item.id).sort();
  const folders = (scope.folders ?? []).map((item) => item.id).sort();
  if (!people.length && !meetings.length && !folders.length) return "";
  return `p:${people.join(",")}|m:${meetings.join(",")}${folders.length ? `|f:${folders.join(",")}` : ""}`;
}

export function describeScope(scope: AskScope): string {
  const parts = [
    scope.people.length ? scope.people.map((item) => item.name).join(" or ") : "",
    scope.meetings.length ? `in ${scope.meetings.map((item) => `“${item.title}”`).join(" or ")}` : "",
    scope.folders?.length ? `in the folder${scope.folders.length === 1 ? "" : "s"} ${scope.folders.map((item) => `“${item.name}”`).join(" or ")}` : "",
  ].filter(Boolean);
  return parts.join(" ");
}

export function parseScope(json: string | null | undefined): AskScope {
  if (!json) return EMPTY_SCOPE;
  try {
    const value = JSON.parse(json) as Partial<AskScope>;
    const folders = Array.isArray(value.folders)
      ? value.folders.filter((item) => typeof item?.id === "string").map((item) => ({ id: item.id, name: String(item.name ?? "") }))
      : [];
    return {
      // Only present when a folder was tagged, so older saved scopes read back unchanged.
      ...(folders.length ? { folders } : {}),
      people: Array.isArray(value.people)
        ? value.people.filter((item) => typeof item?.id === "string").map((item) => ({ id: item.id, name: String(item.name ?? "") }))
        : [],
      meetings: Array.isArray(value.meetings)
        ? value.meetings.filter((item) => typeof item?.id === "string").map((item) => ({ id: item.id, title: String(item.title ?? "") }))
        : [],
    };
  } catch {
    return EMPTY_SCOPE;
  }
}

type DocRow = {
  id: string;
  conversation_id: string;
  doc_type: string;
  status: string;
  title: string;
  text: string;
  start_ms: number | null;
  speaker_label: string | null;
  quote: string | null;
  confidence: string | null;
  occurred_at: string;
  recording_uri: string | null;
};

const FACT_TYPES = new Set(["commitment", "memory", "decision"]);
const MIN_VECTOR_SIMILARITY = 0.2;

// Parsed embedding vectors keyed by row id. Embedding rows are immutable, so a
// cached vector never goes stale; rows of deleted meetings are simply never
// selected again and are pruned on the next full pass.
const vectorCache = new Map<number, Float32Array>();

function placeholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(",");
}

/** Run an `IN (...)` query in chunks to stay under SQLite's variable limit. */
async function chunkedAll<T>(
  database: Database,
  values: string[],
  build: (marks: string) => string,
  leading: SQLiteBindValue[] = [],
): Promise<T[]> {
  const rows: T[] = [];
  for (let index = 0; index < values.length; index += 400) {
    const chunk = values.slice(index, index + 400);
    rows.push(...await database.getAllAsync<T>(build(placeholders(chunk.length)), ...leading, ...chunk));
  }
  return rows;
}

type ScopeFilter = {
  /** Conversations a doc may come from without a direct person link (null = all). */
  conversations: Set<string> | null;
  /** Docs allowed regardless of conversation because they are linked to a scoped person. */
  linkedDocs: Set<string>;
  allows: (docId: string, conversationId: string) => boolean;
  /** Conversations worth querying at all. */
  candidateConversations: string[] | null;
};

async function linkedDocsForPeople(database: Database, personIds: string[]): Promise<Array<{ id: string; conversation_id: string }>> {
  if (!personIds.length) return [];
  const marks = placeholders(personIds.length);
  return database.getAllAsync<{ id: string; conversation_id: string }>(
    `SELECT DISTINCT d.id,d.conversation_id FROM knowledge_docs d
     WHERE d.id IN (
       SELECT dst_id FROM knowledge_edges WHERE src_type='person' AND dst_type='doc' AND src_id IN (${marks})
       UNION
       SELECT src_id FROM knowledge_edges WHERE dst_type='person' AND src_type='doc' AND dst_id IN (${marks})
     )`,
    ...personIds, ...personIds,
  );
}

async function resolveScope(database: Database, scope: AskScope): Promise<ScopeFilter> {
  const personIds = scope.people.map((item) => item.id);
  const folderIds = (scope.folders ?? []).map((item) => item.id);
  // Meetings and folders both pick *which memories*; any of them may match.
  const meetingIds = new Set(scope.meetings.map((item) => item.id));
  if (folderIds.length) {
    const filed = await database.getAllAsync<{ conversation_id: string }>(
      `SELECT DISTINCT conversation_id FROM folder_recordings
       WHERE deleted_at IS NULL AND folder_id IN (${placeholders(folderIds.length)})`,
      ...folderIds,
    );
    for (const row of filed) meetingIds.add(row.conversation_id);
  }
  // A folder that holds nothing must still restrict (to nothing), not widen to everything.
  const placeScoped = scope.meetings.length > 0 || folderIds.length > 0;
  if (!personIds.length && !placeScoped) {
    return { conversations: null, linkedDocs: new Set(), allows: () => true, candidateConversations: null };
  }
  let personConversations: Set<string> | null = null;
  const linkedDocs = new Set<string>();
  const linkedConversations = new Set<string>();
  if (personIds.length) {
    const rows = await database.getAllAsync<{ conversation_id: string }>(
      `SELECT DISTINCT conversation_id FROM conversation_people WHERE person_id IN (${placeholders(personIds.length)})`,
      ...personIds,
    );
    personConversations = new Set(rows.map((row) => row.conversation_id));
    for (const doc of await linkedDocsForPeople(database, personIds)) {
      linkedDocs.add(doc.id);
      linkedConversations.add(doc.conversation_id);
    }
  }
  // Within a category any selection matches; across categories both must hold.
  const allows = (docId: string, conversationId: string) => {
    if (placeScoped && !meetingIds.has(conversationId)) return false;
    if (personConversations && !personConversations.has(conversationId) && !linkedDocs.has(docId)) return false;
    return true;
  };
  let candidates: Set<string>;
  if (placeScoped) {
    candidates = new Set(meetingIds);
  } else {
    candidates = new Set([...(personConversations ?? []), ...linkedConversations]);
  }
  return {
    conversations: personConversations,
    linkedDocs,
    allows,
    candidateConversations: [...candidates],
  };
}

async function ftsCandidates(
  database: Database,
  question: string,
  filter: ScopeFilter,
): Promise<Array<{ id: string; conversationId: string }>> {
  const match = buildFtsQuery(question);
  if (!match) return [];
  if (filter.candidateConversations && !filter.candidateConversations.length) return [];
  const conversations = filter.candidateConversations;
  // Column weights: doc_id, conversation_id (unindexed), title, people, body.
  // bm25() is lower-is-better.
  type Row = { doc_id: string; conversation_id: string; rank: number };
  const select = "SELECT doc_id,conversation_id,bm25(knowledge_fts,0,0,1.5,2.5,1.0) rank FROM knowledge_fts";
  const rows = conversations
    ? (await chunkedAll<Row>(
        database,
        conversations,
        (marks) => `${select} WHERE knowledge_fts MATCH ? AND conversation_id IN (${marks}) ORDER BY rank LIMIT 120`,
        [match],
      )).sort((left, right) => left.rank - right.rank)
    : await database.getAllAsync<Row>(`${select} WHERE knowledge_fts MATCH ? ORDER BY rank LIMIT 120`, match);
  return rows
    .filter((row) => filter.allows(row.doc_id, row.conversation_id))
    .slice(0, 40)
    .map((row) => ({ id: row.doc_id, conversationId: row.conversation_id }));
}

async function vectorCandidates(
  database: Database,
  query: { vector: number[]; model: string },
  filter: ScopeFilter,
): Promise<string[]> {
  if (filter.candidateConversations && !filter.candidateConversations.length) return [];
  type MetaRow = { id: number; conversation_id: string; source_type: string; source_id: string };
  const rows = filter.candidateConversations
    ? await chunkedAll<MetaRow>(
        database,
        filter.candidateConversations,
        (marks) => `SELECT id,conversation_id,source_type,source_id FROM embeddings
                    WHERE model=? AND conversation_id IN (${marks})`,
        [query.model],
      )
    : await database.getAllAsync<MetaRow>(
        "SELECT id,conversation_id,source_type,source_id FROM embeddings WHERE model=?",
        query.model,
      );
  const missing = rows.filter((row) => !vectorCache.has(row.id)).map((row) => String(row.id));
  const loaded = await chunkedAll<{ id: number; vector_json: string }>(
    database,
    missing,
    (marks) => `SELECT id,vector_json FROM embeddings WHERE id IN (${marks})`,
  );
  for (const row of loaded) {
    try {
      vectorCache.set(row.id, Float32Array.from(JSON.parse(row.vector_json) as number[]));
    } catch {
      // A malformed vector is skipped rather than failing the whole search.
    }
  }
  if (!filter.candidateConversations) {
    const live = new Set(rows.map((row) => row.id));
    for (const id of vectorCache.keys()) if (!live.has(id)) vectorCache.delete(id);
  }
  const scored = rows
    .map((row) => ({ row, score: vectorCache.has(row.id) ? cosineSimilarity(query.vector, vectorCache.get(row.id)!) : -1 }))
    .filter((item) => item.score >= MIN_VECTOR_SIMILARITY)
    .sort((left, right) => right.score - left.score)
    .slice(0, 30);
  if (!scored.length) return [];
  // Segment vectors map onto the passage that contains the segment.
  const conversations = [...new Set(scored.map((item) => item.row.conversation_id))];
  const passages = await chunkedAll<{ id: string; segment_ids_json: string }>(
    database,
    conversations,
    (marks) => `SELECT id,segment_ids_json FROM knowledge_docs
                WHERE doc_type='passage' AND conversation_id IN (${marks}) ORDER BY ordinal`,
  );
  const passageBySegment = new Map<string, string>();
  for (const passage of passages) {
    for (const segmentId of JSON.parse(passage.segment_ids_json) as string[]) {
      if (!passageBySegment.has(segmentId)) passageBySegment.set(segmentId, passage.id);
    }
  }
  const ids: string[] = [];
  for (const { row } of scored) {
    const docId = row.source_type === "segment"
      ? passageBySegment.get(row.source_id)
      : `${row.conversation_id}:summary`;
    if (docId && !ids.includes(docId) && filter.allows(docId, row.conversation_id)) ids.push(docId);
  }
  return ids;
}

async function loadNamedPeople(database: Database): Promise<Array<{ id: string; names: string[] }>> {
  const rows = await database.getAllAsync<{ id: string; name: string; alias: string | null }>(
    `SELECT p.id,p.name,a.alias FROM people p
     LEFT JOIN person_aliases a ON a.person_id=p.id
     WHERE p.is_placeholder=0`,
  );
  const people = new Map<string, string[]>();
  for (const row of rows) {
    const names = people.get(row.id) ?? [row.name];
    if (row.alias) names.push(row.alias);
    people.set(row.id, names);
  }
  return [...people.entries()].map(([id, names]) => ({ id, names }));
}

/**
 * Graph hops from the question: (1) facts/commitments/decisions linked to the
 * people in scope or named in the question, (2) facts whose evidence passage
 * already ranked well, (3) meeting summaries for topics named in the question.
 */
async function graphCandidates(
  database: Database,
  question: string,
  focusPeople: string[],
  seedPassages: string[],
  filter: ScopeFilter,
): Promise<string[]> {
  const terms = queryTerms(question);
  const ordered: string[] = [];
  const add = (id: string, conversationId: string) => {
    if (!ordered.includes(id) && filter.allows(id, conversationId)) ordered.push(id);
  };

  if (focusPeople.length) {
    const linked = await linkedDocsForPeople(database, focusPeople);
    const facts = linked.length
      ? await chunkedAll<{ id: string; conversation_id: string; text: string; status: string; occurred_at: string }>(
          database,
          linked.map((doc) => doc.id),
          (marks) => `SELECT id,conversation_id,text,status,occurred_at FROM knowledge_docs
                      WHERE doc_type IN ('commitment','memory','decision') AND id IN (${marks})`,
        )
      : [];
    const overlap = (text: string) => {
      const words = tokenize(text);
      return terms.filter((term) => words.some((word) => word.startsWith(term.slice(0, Math.max(4, term.length - 3))))).length;
    };
    facts
      .map((fact) => ({ fact, overlap: overlap(fact.text) }))
      .sort((left, right) =>
        right.overlap - left.overlap
        || Number(right.fact.status === "confirmed") - Number(left.fact.status === "confirmed")
        || right.fact.occurred_at.localeCompare(left.fact.occurred_at))
      .slice(0, 20)
      .forEach(({ fact }) => add(fact.id, fact.conversation_id));
  }

  if (seedPassages.length) {
    const supported = await chunkedAll<{ src_id: string; conversation_id: string }>(
      database,
      seedPassages,
      (marks) => `SELECT src_id,conversation_id FROM knowledge_edges
                  WHERE relation='supported_by' AND dst_type='doc' AND dst_id IN (${marks})`,
    );
    supported.forEach((row) => add(row.src_id, row.conversation_id));
  }

  if (terms.length) {
    const topics = await database.getAllAsync<{ meeting: string; topic: string }>(
      "SELECT src_id meeting,dst_id topic FROM knowledge_edges WHERE relation='discusses'",
    );
    for (const row of topics) {
      const topicTerms = queryTerms(row.topic);
      if (topicTerms.length && topicTerms.every((term) => terms.includes(term))) {
        add(`${row.meeting}:summary`, row.meeting);
      }
    }
  }
  return ordered.slice(0, 30);
}

async function personOverviews(database: Database, people: AskScope["people"]): Promise<SearchMemory[]> {
  const overviews: SearchMemory[] = [];
  for (const person of people.slice(0, 3)) {
    const [profile, aliases, meetings, open, notes, living] = await Promise.all([
      database.getFirstAsync<{ name: string; relationship: string | null; notes: string | null }>(
        "SELECT name,relationship,notes FROM people WHERE id=?",
        person.id,
      ),
      database.getAllAsync<{ alias: string }>("SELECT alias FROM person_aliases WHERE person_id=?", person.id),
      database.getAllAsync<{ title: string; occurred_at: string }>(
        `SELECT c.title,COALESCE(c.occurred_at,c.created_at) occurred_at
         FROM conversation_people cp JOIN conversations c ON c.id=cp.conversation_id
         WHERE cp.person_id=? ORDER BY occurred_at DESC`,
        person.id,
      ),
      database.getFirstAsync<{ total: number }>(
        `SELECT COUNT(*) total FROM commitments
         WHERE (owner_person_id=? OR counterparty_person_id=?)
           AND status IN ('proposed','confirmed') AND approval_status IN ('approved','corrected')`,
        person.id, person.id,
      ),
      database.getAllAsync<{ kind: string; text: string }>(
        "SELECT kind,text FROM person_notes WHERE person_id=? ORDER BY updated_at DESC LIMIT 20",
        person.id,
      ),
      database.getFirstAsync<{ profile_json: string }>("SELECT profile_json FROM person_profiles WHERE person_id=?", person.id),
    ]);
    let summary = "";
    try {
      const parsed = living ? JSON.parse(living.profile_json) as { summary?: string; openThreads?: string[] } : null;
      if (parsed?.summary) summary = `Profile so far: ${parsed.summary}${parsed.openThreads?.length ? ` Open threads: ${parsed.openThreads.join("; ")}` : ""}`;
    } catch {
      summary = "";
    }
    if (!profile) continue;
    overviews.push({
      id: person.id,
      conversationId: "profile",
      title: `Profile: ${profile.name}`,
      text: [
        `Name: ${profile.name}`,
        summary,
        aliases.length ? `Also known as: ${aliases.map((item) => item.alias).join(", ")}` : "",
        profile.relationship ? `Relationship: ${profile.relationship}` : "",
        profile.notes ? `Notes: ${profile.notes}` : "",
        notes.length ? `Your knowledge base about them:\n${notes.map((item) => `- (${item.kind.replace("_", " ")}) ${item.text}`).join("\n")}` : "",
        `Recorded conversations together: ${meetings.length}`,
        meetings.length
          ? `Recent: ${meetings.slice(0, 8).map((item) => `${item.title} (${item.occurred_at.slice(0, 10)})`).join("; ")}`
          : "",
        `Open confirmed commitments: ${open?.total ?? 0}`,
      ].filter(Boolean).join("\n"),
      score: 1,
    });
  }
  return overviews;
}

/**
 * Hybrid retrieval over the knowledge index: BM25 keyword search, semantic
 * vector search and graph hops are ranked independently, fused with
 * reciprocal rank fusion, then boosted for confirmed facts and for evidence
 * directly about the people in focus. Person/meeting scope is a strict filter.
 */
export async function hybridSearch(input: {
  question: string;
  scope?: AskScope;
  queryVector?: { vector: number[]; model: string } | null;
  limit?: number;
}): Promise<SearchMemory[]> {
  const scope = input.scope ?? EMPTY_SCOPE;
  const limit = input.limit ?? 16;
  // Make sure a just-saved or just-renamed meeting is searchable.
  await processKnowledgeQueue().catch(() => undefined);
  const database = await getDatabase();
  const filter = await resolveScope(database, scope);

  const namedPeople = await loadNamedPeople(database);
  const scopedPeople = scope.people.map((item) => item.id);
  const focusPeople = [...new Set([...scopedPeople, ...findMentionedPeople(input.question, namedPeople)])];

  const [fts, vector] = await Promise.all([
    ftsCandidates(database, input.question, filter),
    input.queryVector ? vectorCandidates(database, input.queryVector, filter).catch(() => []) : Promise.resolve([]),
  ]);
  const ftsIds = fts.map((item) => item.id);
  const seedPassages = [...ftsIds.slice(0, 6), ...vector.slice(0, 6)].filter((id) => id.includes(":passage:"));
  const graph = await graphCandidates(database, input.question, focusPeople, seedPassages, filter);

  const fused = reciprocalRankFusion([ftsIds, vector, graph]);
  const focusLinked = focusPeople.length
    ? new Set((await linkedDocsForPeople(database, focusPeople)).map((doc) => doc.id))
    : new Set<string>();

  // Meeting-scoped questions ("summarize this") always see the meeting itself.
  if (scope.meetings.length) {
    for (const meeting of scope.meetings) {
      const summaryId = `${meeting.id}:summary`;
      if (filter.allows(summaryId, meeting.id) && !fused.has(summaryId)) fused.set(summaryId, 0.5 / 61);
    }
    if (fused.size < 8) {
      const opening = await chunkedAll<{ id: string; conversation_id: string }>(
        database,
        scope.meetings.map((item) => item.id),
        (marks) => `SELECT id,conversation_id FROM knowledge_docs
                    WHERE doc_type='passage' AND conversation_id IN (${marks})
                    ORDER BY ordinal LIMIT 12`,
      );
      opening
        .filter((row) => filter.allows(row.id, row.conversation_id) && !fused.has(row.id))
        .forEach((row, index) => fused.set(row.id, 0.25 / (61 + index)));
    }
  }

  if (!fused.size) return isScoped(scope) && scope.people.length ? personOverviews(database, scope.people) : [];

  const ids = [...fused.keys()];
  const rows = await chunkedAll<DocRow>(
    database,
    ids,
    (marks) => `SELECT d.id,d.conversation_id,d.doc_type,d.status,d.title,d.text,d.start_ms,
                       d.speaker_label,d.quote,d.confidence,d.occurred_at,c.recording_uri
                FROM knowledge_docs d LEFT JOIN conversations c ON c.id=d.conversation_id
                WHERE d.id IN (${marks})`,
  );
  const scored = rows.map((row) => {
    let score = fused.get(row.id) ?? 0;
    // A fact owned by / about the person in focus beats a passage they merely spoke in.
    if (focusLinked.has(row.id)) score *= FACT_TYPES.has(row.doc_type) ? 1.3 : 1.1;
    // Unreviewed extractions still rank (they carry a quote) but below reviewed ones.
    if (row.status === "pending") score *= 0.9;
    else if (FACT_TYPES.has(row.doc_type)) score *= 1.1;
    return { row, score };
  }).sort((left, right) => right.score - left.score).slice(0, limit);

  const evidence: SearchMemory[] = scored.map(({ row, score }) => ({
    id: row.id,
    conversationId: row.conversation_id,
    title: row.title,
    text: row.text,
    score,
    quote: row.quote,
    startMs: row.start_ms,
    speakerLabel: row.speaker_label,
    recordingUri: row.recording_uri,
    confidence: row.confidence,
    docType: row.doc_type,
    status: row.status === "pending" ? "pending" : "confirmed",
    occurredAt: row.occurred_at,
  }));
  return scope.people.length ? [...await personOverviews(database, scope.people), ...evidence] : evidence;
}
