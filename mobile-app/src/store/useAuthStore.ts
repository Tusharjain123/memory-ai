import { create } from "zustand";

/** unavailable = this build has no cloud config; the app runs fully on-device. */
export type CloudStatus = "unavailable" | "loading" | "signedOut" | "signedIn";

/** Google Calendar + Meet access, separate from the sign-in itself. */
export type CalendarStatus = "unknown" | "disconnected" | "connected" | "expired";

/** Memories and folders sync independently; each keeps its own status so one can't hide the other's failure. */
export type SyncChannel = "memories" | "folders";
export type SyncChannelState = { syncing: boolean; error: string | null; lastSyncedAt: string | null };

const IDLE_CHANNEL: SyncChannelState = { syncing: false, error: null, lastSyncedAt: null };

type AuthState = {
  status: CloudStatus;
  userId: string | null;
  email: string | null;
  /** Mirrors users.cloud_sync_enabled; the server copy is re-checked before every push. */
  cloudSyncEnabled: boolean;
  /** Derived from syncChannels: true while any channel runs. */
  syncing: boolean;
  /** Derived: when memories last synced (what people see as "Synced …"). */
  lastSyncedAt: string | null;
  /** Derived: the first failing channel's error, so no failure is masked. */
  syncError: string | null;
  syncChannels: Record<SyncChannel, SyncChannelState>;
  calendarStatus: CalendarStatus;
  calendarEmail: string | null;
  patch: (update: Partial<Omit<AuthState, "patch" | "setSyncChannel">>) => void;
  setSyncChannel: (channel: SyncChannel, update: Partial<SyncChannelState>) => void;
};

export function deriveSyncStatus(channels: Record<SyncChannel, SyncChannelState>) {
  return {
    syncing: channels.memories.syncing || channels.folders.syncing,
    syncError: channels.memories.error ?? channels.folders.error,
    lastSyncedAt: channels.memories.lastSyncedAt,
  };
}

export const useAuthStore = create<AuthState>((set) => ({
  status: "loading",
  userId: null,
  email: null,
  cloudSyncEnabled: false,
  syncing: false,
  lastSyncedAt: null,
  syncError: null,
  syncChannels: { memories: IDLE_CHANNEL, folders: IDLE_CHANNEL },
  calendarStatus: "unknown",
  calendarEmail: null,
  patch: (update) => set(update),
  setSyncChannel: (channel, update) =>
    set((state) => {
      const syncChannels = { ...state.syncChannels, [channel]: { ...state.syncChannels[channel], ...update } };
      return { syncChannels, ...deriveSyncStatus(syncChannels) };
    }),
}));
