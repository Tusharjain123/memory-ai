import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { supabaseConfig, supabaseHeaders } from "../supabase/supabase-rest.js";

const TIMEOUT_MS = 15_000;
/** Newest synced memories considered when an agent may see all of them. */
export const MAX_MEETINGS_SCANNED = 500;
const ID_CHUNK = 60;

/**
 * A synced memory, reduced to the parts of its bundle (see the app's
 * src/db/memoryBundles.ts) a tool needs. Everything is optional: older or
 * newer bundle versions may lack fields, and callers must cope.
 */
export type RawMeeting = {
  id: string;
  updated_at?: string | null;
  v?: unknown;
  title?: string | null;
  summary?: string | null;
  main_goal?: string | null;
  occurred_at?: string | null;
  created_at?: string | null;
  duration_ms?: unknown;
  source?: string | null;
  topics_json?: string | null;
  people?: unknown;
  links?: unknown;
  decisions?: unknown;
  action_items?: unknown;
  commitments?: unknown;
  segments?: unknown;
};

export type MeetingPart = "details" | "commitments" | "segments";

/** Read-only access to a user's cloud-synced memories. */
export abstract class MemorySource {
  abstract cloudSyncEnabled(userId: string): Promise<boolean>;
  /**
   * Live memories of the user, newest first. `ids` null = any memory.
   * Deleted memories (tombstones) are never returned.
   */
  abstract load(userId: string, ids: string[] | null, parts: MeetingPart[]): Promise<RawMeeting[]>;
}

const BASE_FIELDS = [
  "id",
  "updated_at",
  "v:payload->v",
  "title:payload->conversation->>title",
  "summary:payload->conversation->>summary",
  "main_goal:payload->conversation->>main_goal",
  "occurred_at:payload->conversation->>occurred_at",
  "created_at:payload->conversation->>created_at",
  "duration_ms:payload->conversation->duration_ms",
  "source:payload->conversation->>source",
  "topics_json:payload->conversation->>topics_json",
  "people:payload->people",
  "links:payload->links",
];

// Transcripts and embeddings are large; select them only when a tool needs them.
const PART_FIELDS: Record<MeetingPart, string[]> = {
  details: ["decisions:payload->decisions", "action_items:payload->actionItems", "commitments:payload->commitments"],
  commitments: ["commitments:payload->commitments"],
  segments: ["segments:payload->segments"],
};

/** PostgREST `in.(…)` list with every id quoted, so commas or parens in ids are safe. */
export function inList(ids: string[]): string {
  return `(${ids.map((id) => `"${id.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")})`;
}

export function meetingTime(meeting: Pick<RawMeeting, "occurred_at" | "created_at">): string | null {
  return meeting.occurred_at || meeting.created_at || null;
}

@Injectable()
export class SupabaseMemorySource extends MemorySource {
  private async get(path: string): Promise<unknown[]> {
    const { url, secret } = supabaseConfig("read synced memories");
    const response = await fetch(`${url}/rest/v1/${path}`, {
      headers: supabaseHeaders(secret),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new ServiceUnavailableException(`Synced memories are unavailable (${response.status})`);
    return (await response.json()) as unknown[];
  }

  async cloudSyncEnabled(userId: string): Promise<boolean> {
    const [row] = (await this.get(
      `users?id=eq.${encodeURIComponent(userId)}&select=cloud_sync_enabled&limit=1`,
    )) as Array<{ cloud_sync_enabled?: boolean }>;
    return row?.cloud_sync_enabled === true;
  }

  async load(userId: string, ids: string[] | null, parts: MeetingPart[]): Promise<RawMeeting[]> {
    const fields = [...new Set([...BASE_FIELDS, ...parts.flatMap((part) => PART_FIELDS[part])])];
    const query = (idFilter: string[] | null) => [
      `user_id=eq.${encodeURIComponent(userId)}`,
      "deleted_at=is.null",
      idFilter ? `id=in.${encodeURIComponent(inList(idFilter))}` : "",
      `select=${fields.join(",")}`,
      "order=server_updated_at.desc",
      `limit=${MAX_MEETINGS_SCANNED}`,
    ].filter(Boolean).join("&");
    let rows: RawMeeting[] = [];
    if (!ids) {
      rows = (await this.get(`memories?${query(null)}`)) as RawMeeting[];
    } else {
      // Keep each URL short: long share lists are read in chunks.
      for (let i = 0; i < ids.length && i < MAX_MEETINGS_SCANNED; i += ID_CHUNK) {
        rows.push(...((await this.get(`memories?${query(ids.slice(i, i + ID_CHUNK))}`)) as RawMeeting[]));
      }
    }
    return rows.sort((a, b) => (meetingTime(b) ?? "").localeCompare(meetingTime(a) ?? ""));
  }
}
