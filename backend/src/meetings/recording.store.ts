import type { RecordingDevice, RecordingPreference, RecordingSession } from "./recording-session.js";
import { isActive } from "./recording-session.js";

export type NewRecordingSession = Omit<RecordingSession, "version" | "updatedAt">;

export type InsertSessionResult =
  | { created: true; session: RecordingSession }
  /** Same idempotency key, or the occurrence already has an active session. */
  | { created: false; session: RecordingSession };

export type SessionPatch = Partial<Omit<RecordingSession, "id" | "userId" | "version" | "createdAt">>;

/**
 * Persistence for meeting recordings. update() is compare-and-set on
 * `version`, so concurrent workers, callbacks and user actions cannot
 * overwrite each other; callers reload and re-decide when it returns null.
 */
export interface RecordingStore {
  getPreference(userId: string, occurrenceKey: string): Promise<RecordingPreference | null>;
  putPreference(preference: RecordingPreference): Promise<RecordingPreference>;

  insertSession(session: NewRecordingSession): Promise<InsertSessionResult>;
  getSession(id: string): Promise<RecordingSession | null>;
  findActiveForOccurrence(userId: string, occurrenceKey: string): Promise<RecordingSession | null>;
  findByBotId(botId: string): Promise<RecordingSession | null>;
  listForUser(userId: string, limit: number): Promise<RecordingSession[]>;
  /** Desktop work for one computer: live sessions plus captured ones still awaiting their upload. */
  listForDevice(userId: string, deviceId: string): Promise<RecordingSession[]>;
  update(id: string, expectedVersion: number, patch: SessionPatch): Promise<RecordingSession | null>;
  /** Bot sessions due to dispatch, plus dispatches whose lease expired mid-flight. */
  listDispatchable(now: Date, limit: number): Promise<RecordingSession[]>;
  /** Captured sessions whose processing was queued but may never have reached the queue. */
  listProcessingStuck(before: Date, limit: number): Promise<RecordingSession[]>;
  /** Desktop sessions that should have started or that are mid-capture. */
  listDesktopInFlight(limit: number): Promise<RecordingSession[]>;
  /** Bot sessions mid-capture with no update since `before`: a provider callback may have been lost. */
  listBotsInFlight(before: Date, limit: number): Promise<RecordingSession[]>;
  /** Acknowledged sessions whose retained result/media should now be deleted. */
  listRetentionExpired(before: Date, limit: number): Promise<RecordingSession[]>;

  /** Durably records a provider callback; false when it was already seen. */
  recordProviderEvent(provider: string, eventId: string, payload: unknown): Promise<boolean>;

  upsertDevice(device: RecordingDevice): Promise<RecordingDevice>;
  getDevice(userId: string, deviceId: string): Promise<RecordingDevice | null>;
  listDevices(userId: string): Promise<RecordingDevice[]>;

  /** The name the user's meeting bot joins with; null = the server default. */
}

/** Same semantics as the Supabase store, in memory. Tests and simulations only. */
export class InMemoryRecordingStore implements RecordingStore {
  readonly sessions = new Map<string, RecordingSession>();
  readonly preferences = new Map<string, RecordingPreference>();
  readonly devices = new Map<string, RecordingDevice>();
  readonly events = new Map<string, unknown>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  async getPreference(userId: string, occurrenceKey: string) {
    return structuredClone(this.preferences.get(`${userId}|${occurrenceKey}`) ?? null);
  }

  async putPreference(preference: RecordingPreference) {
    this.preferences.set(`${preference.userId}|${preference.occurrenceKey}`, structuredClone(preference));
    return structuredClone(preference);
  }

  async insertSession(input: NewRecordingSession): Promise<InsertSessionResult> {
    const all = [...this.sessions.values()];
    const sameKey = input.idempotencyKey
      ? all.find((item) => item.userId === input.userId && item.idempotencyKey === input.idempotencyKey)
      : undefined;
    if (sameKey) return { created: false, session: structuredClone(sameKey) };
    const active = all.find(
      (item) => item.userId === input.userId && item.occurrenceKey === input.occurrenceKey && isActive(item),
    );
    if (active) return { created: false, session: structuredClone(active) };
    const session: RecordingSession = { ...input, version: 1, updatedAt: input.createdAt };
    this.sessions.set(session.id, structuredClone(session));
    return { created: true, session };
  }

