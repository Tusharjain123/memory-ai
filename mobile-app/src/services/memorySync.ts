import { isKnownFree } from "./plan";
import { AppState } from "react-native";
import { deleteConversation } from "../db/conversations";
import { getDatabase } from "../db/database";
import { getSyncState, setSyncState } from "../db/folders";
import { refreshKnowledge } from "../db/knowledge";
import {
  applyBundle,
  buildBundle,
  contentHash,
  forgetAllSynced,
  forgetSynced,
  getSyncedHashes,
  isMemoryBundle,
  listConversationIds,
  setSyncedHash,
  type MemoryBundle,
} from "../db/memoryBundles";
import { useAuthStore } from "../store/useAuthStore";
import { nextCursor } from "./folderSyncMerge";
import { fetchCloudSyncEnabled } from "./profileSync";
import { getSupabase } from "./supabase";

/**
 * Memory sync (cloud sync on): every device of the account converges on the
 * same memories. Each pass pushes local changes (found by content hash), then
 * pulls newer cloud rows. Conflicts: the last device to push a memory wins.
 * With sync off nothing leaves the device.
 */

const ACCOUNT_KEY = "memories.account_id";
const CURSOR_KEY = "memories.cursor";
const PUSH_BATCH = 10;
const PULL_PAGE = 50;
const DEBOUNCE_MS = 3_000;

export type MemorySyncResult = { status: "skipped" | "off" | "synced"; pushed: number; pulled: number };

type RemoteRow = {
  id: string;
  payload: unknown;
  updated_at: string;
  deleted_at: string | null;
  server_updated_at: string;
};

let inFlight: Promise<MemorySyncResult> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

/** Lists reload when memories arrive from another device. */
export function onMemoriesSynced(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Next pass re-uploads everything and re-reads the whole cloud (after a wipe or account switch). */
export async function resetMemorySync(): Promise<void> {
  await forgetAllSynced(await getDatabase());
  await setSyncState(CURSOR_KEY, null);
}

export function syncMemories(): Promise<MemorySyncResult> {
  inFlight ??= runSync().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function runSync(): Promise<MemorySyncResult> {
  const supabase = getSupabase();
  const { userId, status, patch } = useAuthStore.getState();
  if (!supabase || status !== "signedIn" || !userId) return { status: "skipped", pushed: 0, pulled: 0 };
  // Re-read from the server: never upload after the user turned sync off elsewhere.
  if (!(await fetchCloudSyncEnabled())) return { status: "off", pushed: 0, pulled: 0 };

  patch({ syncing: true, syncError: null });
  try {
    if ((await getSyncState(ACCOUNT_KEY)) !== userId) {
      await resetMemorySync();
      await setSyncState(ACCOUNT_KEY, userId);
    }
    const pushed = await push(userId);
    const pulled = await pull();
    patch({ lastSyncedAt: new Date().toISOString() });
    if (pulled > 0) for (const listener of listeners) listener();
    return { status: "synced", pushed, pulled };
  } catch (cause) {
    patch({ syncError: cause instanceof Error ? cause.message : "Sync failed" });
    throw cause;
  } finally {
    patch({ syncing: false });
  }
}

async function push(userId: string): Promise<number> {
  const supabase = getSupabase()!;
  const db = await getDatabase();
  const synced = await getSyncedHashes(db);
  const now = new Date().toISOString();
  const upserts: Array<{ row: Record<string, unknown>; id: string; hash: string | null }> = [];

  for (const id of await listConversationIds(db)) {
    const bundle = await buildBundle(db, id);
    if (!bundle) continue;
    const hash = contentHash(bundle);
    if (synced.get(id) === hash) continue;
    upserts.push({
      id,
      hash,
      row: { user_id: userId, id, payload: bundle, schema_version: bundle.v, updated_at: now, deleted_at: null },
    });
  }
  // Synced before but gone locally: tell the other devices.
  const live = new Set(await listConversationIds(db));
  for (const id of synced.keys()) {
    if (live.has(id)) continue;
    upserts.push({ id, hash: null, row: { user_id: userId, id, payload: null, updated_at: now, deleted_at: now } });
  }

  for (let i = 0; i < upserts.length; i += PUSH_BATCH) {
    const batch = upserts.slice(i, i + PUSH_BATCH);
    const { error } = await supabase.from("memories").upsert(batch.map((item) => item.row), { onConflict: "user_id,id" });
    if (error) throw new Error(error.message);
    for (const item of batch) {
      if (item.hash) await setSyncedHash(db, item.id, item.hash);
      else await forgetSynced(db, item.id);
    }
  }
  return upserts.length;
}

async function pull(): Promise<number> {
  const supabase = getSupabase()!;
  const db = await getDatabase();
  let cursor = await getSyncState(CURSOR_KEY);
  let applied = 0;
  const changed: string[] = [];

  for (;;) {
    let query = supabase
      .from("memories")
      .select("id,payload,updated_at,deleted_at,server_updated_at")
      .order("server_updated_at", { ascending: true })
      .limit(PULL_PAGE);
    if (cursor) query = query.gt("server_updated_at", cursor);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as RemoteRow[];
    const synced = await getSyncedHashes(db);

    for (const row of rows) {
      if (row.deleted_at) {
        if (await db.getFirstAsync("SELECT id FROM conversations WHERE id=?", row.id)) {
          await deleteConversation(row.id);
          applied += 1;
        }
        await forgetSynced(db, row.id);
        continue;
      }
      // A bundle from a newer app version: leave it until this app updates.
      if (!isMemoryBundle(row.payload)) continue;
      const remote: MemoryBundle = row.payload;
      const remoteHash = contentHash(remote);
      const local = await buildBundle(db, row.id);
      const localHash = local ? contentHash(local) : null;
      if (localHash === remoteHash) {
        await setSyncedHash(db, row.id, remoteHash); // our own upload coming back
        continue;
      }
      // Edited here after this pass pushed: keep it; the next pass uploads it.
      if (local && localHash !== synced.get(row.id)) continue;
      await applyBundle(db, remote);
      await setSyncedHash(db, row.id, remoteHash);
      changed.push(row.id);
      applied += 1;
    }
    cursor = nextCursor(cursor, rows);
    await setSyncState(CURSOR_KEY, cursor);
    if (rows.length < PULL_PAGE) break;
  }
  // Make arrivals searchable/askable on this device.
  if (changed.length) await refreshKnowledge(changed);
  return applied;
}

export function scheduleMemorySync(delayMs = DEBOUNCE_MS): void {
  const { status, cloudSyncEnabled } = useAuthStore.getState();
  // Sync is Pro; a Free (or lapsed) account would only be refused by the server.
  if (status !== "signedIn" || !cloudSyncEnabled || isKnownFree()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncMemories().catch(() => {
      // Kept in the auth store for the Cloud screen.
    });
  }, delayMs);
}

/** Sync on foreground, and every few minutes while open (picks up other devices' memories). */
export function bindMemorySync(intervalMs = 5 * 60_000): () => void {
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") scheduleMemorySync(0);
  });
  const interval = setInterval(() => {
    if (AppState.currentState === "active") scheduleMemorySync(0);
  }, intervalMs);
  scheduleMemorySync(0);
  return () => {
    subscription.remove();
    clearInterval(interval);
  };
}
