import { randomUUID } from "expo-crypto";
import { getDatabase } from "./database";
import type { AskTurn } from "../services/ai";
import { isScoped, parseScope, type AskScope } from "../search/knowledgeSearch";

type AskTurnRow = {
  id: string;
  conversation_id: string | null;
  chat_id?: string | null;
  question: string;
  answer: string | null;
  citations_json: string;
  error: string | null;
  scope_json: string | null;
  created_at: string;
  updated_at: string;
};

function rowToTurn(row: AskTurnRow): AskTurn {
  let citations: string[] = [];
  try {
    const parsed = JSON.parse(row.citations_json) as unknown;
    if (Array.isArray(parsed)) {
      citations = parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    citations = [];
  }
  return {
    id: row.id,
    question: row.question,
    answer: row.answer,
    citations,
    error: row.error,
    scope: parseScope(row.scope_json),
    loading: false,
  };
}

export async function listAskTurns(conversationId?: string | null): Promise<AskTurn[]> {
  const database = await getDatabase();
  const rows = conversationId
    ? await database.getAllAsync<AskTurnRow>(
        "SELECT * FROM ask_turns WHERE conversation_id = ? ORDER BY created_at ASC",
        conversationId,
      )
    : await database.getAllAsync<AskTurnRow>(
        "SELECT * FROM ask_turns WHERE conversation_id IS NULL ORDER BY created_at ASC",
      );
  return rows.map(rowToTurn);
}

export async function createAskTurn(input: {
  conversationId?: string | null;
  /** Global Ask: the chat this question belongs to. */
  chatId?: string | null;
  question: string;
  scope?: AskScope;
}): Promise<string> {
  const database = await getDatabase();
  const id = randomUUID();
  const now = new Date().toISOString();
  await database.runAsync(
    `INSERT INTO ask_turns
      (id, conversation_id, chat_id, question, answer, citations_json, error, scope_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, '[]', NULL, ?, ?, ?)`,
    id,
    input.conversationId ?? null,
    input.chatId ?? null,
    input.question.trim(),
    input.scope && isScoped(input.scope) ? JSON.stringify(input.scope) : null,
    now,
    now,
  );
  if (input.chatId) {
    await database.runAsync("UPDATE ask_chats SET updated_at = ? WHERE id = ?", now, input.chatId);
    notifyChats();
  }
  return id;
}

export async function completeAskTurn(
  id: string,
  result: { answer: string; citations: string[] },
): Promise<void> {
  const database = await getDatabase();
  const now = new Date().toISOString();
  await database.runAsync(
    `UPDATE ask_turns
     SET answer = ?, citations_json = ?, error = NULL, updated_at = ?
     WHERE id = ?`,
    result.answer,
    JSON.stringify(result.citations),
    now,
    id,
  );
}

export async function failAskTurn(id: string, error: string): Promise<void> {
  const database = await getDatabase();
  const now = new Date().toISOString();
  await database.runAsync(
    "UPDATE ask_turns SET error = ?, updated_at = ? WHERE id = ?",
    error,
    now,
    id,
  );
}

export async function clearAskTurns(conversationId?: string | null): Promise<void> {
  const database = await getDatabase();
  if (conversationId) {
    await database.runAsync(
      "DELETE FROM ask_turns WHERE conversation_id = ?",
      conversationId,
    );
    return;
  }
  await database.runAsync("DELETE FROM ask_turns WHERE conversation_id IS NULL");
}

/** Every question ever asked, across Home and per-memory chats. */
export async function countAskTurns(): Promise<number> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ total: number }>("SELECT COUNT(*) total FROM ask_turns");
  return row?.total ?? 0;
}

/* ── Ask chats (global Ask history, stored only on this device) ── */

export type AskChat = { id: string; title: string; createdAt: string; updatedAt: string; turnCount: number };

const chatListeners = new Set<() => void>();

/** Lets the chat list refresh when a chat is created, renamed, used or deleted. */
export function onAskChatsChanged(listener: () => void): () => void {
  chatListeners.add(listener);
  return () => chatListeners.delete(listener);
}

function notifyChats(): void {
  for (const listener of chatListeners) listener();
}

/** A chat is named after its first question, shortened to fit a list row. */
export function chatTitleFrom(question: string): string {
  const clean = question.replace(/\s+/g, " ").trim();
  if (clean.length <= 60) return clean || "New chat";
  const cut = clean.slice(0, 60);
  const space = cut.lastIndexOf(" ");
  return `${(space > 30 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export async function listAskChats(): Promise<AskChat[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ id: string; title: string; created_at: string; updated_at: string; turn_count: number }>(
    `SELECT c.id, c.title, c.created_at, c.updated_at,
            (SELECT COUNT(*) FROM ask_turns t WHERE t.chat_id = c.id) turn_count
     FROM ask_chats c
     ORDER BY c.updated_at DESC`,
  );
  return rows.map((row) => ({ id: row.id, title: row.title, createdAt: row.created_at, updatedAt: row.updated_at, turnCount: row.turn_count }));
}

export async function createAskChat(firstQuestion: string): Promise<string> {
  const database = await getDatabase();
  const id = randomUUID();
  const now = new Date().toISOString();
  await database.runAsync(
    "INSERT INTO ask_chats (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
    id, chatTitleFrom(firstQuestion), now, now,
  );
  notifyChats();
  return id;
}

export async function renameAskChat(id: string, title: string): Promise<void> {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!clean) return;
  const database = await getDatabase();
  await database.runAsync("UPDATE ask_chats SET title = ? WHERE id = ?", clean, id);
  notifyChats();
}

/** Deletes the chat and its questions (turns cascade). */
export async function deleteAskChat(id: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync("DELETE FROM ask_turns WHERE chat_id = ?", id);
  await database.runAsync("DELETE FROM ask_chats WHERE id = ?", id);
  notifyChats();
}

export async function listChatTurns(chatId: string): Promise<AskTurn[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<AskTurnRow>(
    "SELECT * FROM ask_turns WHERE chat_id = ? ORDER BY created_at ASC",
    chatId,
  );
  return rows.map(rowToTurn);
}
