import { describe, expect, it, vi } from "vitest";
import { runWithWatchdog, SyncStalledError } from "./syncWatchdog";

describe("runWithWatchdog", () => {
  it("rejects and aborts a pass that stops making progress", async () => {
    vi.useFakeTimers();
    let seen: AbortSignal | null = null;
    const hung = runWithWatchdog(({ signal }) => {
      seen = signal;
      return new Promise<never>(() => undefined); // a request that never answers
    }, 1_000);
    vi.advanceTimersByTime(1_000);
    await expect(hung).rejects.toBeInstanceOf(SyncStalledError);
    expect(seen!.aborted).toBe(true);
    vi.useRealTimers();
  });

  it("lets a long pass finish while it keeps making progress", async () => {
    vi.useFakeTimers();
    const run = runWithWatchdog(async ({ touch }) => {
      for (let step = 0; step < 5; step += 1) {
        await vi.advanceTimersByTimeAsync(800);
        touch();
      }
      return "done";
    }, 1_000);
    await expect(run).resolves.toBe("done");
    vi.useRealTimers();
  });
});
