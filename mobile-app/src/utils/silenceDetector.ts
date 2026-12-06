/**
 * Notices when an in-person recording has gone quiet for a while (everyone
 * left, the meeting ended) so the app can ask "Is the meeting over?". It only
 * suggests; the person decides whether to stop. Pure state machine keyed on
 * recorded time (which doesn't advance while paused), so it doesn't depend on
 * how often the meter is polled — polling slows down when the app is in the
 * background.
 */

/** Normalized level (see audioMeter) treated as someone speaking: about -49 dB. Room hum stays below. */
export const SILENCE_SPEECH_LEVEL = 0.15;
/** Under this share of speech samples in the window, the room counts as quiet (a cough or a door doesn't count). */
export const SILENCE_SPEECH_SHARE = 0.05;
/** Quiet this long before the first reminder. */
export const SILENCE_WINDOW_MS = 3 * 60_000;
/** Never remind in the first minutes of a recording. */
export const SILENCE_GRACE_MS = 2 * 60_000;
/** After a reminder, wait at least this long before the next one. */
export const SILENCE_REPEAT_MS = 10 * 60_000;
/** Reminders per recording. */
export const SILENCE_MAX_REMINDERS = 3;

type Bucket = { second: number; speech: number; total: number };

export type SilenceDetectorState = {
  /** One bucket per recorded second inside the window. */
  buckets: Bucket[];
  /** True while the window is quiet. */
  quiet: boolean;
  reminders: number;
  lastReminderAtMs: number | null;
};

export type SilenceOptions = {
  speechLevel?: number;
  speechShare?: number;
  windowMs?: number;
  graceMs?: number;
  repeatMs?: number;
  maxReminders?: number;
};

export function createSilenceDetectorState(): SilenceDetectorState {
  return { buckets: [], quiet: false, reminders: 0, lastReminderAtMs: null };
}

/**
 * Feeds one meter sample at `elapsedMs` of recorded audio. `remind` is true on
 * the sample where a reminder should be shown.
 */
export function nextSilenceDetectorState(
  state: SilenceDetectorState,
  level: number,
  elapsedMs: number,
  options: SilenceOptions = {},
): { state: SilenceDetectorState; remind: boolean } {
  const speechLevel = options.speechLevel ?? SILENCE_SPEECH_LEVEL;
  const speechShare = options.speechShare ?? SILENCE_SPEECH_SHARE;
  const windowMs = options.windowMs ?? SILENCE_WINDOW_MS;
  const graceMs = options.graceMs ?? SILENCE_GRACE_MS;
  const repeatMs = options.repeatMs ?? SILENCE_REPEAT_MS;
  const maxReminders = options.maxReminders ?? SILENCE_MAX_REMINDERS;

  const second = Math.floor(elapsedMs / 1000);
  const windowSeconds = Math.ceil(windowMs / 1000);
  const speaking = level >= speechLevel ? 1 : 0;
  const buckets = state.buckets.filter((bucket) => bucket.second > second - windowSeconds && bucket.second <= second);
  const last = buckets[buckets.length - 1];
  if (last && last.second === second) {
    buckets[buckets.length - 1] = { second, speech: last.speech + speaking, total: last.total + 1 };
  } else {
    buckets.push({ second, speech: speaking, total: 1 });
  }

  // Only judge a window we actually heard most of; a gap (app suspended) proves nothing.
  const heardFrom = buckets[0]!.second;
  const coversWindow = second - heardFrom >= windowSeconds * 0.9 && buckets.length >= 30;
  let speech = 0;
  let total = 0;
  for (const bucket of buckets) {
    speech += bucket.speech;
    total += bucket.total;
  }
  const quiet = coversWindow && speech / total < speechShare;

  const due =
    quiet &&
    elapsedMs >= Math.max(graceMs, windowMs) &&
    state.reminders < maxReminders &&
    (state.lastReminderAtMs === null || elapsedMs - state.lastReminderAtMs >= repeatMs);

  return {
    remind: due,
    state: {
      buckets,
      quiet,
      reminders: due ? state.reminders + 1 : state.reminders,
      lastReminderAtMs: due ? elapsedMs : state.lastReminderAtMs,
    },
  };
}
