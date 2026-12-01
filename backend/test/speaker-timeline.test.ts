import { describe, expect, it } from "vitest";
import type { DeepgramResult } from "../src/processing/deepgram.service.js";
import { nameSpeakers } from "../src/processing/speaker-timeline.js";

function transcript(utterances: Array<[speaker: number, startMs: number, endMs: number]>): DeepgramResult {
  return {
    rawTranscript: "",
    language: "multi",
    durationMs: 60_000,
    utterances: utterances.map(([speaker, startMs, endMs], index) => ({ speaker, startMs, endMs, text: `line ${index}` })),
  };
}

describe("nameSpeakers", () => {
  it("names each diarized speaker from overlapping caption turns", () => {
    const result = nameSpeakers(
      transcript([[0, 0, 5_000], [1, 5_000, 9_000], [0, 9_000, 14_000]]),
      [
        { name: "Mansi", startMs: 500, endMs: 5_000 },
        { name: "Tushar", startMs: 5_500, endMs: 9_000 },
        { name: "Mansi", startMs: 9_500, endMs: 14_000 },
      ],
    );
    expect(result.speakerNames).toEqual(["Mansi", "Tushar"]);
    expect(result.utterances.map((item) => item.speaker)).toEqual([0, 1, 0]);
  });

  it("merges diarized speakers that are the same person", () => {
    const result = nameSpeakers(
      transcript([[0, 0, 4_000], [2, 4_000, 8_000], [1, 8_000, 12_000], [3, 12_000, 16_000]]),
      [
        { name: "Mansi", startMs: 0, endMs: 4_000 },
        { name: "Tushar", startMs: 4_000, endMs: 8_000 },
        { name: "Mansi", startMs: 8_000, endMs: 12_000 },
        { name: "tushar ", startMs: 12_000, endMs: 16_000 },
      ],
    );
    expect(result.speakerNames).toEqual(["Mansi", "Tushar"]);
    expect(result.utterances.map((item) => item.speaker)).toEqual([0, 1, 0, 1]);
  });

  it("keeps a speaker unnamed when no single name clearly dominates", () => {
    const result = nameSpeakers(
      transcript([[0, 0, 10_000], [1, 10_000, 20_000]]),
      [
        { name: "Mansi", startMs: 0, endMs: 5_000 },
        { name: "Tushar", startMs: 5_000, endMs: 10_000 },
        { name: "Tushar", startMs: 11_000, endMs: 20_000 },
      ],
    );
    expect(result.speakerNames).toEqual(["", "Tushar"]);
    expect(result.utterances.map((item) => item.speaker)).toEqual([0, 1]);
  });

  it("ignores overlap too small to trust", () => {
    const input = transcript([[0, 0, 10_000]]);
    expect(nameSpeakers(input, [{ name: "Mansi", startMs: 10_400, endMs: 11_000 }])).toBe(input);
  });

  it("returns the transcript unchanged without turns, utterances, or when names are already known", () => {
    const input = transcript([[0, 0, 5_000]]);
    expect(nameSpeakers(input, [])).toBe(input);
    expect(nameSpeakers(input, [{ name: " ", startMs: 0, endMs: 5_000 }])).toBe(input);
    const known = { ...input, speakerNames: ["Asha"] };
    expect(nameSpeakers(known, [{ name: "Mansi", startMs: 0, endMs: 5_000 }])).toBe(known);
    const empty = transcript([]);
    expect(nameSpeakers(empty, [{ name: "Mansi", startMs: 0, endMs: 5_000 }])).toBe(empty);
  });
});
