import { getDatabase } from "./database";
import { displayNameSql } from "./personName";

/**
 * The person-centred map: the person, the conversations they were in (with
 * summaries), the topics those covered, who else was there, what you know
 * about them (facts and your notes) and open promises. All local data.
 */
export type GraphNodeType = "person" | "conversation" | "topic" | "other" | "fact" | "note" | "promise";

export type GraphNode = {
  id: string;
  type: GraphNodeType;
  label: string;
  /** Summary / full text, shown in the side card. */
  detail?: string | undefined;
  date?: string | undefined;
  /** What to open: a conversation id or a person id. */
  ref?: string | undefined;
};

export type GraphLink = { source: string; target: string };
export type PersonGraph = { nodes: GraphNode[]; links: GraphLink[] };

export const GRAPH_LIMITS = { conversations: 30, topics: 15, people: 15, facts: 20, promises: 10 } as const;

const OPEN_STATUSES = "('proposed','confirmed')";
const KEPT_APPROVALS = "('approved','corrected')";

export async function getPersonGraph(personId: string): Promise<PersonGraph | null> {
  const database = await getDatabase();
  const person = await database.getFirstAsync<{ id: string; name: string }>(
    `SELECT p.id, ${displayNameSql("p")} name FROM people p WHERE p.id=?`,
    personId,
  );
  if (!person) return null;

  const nodes: GraphNode[] = [{ id: `person:${person.id}`, type: "person", label: person.name, ref: person.id }];
  const links: GraphLink[] = [];
  const seen = new Set(nodes.map((node) => node.id));
  const add = (node: GraphNode) => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    nodes.push(node);
  };
  const link = (source: string, target: string) => {
    if (source !== target && seen.has(source) && seen.has(target)) links.push({ source, target });
  };
  const center = `person:${person.id}`;

  // Conversations, newest first.
  const conversations = await database.getAllAsync<{ id: string; title: string; summary: string; topics_json: string; at: string }>(
    `SELECT c.id, c.title, c.summary, c.topics_json, COALESCE(c.occurred_at, c.created_at) at
     FROM conversation_people cp JOIN conversations c ON c.id=cp.conversation_id
     WHERE cp.person_id=?
     ORDER BY at DESC
     LIMIT ${GRAPH_LIMITS.conversations}`,
    personId,
  );
  for (const conversation of conversations) {
    const id = `conversation:${conversation.id}`;
    add({ id, type: "conversation", label: conversation.title, detail: conversation.summary || undefined, date: conversation.at, ref: conversation.id });
    link(center, id);
  }
  const conversationIds = conversations.map((item) => item.id);

  // Topics: the most frequent across their conversations.
  const topicConversations = new Map<string, { label: string; conversations: Set<string> }>();
  for (const conversation of conversations) {
    let topics: unknown = [];
    try { topics = JSON.parse(conversation.topics_json); } catch { topics = []; }
    if (!Array.isArray(topics)) continue;
    for (const raw of topics) {
      if (typeof raw !== "string" || !raw.trim()) continue;
      const key = raw.trim().toLocaleLowerCase();
      const entry = topicConversations.get(key) ?? { label: raw.trim(), conversations: new Set<string>() };
      entry.conversations.add(conversation.id);
      topicConversations.set(key, entry);
    }
  }
  const topTopics = [...topicConversations.entries()]
    .sort((a, b) => b[1].conversations.size - a[1].conversations.size || a[1].label.localeCompare(b[1].label))
    .slice(0, GRAPH_LIMITS.topics);
  for (const [key, topic] of topTopics) {
    const id = `topic:${key}`;
    add({ id, type: "topic", label: topic.label, detail: `Came up in ${topic.conversations.size} conversation${topic.conversations.size === 1 ? "" : "s"}` });
    for (const conversationId of topic.conversations) link(id, `conversation:${conversationId}`);
  }

  // Other named people who were in the same conversations.
  if (conversationIds.length) {
    const marks = conversationIds.map(() => "?").join(",");
    const others = await database.getAllAsync<{ person_id: string; name: string; conversation_id: string }>(
      `SELECT cp.person_id, p.name, cp.conversation_id
       FROM conversation_people cp JOIN people p ON p.id=cp.person_id
       WHERE cp.conversation_id IN (${marks}) AND cp.person_id<>? AND p.is_placeholder=0`,
      ...conversationIds, personId,
    );
    const shared = new Map<string, { name: string; conversations: string[] }>();
    for (const row of others) {
      const entry = shared.get(row.person_id) ?? { name: row.name, conversations: [] };
      entry.conversations.push(row.conversation_id);
      shared.set(row.person_id, entry);
    }
    const topPeople = [...shared.entries()]
      .sort((a, b) => b[1].conversations.length - a[1].conversations.length || a[1].name.localeCompare(b[1].name))
      .slice(0, GRAPH_LIMITS.people);
    for (const [otherId, other] of topPeople) {
      const id = `other:${otherId}`;
      add({ id, type: "other", label: other.name, ref: otherId, detail: `In ${other.conversations.length} conversation${other.conversations.length === 1 ? "" : "s"} together` });
      for (const conversationId of other.conversations) link(id, `conversation:${conversationId}`);
    }
  }

  // What you know about them: AI facts you kept, then your own notes.
  const facts = await database.getAllAsync<{ id: string; kind: string; text: string; conversation_id: string; updated_at: string }>(
    `SELECT id, kind, text, conversation_id, updated_at FROM person_memories
     WHERE person_id=? AND approval_status IN ${KEPT_APPROVALS}
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY updated_at DESC LIMIT ${GRAPH_LIMITS.facts}`,
    personId, new Date().toISOString(),
  );
  for (const fact of facts) {
    const id = `fact:${fact.id}`;
    add({ id, type: "fact", label: shorten(fact.text), detail: fact.text, date: fact.updated_at, ref: fact.conversation_id });
    link(center, id);
    link(id, `conversation:${fact.conversation_id}`);
  }
  const notes = await database.getAllAsync<{ id: string; text: string; updated_at: string }>(
    `SELECT id, text, updated_at FROM person_notes WHERE person_id=? ORDER BY updated_at DESC LIMIT ${GRAPH_LIMITS.facts}`,
    personId,
  );
  for (const note of notes) {
    const id = `note:${note.id}`;
    add({ id, type: "note", label: shorten(note.text), detail: note.text, date: note.updated_at });
    link(center, id);
  }

  // Open promises between you and them.
  const promises = await database.getAllAsync<{ id: string; text: string; conversation_id: string; due_at: string | null }>(
    `SELECT id, text, conversation_id, due_at FROM commitments
     WHERE (owner_person_id=? OR counterparty_person_id=?)
       AND status IN ${OPEN_STATUSES} AND approval_status IN ${KEPT_APPROVALS}
     ORDER BY updated_at DESC LIMIT ${GRAPH_LIMITS.promises}`,
    personId, personId,
  );
  for (const promise of promises) {
    const id = `promise:${promise.id}`;
    add({ id, type: "promise", label: shorten(promise.text), detail: promise.text, date: promise.due_at ?? undefined, ref: promise.conversation_id });
    link(center, id);
    link(id, `conversation:${promise.conversation_id}`);
  }

  return { nodes, links };
}

function shorten(text: string, max = 42): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Topics across the person's conversations, most frequent first (for the knowledge base). */
export async function listPersonTopics(personId: string, limit = 20): Promise<Array<{ label: string; count: number }>> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ topics_json: string }>(
    `SELECT c.topics_json FROM conversation_people cp JOIN conversations c ON c.id=cp.conversation_id WHERE cp.person_id=?`,
    personId,
  );
  const counts = new Map<string, { label: string; count: number }>();
  for (const row of rows) {
    let topics: unknown = [];
    try { topics = JSON.parse(row.topics_json); } catch { topics = []; }
    if (!Array.isArray(topics)) continue;
    for (const raw of new Set(topics.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim()))) {
      const key = raw.toLocaleLowerCase();
      const entry = counts.get(key) ?? { label: raw, count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, limit);
}
