import { Injectable } from "@nestjs/common";
import { supabaseConfig, supabaseHeaders } from "../supabase/supabase-rest.js";
import type { RecordingDevice, RecordingPreference, RecordingSession } from "./recording-session.js";
import type { InsertSessionResult, NewRecordingSession, RecordingStore, SessionPatch } from "./recording.store.js";

const TIMEOUT_MS = 15_000;
const SESSIONS = "meeting_recording_sessions";

const SESSION_COLUMNS: Record<keyof RecordingSession, string> = {
  id: "id",
  userId: "user_id",
  occurrenceKey: "occurrence_key",
  idempotencyKey: "idempotency_key",
  method: "method",
  title: "title",
  meetingUrl: "meeting_url",
  startAt: "start_at",
  endAt: "end_at",
  video: "video",
  deviceId: "device_id",
  deliverTo: "deliver_to_device_id",
  captureState: "capture_state",
  captureError: "capture_error",
  dispatchAt: "dispatch_at",
  attempt: "attempt",
  dispatchTries: "dispatch_tries",
  botId: "bot_id",
  leaseOwner: "lease_owner",
  leaseUntil: "lease_until",
  processingState: "processing_state",
  processingAttempt: "processing_attempt",
  processingJobId: "processing_job_id",
  processingError: "processing_error",
  deliveryState: "delivery_state",
  mediaPurgedAt: "media_purged_at",
  version: "version",
  createdAt: "created_at",
  updatedAt: "updated_at",
  deletedAt: "deleted_at",
};

const TIMESTAMP_FIELDS = new Set<keyof RecordingSession>([
  "startAt", "endAt", "dispatchAt", "leaseUntil", "createdAt", "updatedAt", "deletedAt", "mediaPurgedAt",
]);

export function sessionToRow(session: Partial<RecordingSession>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(session)) {
    const column = SESSION_COLUMNS[key as keyof RecordingSession];
    // A null purge marker is the column default; leaving it out keeps inserts
    // working on a database that hasn't had meeting_recordings_retention.sql yet.
    if (key === "mediaPurgedAt" && value === null) continue;
    if (column && value !== undefined) row[column] = value;
  }
  return row;
}

export function rowToSession(row: Record<string, unknown>): RecordingSession {
  const session: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(SESSION_COLUMNS)) {
    const value = row[column] ?? null;
    // Postgres returns "+00:00" offsets; normalise so string comparisons stay valid.
    session[key] = TIMESTAMP_FIELDS.has(key as keyof RecordingSession) && typeof value === "string"
      ? new Date(value).toISOString()
      : value;
  }
  return session as RecordingSession;
}

