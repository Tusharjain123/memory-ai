import type {
  ApprovalStatus,
  CommitmentDirection,
  CommitmentStatus,
  ConfidenceLevel,
  MemoryClass,
} from "../contracts";
import { getDatabase } from "./database";
import { refreshKnowledgeForRow } from "./knowledge";
import { displayNameSql, displayPersonName } from "./personName";

export type CommitmentRecord = {
  id: string;
  conversationId: string;
  conversationTitle: string;
  text: string;
  direction: CommitmentDirection;
  ownerPersonId: string | null;
  ownerName: string | null;
  counterpartyPersonId: string | null;
  counterpartyName: string | null;
  dueAt: string | null;
  confidence: ConfidenceLevel;
  status: CommitmentStatus;
  memoryClass: MemoryClass;
  approvalStatus: ApprovalStatus;
  segmentId: string | null;
  quote: string | null;
  startMs: number | null;
  speakerLabel: string | null;
  expiresAt: string | null;
  /** When to remind (synced to every device); null when none is set. */
  remindAt: string | null;
  recordingUri: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CommitmentFilter = "open" | "mine" | "theirs" | "completed";

type CommitmentRow = {
  id: string;
  conversation_id: string;
  conversation_title: string;
  text: string;
  direction: CommitmentDirection;
  owner_person_id: string | null;
  owner_name: string | null;
  counterparty_person_id: string | null;
  counterparty_name: string | null;
  due_at: string | null;
  confidence: ConfidenceLevel;
  status: CommitmentStatus;
  memory_class: MemoryClass;
  approval_status: ApprovalStatus;
  segment_id: string | null;
  quote: string | null;
  start_ms: number | null;
  speaker_label: string | null;
  expires_at: string | null;
  remind_at: string | null;
  recording_uri: string | null;
  created_at: string;
  updated_at: string;
};

function mapRow(row: CommitmentRow): CommitmentRecord {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    conversationTitle: row.conversation_title,
    text: row.text,
    direction: row.direction,
    ownerPersonId: row.owner_person_id,
    ownerName: row.owner_name,
    counterpartyPersonId: row.counterparty_person_id,
    counterpartyName: row.counterparty_name,
    dueAt: row.due_at,
    confidence: row.confidence,
    status: row.status,
    memoryClass: row.memory_class,
    approvalStatus: row.approval_status,
    segmentId: row.segment_id,
    quote: row.quote,
    startMs: row.start_ms,
    speakerLabel: row.speaker_label,
    expiresAt: row.expires_at,
    remindAt: row.remind_at,
    recordingUri: row.recording_uri,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_COMMITMENT = `
SELECT cm.id,cm.conversation_id,c.title conversation_title,cm.text,cm.direction,
       cm.owner_person_id,${displayNameSql("op")} owner_name,cm.counterparty_person_id,${displayNameSql("cp")} counterparty_name,
       cm.due_at,cm.confidence,cm.status,cm.memory_class,cm.approval_status,
       cm.segment_id,cm.quote,cm.start_ms,cm.speaker_label,cm.expires_at,cm.remind_at,
       c.recording_uri,cm.created_at,cm.updated_at
FROM commitments cm
JOIN conversations c ON c.id = cm.conversation_id
LEFT JOIN people op ON op.id = cm.owner_person_id
LEFT JOIN people cp ON cp.id = cm.counterparty_person_id
`;

export async function listCommitments(
  filter: CommitmentFilter = "open",
): Promise<CommitmentRecord[]> {
  const database = await getDatabase();
  const clauses: string[] = ["cm.approval_status IN ('approved','corrected','pending')"];
  if (filter === "open") {
    clauses.push("cm.status IN ('proposed','confirmed')");
    clauses.push("cm.approval_status != 'pending'");
  } else if (filter === "mine") {
    clauses.push("cm.direction IN ('i_owe','mutual')");
    clauses.push("cm.status IN ('proposed','confirmed')");
    clauses.push("cm.approval_status != 'pending'");
  } else if (filter === "theirs") {
    clauses.push("cm.direction IN ('they_owe','mutual')");
    clauses.push("cm.status IN ('proposed','confirmed')");
    clauses.push("cm.approval_status != 'pending'");
  } else {
    clauses.push("cm.status = 'completed'");
  }
  const rows = await database.getAllAsync<CommitmentRow>(
    `${SELECT_COMMITMENT}
     WHERE ${clauses.join(" AND ")}
     ORDER BY
       CASE WHEN cm.due_at IS NULL THEN 1 ELSE 0 END,
       cm.due_at ASC,
       cm.updated_at DESC`,
  );
  return rows.map(mapRow);
}

export async function listCommitmentsForConversation(
  conversationId: string,
): Promise<CommitmentRecord[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<CommitmentRow>(
    `${SELECT_COMMITMENT}
     WHERE cm.conversation_id=?
     ORDER BY cm.created_at ASC`,
    conversationId,
  );
  return rows.map(mapRow);
}

export async function listOpenCommitmentsForPerson(
  personId: string,
): Promise<CommitmentRecord[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<CommitmentRow>(
    `${SELECT_COMMITMENT}
     WHERE cm.approval_status IN ('approved','corrected')
       AND cm.status IN ('proposed','confirmed')
       AND (cm.owner_person_id=? OR cm.counterparty_person_id=?)
     ORDER BY cm.updated_at DESC`,
    personId,
    personId,
  );
  return rows.map(mapRow);
}

export async function countOpenCommitments(): Promise<number> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) total FROM commitments
     WHERE approval_status IN ('approved','corrected')
       AND status IN ('proposed','confirmed')`,
  );
  return row?.total ?? 0;
}

export async function countPendingReviews(): Promise<number> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) total FROM memory_reviews
     WHERE completed_at IS NULL AND pending_count > 0`,
  );
  return row?.total ?? 0;
}