  async getSession(id: string) {
    return structuredClone(this.sessions.get(id) ?? null);
  }

  async findActiveForOccurrence(userId: string, occurrenceKey: string) {
    const found = [...this.sessions.values()].find(
      (item) => item.userId === userId && item.occurrenceKey === occurrenceKey && isActive(item),
    );
    return structuredClone(found ?? null);
  }

  async findByBotId(botId: string) {
    return structuredClone([...this.sessions.values()].find((item) => item.botId === botId) ?? null);
  }

  async listForUser(userId: string, limit: number) {
    return [...this.sessions.values()]
      .filter((item) => item.userId === userId && !item.deletedAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((item) => structuredClone(item));
  }

  async listForDevice(userId: string, deviceId: string) {
    return [...this.sessions.values()]
      .filter(
        (item) =>
          item.userId === userId &&
          item.deviceId === deviceId &&
          item.method === "desktop" &&
          !item.deletedAt &&
          (isActive(item) || (item.captureState === "captured" && item.processingState === "not_started")),
      )
      .map((item) => structuredClone(item));
  }

  async update(id: string, expectedVersion: number, patch: SessionPatch) {
    const current = this.sessions.get(id);
    if (!current || current.version !== expectedVersion) return null;
    const next: RecordingSession = {
      ...current,
      ...patch,
      version: current.version + 1,
      updatedAt: this.now().toISOString(),
    } as RecordingSession;
    this.sessions.set(id, next);
    return structuredClone(next);
  }

  async listDispatchable(now: Date, limit: number) {
    const iso = now.toISOString();
    return [...this.sessions.values()]
      .filter(
        (item) =>
          item.method === "bot" &&
          !item.deletedAt &&
          ((item.captureState === "scheduled" && item.dispatchAt <= iso) ||
            (item.captureState === "dispatching" && (!item.leaseUntil || item.leaseUntil < iso))),
      )
      .slice(0, limit)
      .map((item) => structuredClone(item));
  }

  async listProcessingStuck(before: Date, limit: number) {
    const iso = before.toISOString();
    return [...this.sessions.values()]
      .filter(
        (item) =>
          !item.deletedAt &&
          item.captureState === "captured" &&
          (item.processingState === "queued" || item.processingState === "processing") &&
          item.updatedAt < iso,
      )
      .slice(0, limit)
      .map((item) => structuredClone(item));
  }

  async listBotsInFlight(before: Date, limit: number) {
    const iso = before.toISOString();
    return [...this.sessions.values()]
      .filter(
        (item) =>
          item.method === "bot" &&
          !item.deletedAt &&
          Boolean(item.botId) &&
          ["connecting", "waiting_admission", "recording", "stopping"].includes(item.captureState) &&
          item.updatedAt < iso,
      )
      .slice(0, limit)
      .map((item) => structuredClone(item));
  }

  async listRetentionExpired(before: Date, limit: number) {
    const iso = before.toISOString();
    return [...this.sessions.values()]
      .filter((item) => item.deliveryState === "acknowledged" && !item.mediaPurgedAt && item.updatedAt < iso)
      .slice(0, limit)
      .map((item) => structuredClone(item));
  }

  async listDesktopInFlight(limit: number) {
    return [...this.sessions.values()]
      .filter((item) => item.method === "desktop" && isActive(item))
      .slice(0, limit)
      .map((item) => structuredClone(item));
  }

  async recordProviderEvent(provider: string, eventId: string, payload: unknown) {
    const key = `${provider}|${eventId}`;
    if (this.events.has(key)) return false;
    this.events.set(key, structuredClone(payload));
    return true;
  }

  async upsertDevice(device: RecordingDevice) {
    this.devices.set(`${device.userId}|${device.deviceId}`, structuredClone(device));
    return structuredClone(device);
  }

  async getDevice(userId: string, deviceId: string) {
    return structuredClone(this.devices.get(`${userId}|${deviceId}`) ?? null);
  }

  async listDevices(userId: string) {
    return [...this.devices.values()].filter((item) => item.userId === userId).map((item) => structuredClone(item));
  }

}