function rowToPreference(row: Record<string, unknown>): RecordingPreference {
  return {
    userId: String(row.user_id),
    occurrenceKey: String(row.occurrence_key),
    method: row.method as RecordingPreference["method"],
    video: Boolean(row.video),
    deviceId: (row.device_id as string | null) ?? null,
    requestedBy: (row.requested_by_device_id as string | null) ?? null,
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function rowToDevice(row: Record<string, unknown>): RecordingDevice {
  const permissions = (row.permissions ?? {}) as Partial<RecordingDevice["permissions"]>;
  return {
    userId: String(row.user_id),
    deviceId: String(row.device_id),
    name: String(row.name),
    platform: String(row.platform),
    appVersion: (row.app_version as string | null) ?? null,
    permissions: {
      microphone: Boolean(permissions.microphone),
      systemAudio: Boolean(permissions.systemAudio),
      screen: Boolean(permissions.screen),
    },
    lastSeenAt: new Date(String(row.last_seen_at)).toISOString(),
  };
}

const eq = (value: string | number) => `eq.${encodeURIComponent(String(value))}`;

/** PostgREST-backed store (see supabase/meeting_recordings.sql). Backend-only secret key. */
@Injectable()
export class SupabaseRecordingStore implements RecordingStore {
  private async request(path: string, init: RequestInit & { prefer?: string } = {}): Promise<unknown> {
    const { url, secret } = supabaseConfig("store meeting recordings");
    const { prefer, ...rest } = init;
    const response = await fetch(`${url}/rest/v1/${path}`, {
      ...rest,
      headers: supabaseHeaders(secret, prefer ? { Prefer: prefer } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 409) throw new UniqueViolation();
    if (!response.ok) {
      throw new Error(`Recording store ${init.method ?? "GET"} ${path.split("?")[0]} failed (${response.status})`);
    }
    if (response.status === 204) return [];
    const text = await response.text();
    return text ? JSON.parse(text) : [];
  }

  private async sessions(query: string): Promise<RecordingSession[]> {
    const rows = (await this.request(`${SESSIONS}?${query}`)) as Array<Record<string, unknown>>;
    return rows.map(rowToSession);
  }

  async getPreference(userId: string, occurrenceKey: string) {
    const rows = (await this.request(
      `meeting_recording_preferences?user_id=${eq(userId)}&occurrence_key=${eq(occurrenceKey)}`,
    )) as Array<Record<string, unknown>>;
    return rows[0] ? rowToPreference(rows[0]) : null;
  }

  async putPreference(preference: RecordingPreference) {
    const rows = (await this.request("meeting_recording_preferences?on_conflict=user_id,occurrence_key", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: JSON.stringify({
        user_id: preference.userId,
        occurrence_key: preference.occurrenceKey,
        method: preference.method,
        video: preference.video,
        device_id: preference.deviceId,
        requested_by_device_id: preference.requestedBy,
        updated_at: preference.updatedAt,
      }),
    })) as Array<Record<string, unknown>>;
    return rows[0] ? rowToPreference(rows[0]) : preference;
  }

  async insertSession(input: NewRecordingSession): Promise<InsertSessionResult> {
    try {
      const rows = (await this.request(SESSIONS, {
        method: "POST",
        prefer: "return=representation",
        body: JSON.stringify(sessionToRow({ ...input, version: 1, updatedAt: input.createdAt })),
      })) as Array<Record<string, unknown>>;
      if (!rows[0]) throw new Error("Recording session insert returned no row");
      return { created: true, session: rowToSession(rows[0]) };
    } catch (error) {
      if (!(error instanceof UniqueViolation)) throw error;
      // Lost a race to an identical request or another start for this occurrence.
      if (input.idempotencyKey) {
        const [same] = await this.sessions(
          `user_id=${eq(input.userId)}&idempotency_key=${eq(input.idempotencyKey)}`,
        );
        if (same) return { created: false, session: same };
      }
      const active = await this.findActiveForOccurrence(input.userId, input.occurrenceKey);
      if (active) return { created: false, session: active };
      throw error;
    }
  }

  async getSession(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [session] = await this.sessions(`id=${eq(id)}`);
    return session ?? null;
  }

  async findActiveForOccurrence(userId: string, occurrenceKey: string) {
    const [session] = await this.sessions(
      `user_id=${eq(userId)}&occurrence_key=${eq(occurrenceKey)}&deleted_at=is.null&capture_state=not.in.(captured,failed,cancelled)`,
    );
    return session ?? null;
  }

  async findByBotId(botId: string) {
    const [session] = await this.sessions(`bot_id=${eq(botId)}`);
    return session ?? null;
  }

  async listForUser(userId: string, limit: number) {
    return this.sessions(`user_id=${eq(userId)}&deleted_at=is.null&order=created_at.desc&limit=${limit}`);
  }

  async listForDevice(userId: string, deviceId: string) {
    return this.sessions(
      `user_id=${eq(userId)}&device_id=${eq(deviceId)}&method=eq.desktop&deleted_at=is.null&or=(capture_state.not.in.(captured,failed,cancelled),and(capture_state.eq.captured,processing_state.eq.not_started))&order=dispatch_at.asc`,
    );
  }

  async update(id: string, expectedVersion: number, patch: SessionPatch) {
    const rows = (await this.request(`${SESSIONS}?id=${eq(id)}&version=${eq(expectedVersion)}`, {
      method: "PATCH",
      prefer: "return=representation",
      body: JSON.stringify({
        ...sessionToRow(patch),
        version: expectedVersion + 1,
        updated_at: new Date().toISOString(),
      }),
    })) as Array<Record<string, unknown>>;
    return rows[0] ? rowToSession(rows[0]) : null;
  }

  async listDispatchable(now: Date, limit: number) {
    const iso = encodeURIComponent(now.toISOString());
    return this.sessions(
      `method=eq.bot&deleted_at=is.null&or=(and(capture_state.eq.scheduled,dispatch_at.lte.${iso}),and(capture_state.eq.dispatching,or(lease_until.is.null,lease_until.lt.${iso})))&order=dispatch_at.asc&limit=${limit}`,
    );
  }

  async listProcessingStuck(before: Date, limit: number) {
    return this.sessions(
      // "processing" too: a session whose job finished (or died) while nobody viewed it must still settle.
      `deleted_at=is.null&capture_state=eq.captured&processing_state=in.(queued,processing)&updated_at=lt.${encodeURIComponent(before.toISOString())}&limit=${limit}`,
    );
  }

  async listBotsInFlight(before: Date, limit: number) {
    return this.sessions(
      `method=eq.bot&deleted_at=is.null&bot_id=not.is.null&capture_state=in.(connecting,waiting_admission,recording,stopping)&updated_at=lt.${encodeURIComponent(before.toISOString())}&order=updated_at.asc&limit=${limit}`,
    );
  }

  async listRetentionExpired(before: Date, limit: number) {
    return this.sessions(
      `delivery_state=eq.acknowledged&media_purged_at=is.null&updated_at=lt.${encodeURIComponent(before.toISOString())}&order=updated_at.asc&limit=${limit}`,
    );
  }

  async listDesktopInFlight(limit: number) {
    return this.sessions(
      `method=eq.desktop&deleted_at=is.null&capture_state=not.in.(captured,failed,cancelled)&limit=${limit}`,
    );
  }

  async recordProviderEvent(provider: string, eventId: string, payload: unknown) {
    const rows = (await this.request("meeting_recording_provider_events?on_conflict=provider,event_id", {
      method: "POST",
      prefer: "resolution=ignore-duplicates,return=representation",
      body: JSON.stringify({ provider, event_id: eventId, payload }),
    })) as unknown[];
    return rows.length > 0;
  }

  async upsertDevice(device: RecordingDevice) {
    const rows = (await this.request("meeting_recording_devices?on_conflict=user_id,device_id", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: JSON.stringify({
        user_id: device.userId,
        device_id: device.deviceId,
        name: device.name,
        platform: device.platform,
        app_version: device.appVersion,
        permissions: device.permissions,
        last_seen_at: device.lastSeenAt,
      }),
    })) as Array<Record<string, unknown>>;
    return rows[0] ? rowToDevice(rows[0]) : device;
  }

  async getDevice(userId: string, deviceId: string) {
    const rows = (await this.request(
      `meeting_recording_devices?user_id=${eq(userId)}&device_id=${eq(deviceId)}`,
    )) as Array<Record<string, unknown>>;
    return rows[0] ? rowToDevice(rows[0]) : null;
  }

  async listDevices(userId: string) {
    const rows = (await this.request(
      `meeting_recording_devices?user_id=${eq(userId)}&order=last_seen_at.desc`,
    )) as Array<Record<string, unknown>>;
    return rows.map(rowToDevice);
  }

}

class UniqueViolation extends Error {
  constructor() {
    super("Unique constraint violation");
  }
}