export async function listPendingReviewConversations(): Promise<Array<{
  conversationId: string;
  title: string;
  pendingCount: number;
  createdAt: string;
}>> {
  const database = await getDatabase();
  return database.getAllAsync(
    `SELECT mr.conversation_id conversationId, c.title, mr.pending_count pendingCount,
            mr.created_at createdAt
     FROM memory_reviews mr
     JOIN conversations c ON c.id = mr.conversation_id
     WHERE mr.completed_at IS NULL AND mr.pending_count > 0
     ORDER BY mr.created_at DESC`,
  );
}

export async function setCommitmentStatus(
  id: string,
  status: CommitmentStatus,
): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    "UPDATE commitments SET status=?, updated_at=? WHERE id=?",
    status,
    new Date().toISOString(),
    id,
  );
  await refreshKnowledgeForRow("commitments", id);
  emitCommitmentsChanged();
}

/**
 * Sets or clears a promise's reminder. Clearing "already shown" lets a new
 * time ring again on this device. Completing a promise keeps its reminder
 * value (so Undo restores it); only open promises ever ring.
 */
export async function setCommitmentReminder(id: string, remindAt: string | null): Promise<void> {
  if (remindAt !== null && Number.isNaN(Date.parse(remindAt))) throw new Error("Invalid reminder time");
  const database = await getDatabase();
  await database.runAsync(
    "UPDATE commitments SET remind_at=?, reminded_at=NULL, updated_at=? WHERE id=?",
    remindAt === null ? null : new Date(remindAt).toISOString(),
    new Date().toISOString(),
    id,
  );
  await refreshKnowledgeForRow("commitments", id);
  emitCommitmentsChanged();
}

export type ReminderRecord = {
  id: string;
  conversationId: string;
  text: string;
  remindAt: string;
  remindedAt: string | null;
  personName: string | null;
  direction: CommitmentDirection;
};

/** Open, kept promises that have a reminder, soonest first. */
export async function listReminders(): Promise<ReminderRecord[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{
    id: string; conversation_id: string; text: string; remind_at: string; reminded_at: string | null;
    direction: CommitmentDirection; owner_name: string | null; counterparty_name: string | null;
  }>(
    `SELECT cm.id, cm.conversation_id, cm.text, cm.remind_at, cm.reminded_at, cm.direction,
            ${displayNameSql("op")} owner_name, ${displayNameSql("cp")} counterparty_name
     FROM commitments cm
     LEFT JOIN people op ON op.id = cm.owner_person_id
     LEFT JOIN people cp ON cp.id = cm.counterparty_person_id
     WHERE cm.remind_at IS NOT NULL
       AND cm.status IN ('proposed','confirmed')
       AND cm.approval_status IN ('approved','corrected')
     ORDER BY cm.remind_at`,
  );
  return rows.map((row) => {
    const owedByMe = row.direction === "i_owe" || row.direction === "mutual";
    return {
      id: row.id,
      conversationId: row.conversation_id,
      text: row.text,
      remindAt: row.remind_at,
      remindedAt: row.reminded_at,
      direction: row.direction,
      personName: owedByMe ? row.counterparty_name : row.owner_name,
    };
  });
}

