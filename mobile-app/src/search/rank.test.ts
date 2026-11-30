import { describe, expect, it } from "vitest";
import { buildFtsQuery, buildPassages, findMentionedPeople, queryTerms, reciprocalRankFusion } from "./rank";

describe("buildFtsQuery", () => {
  it("drops English/Hinglish filler and stems longer terms", () => {
    expect(queryTerms("What did Rahul say about the pricing? Kya bola?")).toEqual(["rahul", "pricing", "bola"]);
    expect(buildFtsQuery("What did Rahul promise about pricing?")).toBe('"rahul"* OR "prom"* OR "pric"*');
  });

  it("returns null when nothing meaningful is left", () => {
    expect(buildFtsQuery("what did they say?")).toBeNull();
  });

  it("never lets user input become FTS syntax", () => {
    const query = buildFtsQuery('NEAR(") OR * col:"x" AND -budget')!;
    expect(query).toBe('"near"* OR "col" OR "budg"*');
  });
});

describe("buildPassages", () => {
  const segments = Array.from({ length: 8 }, (_, index) => ({
    id: `s${index}`,
    speakerLabel: index % 2 ? "Speaker 2" : "Speaker 1",
    startMs: index * 1000,
    text: `line ${index}`,
  }));

  it("windows segments with one segment of overlap and speaker names", () => {
    const passages = buildPassages(segments, (label) => (label === "Speaker 1" ? "Rahul" : label), 700, 3);
    expect(passages.map((passage) => passage.segmentIds)).toEqual([
      ["s0", "s1", "s2"], ["s2", "s3", "s4"], ["s4", "s5", "s6"], ["s6", "s7"],
    ]);
    expect(passages[0]?.text).toBe("Rahul: line 0\nSpeaker 2: line 1\nRahul: line 2");
    expect(passages[1]?.startMs).toBe(2000);
  });

  it("always advances past a single oversized segment", () => {
    const long = [{ id: "a", speakerLabel: "S", startMs: 0, text: "x".repeat(2000) }, { id: "b", speakerLabel: "S", startMs: 1, text: "y" }];
    expect(buildPassages(long, (label) => label).map((passage) => passage.segmentIds)).toEqual([["a"], ["b"]]);
  });

  it("ignores empty segments and empty transcripts", () => {
    expect(buildPassages([{ id: "a", speakerLabel: "S", startMs: 0, text: "  " }], (label) => label)).toEqual([]);
  });
});

describe("findMentionedPeople", () => {
  const people = [
    { id: "priya", names: ["Priya"] },
    { id: "al", names: ["Al"] },
    { id: "rahul", names: ["Rahul Sharma", "Rahul"] },
  ];

  it("matches whole names and aliases, case-insensitively", () => {
    expect(findMentionedPeople("I told priya and RAHUL about it", people)).toEqual(["priya", "rahul"]);
  });

  it("ignores substrings and very short names", () => {
    expect(findMentionedPeople("Priyanka called Al about the alarm", people)).toEqual([]);
  });
});

describe("reciprocalRankFusion", () => {
  it("rewards documents ranked by several retrievers", () => {
    const scores = reciprocalRankFusion([["a", "b"], ["b", "c"], ["b"]]);
    const ranked = [...scores.entries()].sort((left, right) => right[1] - left[1]).map(([id]) => id);
    expect(ranked).toEqual(["b", "a", "c"]);
  });
});
