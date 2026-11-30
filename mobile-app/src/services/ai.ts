import type {
  AskHistoryMessage,
  AskResponse,
  EmbeddingVectorResponse,
} from "../contracts";
import { API_URL } from "../config/api";
import { authHeaders, readApiError } from "./apiFetch";
import {
  getDashboardAnalytics,
  type DashboardAnalytics,
  type SearchMemory,
} from "../db/insights";
import { answerLocalAnalytics } from "../search/localAnalytics";
import {
  EMPTY_SCOPE,
  describeScope,
  hybridSearch,
  isScoped,
  type AskScope,
} from "../search/knowledgeSearch";
import { buildAskHistory } from "./askHistory";
import { NOTES_SOURCE } from "../db/personNotes";
import { PROFILE_SOURCE } from "../db/personProfiles";

export type AskTurn = {
  id: string;
  question: string;
  answer: string | null;
  citations: string[];
  memories?: SearchMemory[];
  /** Person/meeting filters the question was asked with. */
  scope?: AskScope;
  error: string | null;
  loading: boolean;
};

export function turnsToHistory(turns: AskTurn[]): AskHistoryMessage[] {
  return buildAskHistory(turns);
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeaders()) },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await readApiError(response, "Request failed");
  return (await response.json()) as T;
}

function analyticsMemory(analytics: DashboardAnalytics): SearchMemory {
  return {
    id: "current",
    conversationId: "analytics",
    title: "Current local analytics",
    text: [
      `Total conversations: ${analytics.totalConversations}`,
      `Total recording time in milliseconds: ${analytics.recordingTimeMs}`,
      `Unique people: ${analytics.uniquePeople}`,
      `Pending tasks: ${analytics.pendingTasks}`,
      `Completed tasks: ${analytics.completedTasks}`,
      `Open commitments: ${analytics.pendingTasks}`,
      `Completed commitments: ${analytics.completedTasks}`,
      `Average meeting duration in milliseconds: ${analytics.averageDurationMs}`,
      `Most discussed topics: ${analytics.mostDiscussedTopics.map((item) => `${item.topic} (${item.count})`).join(", ")}`,
    ].join("\n"),
    score: 1,
  };
}

/** Context items that are not evidence from a specific conversation. */
export function isSyntheticMemory(memory: SearchMemory): boolean {
  // Your own notes about a person have no recording to open, like the profile overview.
  return memory.conversationId === "analytics" || memory.conversationId === "profile"
    || memory.conversationId === NOTES_SOURCE || memory.conversationId === PROFILE_SOURCE;
}

/**
 * Evidence for a question. Optional scope strictly limits the search to the
 * chosen people and/or meetings. Without network the semantic part is skipped
 * and keyword + graph retrieval still work on-device.
 */
export async function retrieveMemories(
  question: string,
  scope: AskScope = EMPTY_SCOPE,
): Promise<SearchMemory[]> {
  let queryVector: EmbeddingVectorResponse | null = null;
  try {
    queryVector = await post<EmbeddingVectorResponse>("/v1/ai/embed", { text: question });
  } catch {
    // Offline or signed out: keyword and graph retrieval remain available.
  }
  const [evidence, analytics] = await Promise.all([
    hybridSearch({ question, scope, queryVector }),
    isScoped(scope) ? Promise.resolve(null) : getDashboardAnalytics(),
  ]);
  return analytics ? [analyticsMemory(analytics), ...evidence] : evidence;
}

function contextText(memory: SearchMemory): string {
  const header = [
    memory.title,
    memory.occurredAt ? memory.occurredAt.slice(0, 10) : "",
    memory.status === "pending" ? "unconfirmed AI extraction" : "",
  ].filter(Boolean).join(" · ");
  return `${header}\n${memory.text}`;
}

export function askWithContext(
  question: string,
  memories: SearchMemory[],
  history: AskHistoryMessage[] = [],
  scope: AskScope = EMPTY_SCOPE,
): Promise<AskResponse> {
  const context = memories.map((memory) => ({
    id: `${memory.conversationId}:${memory.id}`,
    text: contextText(memory),
  }));
  if (isScoped(scope)) {
    context.unshift({
      id: "scope:current",
      text: `The user limited this question to ${describeScope(scope)}. Only memories from that scope were searched.`,
    });
  }
  return post<AskResponse>("/v1/ai/ask", { question, history, context: context.slice(0, 30) });
}

export function askGlobalWithContext(
  question: string,
  memories: SearchMemory[],
  history: AskHistoryMessage[] = [],
  scope: AskScope = EMPTY_SCOPE,
): Promise<AskResponse> {
  if (isScoped(scope)) {
    // Strict scope: say so instead of letting the model answer from nothing
    // (and spending credit on it).
    if (!memories.length) {
      return Promise.resolve({
        answer: `I couldn't find anything about that for ${describeScope(scope)} in your recordings.`,
        citations: [],
      });
    }
    return askWithContext(question, memories, history, scope);
  }
  return Promise.resolve(answerLocalAnalytics(question, memories))
    .then((local) => local ?? askWithContext(question, memories, history));
}
