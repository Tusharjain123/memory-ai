/**
 * Bounds a sync pass by progress, not total time: a large first upload may run
 * for minutes, but a request that stops answering (the app was suspended
 * mid-upload, the network dropped silently) must not leave the pass pending
 * forever, or every later sync would wait on it and nothing would upload.
 */

export class SyncStalledError extends Error {
  constructor(seconds: number) {
    super(`Sync stopped responding for ${seconds}s`);
    this.name = "SyncStalledError";
  }
}

export type SyncWatchdog = {
  /** Pass to every network request (supabase `.abortSignal(signal)`) so a stall aborts it. */
  signal: AbortSignal;
  /** Call after each step that made progress; restarts the stall timer. */
  touch: () => void;
};

/**
 * Runs `task` and rejects with SyncStalledError when it makes no progress for
 * `stallMs`. The abort signal fires at the same time, so in-flight requests stop
 * instead of finishing later in the background.
 */
export function runWithWatchdog<T>(
  task: (watchdog: SyncWatchdog) => Promise<T>,
  stallMs: number,
  timers: Pick<typeof globalThis, "setTimeout" | "clearTimeout"> = globalThis,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let rejectStall: (cause: Error) => void = () => undefined;
  const stalled = new Promise<never>((_, reject) => {
    rejectStall = reject;
  });
  const arm = () => {
    if (timer) timers.clearTimeout(timer);
    timer = timers.setTimeout(() => {
      const cause = new SyncStalledError(Math.round(stallMs / 1000));
      controller.abort(cause);
      rejectStall(cause);
    }, stallMs);
  };
  arm();
  const run = task({ signal: controller.signal, touch: arm });
  // Whichever loses the race must not surface as an unhandled rejection.
  run.catch(() => undefined);
  stalled.catch(() => undefined);
  return Promise.race([run, stalled]).finally(() => {
    if (timer) timers.clearTimeout(timer);
  });
}