/** This device showed the reminder (never synced). */
export async function markReminderShown(id: string, at = new Date()): Promise<void> {
  const database = await getDatabase();
  await database.runAsync("UPDATE commitments SET reminded_at=? WHERE id=?", at.toISOString(), id);
}

const commitmentListeners = new Set<() => void>();

/** Promise status or reminder changed on this device (sync and reminders listen). */
export function onCommitmentsChanged(listener: () => void): () => void {
  commitmentListeners.add(listener);
  return () => { commitmentListeners.delete(listener); };
}

function emitCommitmentsChanged(): void {
  for (const listener of commitmentListeners) {
    try { listener(); } catch { /* a broken listener must not stop the others */ }
  }
}

export async function setCommitmentApproval(
  id: string,
  approvalStatus: ApprovalStatus,
  patch?: { text?: string; expiresAt?: string | null },
): Promise<void> {
  await writeCommitmentApproval(id, approvalStatus, patch);
  await refreshKnowledgeForRow("commitments", id);
}

async function writeCommitmentApproval(
  id: string,
  approvalStatus: ApprovalStatus,
  patch?: { text?: string; expiresAt?: string | null },
): Promise<void> {
  const database = await getDatabase();
  const now = new Date().toISOString();
  const memoryClass =
    approvalStatus === "corrected" || approvalStatus === "approved"
      ? "user_confirmed"
      : undefined;
  if (patch?.text !== undefined && memoryClass) {
    await database.runAsync(
      `UPDATE commitments
       SET approval_status=?, memory_class=?, text=?, expires_at=?, updated_at=?
       WHERE id=?`,
      approvalStatus,
      memoryClass,
      patch.text,
      patch.expiresAt ?? null,
      now,
      id,
    );
    return;
  }
  if (memoryClass) {
    await database.runAsync(
      `UPDATE commitments
       SET approval_status=?, memory_class=?, expires_at=COALESCE(?, expires_at), updated_at=?
       WHERE id=?`,
      approvalStatus,
      memoryClass,
      patch?.expiresAt ?? null,
      now,
      id,
    );
    return;
  }
  await database.runAsync(
    `UPDATE commitments
     SET approval_status=?, expires_at=COALESCE(?, expires_at), updated_at=?
     WHERE id=?`,
    approvalStatus,
    patch?.expiresAt ?? null,
    now,
    id,
  );
}

export type FollowUpBrief = {
  personName: string;
  lastConversationTitle: string | null;
  lastConversationAt: string | null;
  iOwe: string[];
  theyOwe: string[];
  unresolved: string[];
};

export async function getFollowUpBrief(personId: string): Promise<FollowUpBrief | null> {
  const database = await getDatabase();
  const person = await database.getFirstAsync<{ name: string; is_placeholder: number }>(
    "SELECT name, is_placeholder FROM people WHERE id=?",
    personId,
  );
  if (!person) return null;
  const last = await database.getFirstAsync<{
    title: string;
    created_at: string;
    summary: string;
  }>(
    `SELECT c.title, c.created_at, c.summary
     FROM conversations c
     JOIN conversation_people cp ON cp.conversation_id = c.id
     WHERE cp.person_id=?
     ORDER BY c.created_at DESC
     LIMIT 1`,
    personId,
  );
  const commitments = await listOpenCommitmentsForPerson(personId);
  const followUps = await database.getAllAsync<{ text: string }>(
    `SELECT text FROM person_memories
     WHERE person_id=?
       AND kind='follow_up'
       AND approval_status IN ('approved','corrected')
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY updated_at DESC
     LIMIT 5`,
    personId,
    new Date().toISOString(),
  );
  return {
    personName: displayPersonName(person.name, person.is_placeholder),
    lastConversationTitle: last?.title ?? null,
    lastConversationAt: last?.created_at ?? null,
    iOwe: commitments
      .filter((item) => item.direction === "i_owe" || item.direction === "mutual")
      .map((item) => item.text),
    theyOwe: commitments
      .filter((item) => item.direction === "they_owe" || item.direction === "mutual")
      .map((item) => item.text),
    unresolved: followUps.map((item) => item.text),
  };
}
