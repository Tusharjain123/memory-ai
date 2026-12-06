import { describe, expect, it } from "vitest";
import {
  SILENCE_MAX_REMINDERS,
  createSilenceDetectorState,
  nextSilenceDetectorState,
  type SilenceDetectorState,
} from "./silenceDetector";

const SPEECH = 0.45;
const ROOM = 0.05;

/** Feeds samples every `stepMs` from `fromMs` to `toMs`; returns state and when reminders fired. */
function run(
  state: SilenceDetectorState,
  fromMs: number,
  toMs: number,
  level: (ms: number) => number,
  stepMs = 500,
): { state: SilenceDetectorState; remindedAt: number[] } {
  const remindedAt: number[] = [];
  for (let ms = fromMs; ms < toMs; ms += stepMs) {
    const next = nextSilenceDetectorState(state, level(ms), ms);
    state = next.state;
    if (next.remind) remindedAt.push(ms);
  }
  return { state, remindedAt };
}

const MIN = 60_000;

describe("silenceDetector", () => {
  it("never reminds while people keep talking", () => {
    const { remindedAt } = run(createSilenceDetectorState(), 0, 30 * MIN, () => SPEECH);
    expect(remindedAt).toEqual([]);
  });

  it("reminds once after three quiet minutes following a conversation", () => {
    const talk = run(createSilenceDetectorState(), 0, 10 * MIN, () => SPEECH);
    const quiet = run(talk.state, 10 * MIN, 14 * MIN, () => ROOM);
    expect(quiet.remindedAt).toHaveLength(1);
    expect(quiet.remindedAt[0]).toBeGreaterThanOrEqual(12.5 * MIN);
    expect(quiet.remindedAt[0]).toBeLessThan(13 * MIN + 1000);
  });

  it("waits out the start of a recording that begins quiet", () => {
    const { remindedAt } = run(createSilenceDetectorState(), 0, 4 * MIN, () => ROOM);
    expect(remindedAt).toHaveLength(1);
    expect(remindedAt[0]).toBeGreaterThanOrEqual(3 * MIN - 1000);
  });

  it("ignores a cough or a door in an otherwise empty room", () => {
    const { remindedAt } = run(createSilenceDetectorState(), 0, 4 * MIN, (ms) => (ms % 30_000 < 1000 ? SPEECH : ROOM));
    expect(remindedAt).toHaveLength(1);
  });

  it("repeats every ten quiet minutes, at most three times", () => {
    const { remindedAt } = run(createSilenceDetectorState(), 0, 60 * MIN, () => ROOM, 1000);
    expect(remindedAt).toHaveLength(SILENCE_MAX_REMINDERS);
    expect(remindedAt[1]! - remindedAt[0]!).toBeGreaterThanOrEqual(10 * MIN);
    expect(remindedAt[2]! - remindedAt[1]!).toBeGreaterThanOrEqual(10 * MIN);
  });

  it("clears quiet when talking resumes", () => {
    const quiet = run(createSilenceDetectorState(), 0, 4 * MIN, () => ROOM);
    expect(quiet.state.quiet).toBe(true);
    const talking = run(quiet.state, 4 * MIN, 4 * MIN + 30_000, () => SPEECH);
    expect(talking.state.quiet).toBe(false);
  });

  it("doesn't judge a window it mostly didn't hear (app suspended)", () => {
    let state = createSilenceDetectorState();
    state = nextSilenceDetectorState(state, ROOM, 0).state;
    const next = nextSilenceDetectorState(state, ROOM, 5 * MIN);
    expect(next.remind).toBe(false);
  });
});
