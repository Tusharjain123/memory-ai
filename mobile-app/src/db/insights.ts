import { getDatabase } from "./database";

export type DashboardAnalytics = {
  totalConversations: number;
  recordingTimeMs: number;
  uniquePeople: number;
  pendingTasks: number;
  completedTasks: number;
  averageDurationMs: number;
  mostDiscussedTopics: Array<{ topic: string; count: number }>;
};

export type SearchMemory = {
  id: string;
  conversationId: string;
  title: string;
  text: string;
  score: number;
  quote?: string | null;
  startMs?: number | null;
  speakerLabel?: string | null;
  recordingUri?: string | null;
  confidence?: string | null;
  /** passage | summary | commitment | memory | decision, from the knowledge index. */
  docType?: string;
  /** "pending" = AI-extracted and not yet reviewed by the user. */
  status?: "confirmed" | "pending";
  /** When the conversation happened (ISO). */
  occurredAt?: string;
};

export type PersonMemory = {
  id: string;
  name: string;
  conversationCount: number;
  lastInteractionAt: string;
  topics: string[];
};

export async function getDashboardAnalytics(): Promise<DashboardAnalytics> {
  const database = await getDatabase();
  const [conversation, people, actions, topicRows] = await Promise.all([
    database.getFirstAsync<{
      total: number; duration: number; average_duration: number;
    }>(`SELECT COUNT(*) total, COALESCE(SUM(duration_ms),0) duration,
        COALESCE(AVG(duration_ms),0) average_duration FROM conversations`),
    database.getFirstAsync<{ total: number }>(
      "SELECT COUNT(*) total FROM people WHERE is_placeholder=0",
    ),
    database.getFirstAsync<{ pending: number; completed: number }>(
      `SELECT COALESCE(SUM(CASE WHEN status IN ('proposed','confirmed')
          AND approval_status IN ('approved','corrected') THEN 1 ELSE 0 END),0) pending,
       COALESCE(SUM(CASE WHEN status='completed'
          AND approval_status IN ('approved','corrected') THEN 1 ELSE 0 END),0) completed
       FROM commitments`,
    ),
    database.getAllAsync<{ topics_json: string }>("SELECT topics_json FROM conversations"),
  ]);
  const topicCounts = new Map<string, number>();
  for (const row of topicRows) {
    for (const topic of JSON.parse(row.topics_json) as string[]) {
      topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
    }
  }
  return {
    totalConversations: conversation?.total ?? 0,
    recordingTimeMs: conversation?.duration ?? 0,
    uniquePeople: people?.total ?? 0,
    pendingTasks: actions?.pending ?? 0,
    completedTasks: actions?.completed ?? 0,
    averageDurationMs: conversation?.average_duration ?? 0,
    mostDiscussedTopics: [...topicCounts.entries()]
      .map(([topic, count]) => ({ topic, count }))
      .sort((left, right) => right.count - left.count)
      .slice(0, 5),
  };
}

export async function listPeople(): Promise<PersonMemory[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{
    id: string;
    name: string;
    last_interaction_at: string;
    conversation_id: string;
    topics_json: string;
    is_placeholder: number;
  }>(
    `SELECT p.id,p.name,p.last_interaction_at,cp.conversation_id,c.topics_json,p.is_placeholder
     FROM people p
     JOIN conversation_people cp ON cp.person_id=p.id
     JOIN conversations c ON c.id=cp.conversation_id
     WHERE p.is_placeholder=0
     ORDER BY p.last_interaction_at DESC`,
  );
  const people = new Map<string, PersonMemory>();
  for (const row of rows) {
    const current = people.get(row.id) ?? {
      id: row.id,
      name: row.name,
      conversationCount: 0,
      lastInteractionAt: row.last_interaction_at,
      topics: [],
    };
    current.conversationCount += 1;
    current.topics = [
      ...new Set([...current.topics, ...(JSON.parse(row.topics_json) as string[])]),
    ];
    people.set(row.id, current);
  }
  return [...people.values()];
}
