import { describe, expect, it } from "vitest";
import { useAuthStore } from "./useAuthStore";

describe("sync status", () => {
  it("doesn't let a folder sync hide a failed memory sync", () => {
    const { setSyncChannel } = useAuthStore.getState();
    setSyncChannel("memories", { syncing: true, error: null });
    setSyncChannel("folders", { syncing: true, error: null });
    setSyncChannel("memories", { error: "upload timed out", syncing: false });
    expect(useAuthStore.getState()).toMatchObject({ syncing: true, syncError: "upload timed out" });

    setSyncChannel("folders", { error: null, lastSyncedAt: "2026-12-12T06:00:00.000Z", syncing: false });
    expect(useAuthStore.getState()).toMatchObject({ syncing: false, syncError: "upload timed out", lastSyncedAt: null });

    setSyncChannel("memories", { error: null, lastSyncedAt: "2026-12-12T06:01:00.000Z" });
    expect(useAuthStore.getState()).toMatchObject({ syncError: null, lastSyncedAt: "2026-12-12T06:01:00.000Z" });
  });
});
