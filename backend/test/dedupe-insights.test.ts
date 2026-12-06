import { describe, expect, it } from "vitest";
import {
  dedupeCommitments,
  dedupeDecisions,
  dedupeMemoryCandidates,
  textSimilarity,
} from "../src/processing/dedupe-insights.js";
import type { Insights } from "../src/processing/result.schema.js";

type Commitment = Insights["commitments"][number];

function commitment(overrides: Partial<Commitment>): Commitment {
  return {
    id: "c",
    text: "Send the signed contract to Priya",
    direction: "i_owe",
    ownerName: "Tushar",
    counterpartyName: "Priya",
    dueAt: null,
    status: "proposed",
    confidence: "medium",
    segmentId: null,
    quote: null,
    ...overrides,
  };
}

describe("dedupeCommitments", () => {
  it("keeps one commitment when a date is confirmed three times", () => {
    const result = dedupeCommitments([
      commitment({ text: "Send the signed contract to Priya by Friday", dueAt: "Friday", segmentId: "segment-2", quote: "I'll send it by Friday" }),
      commitment({ text: "Send signed contract to Priya on Friday", dueAt: "Friday", segmentId: "segment-9", quote: "Yes, Friday for the contract", confidence: "high" }),
      commitment({ text: "Send the signed contract to Priya", dueAt: null, segmentId: "segment-20", quote: "So contract Friday, confirmed" }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ dueAt: "Friday", confidence: "high", segmentId: "segment-9" });
  });

  it("keeps the final date when it moved during the meeting", () => {
    const result = dedupeCommitments([
      commitment({ text: "Send the signed contract to Priya by Friday", dueAt: "Friday", segmentId: "segment-3", confidence: "high", quote: "Friday" }),
      commitment({ text: "Send the signed contract to Priya by Monday", dueAt: "Monday", segmentId: "segment-14", confidence: "medium", quote: "Let's make it Monday" }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ dueAt: "Monday", quote: "Let's make it Monday", confidence: "high" });
  });

  it("never merges the same task promised by two different people", () => {
    const result = dedupeCommitments([
      commitment({ ownerName: "Tushar" }),
      commitment({ ownerName: "Rahul", direction: "they_owe" }),
    ]);
    expect(result.map((item) => item.ownerName)).toEqual(["Tushar", "Rahul"]);
  });

  it("leaves unrelated commitments from the same owner alone, in order", () => {
    const items = [
      commitment({ text: "Complete the deployment" }),
      commitment({ text: "Notify the team about downtime" }),
      commitment({ text: "Share the invoice with finance" }),
    ];
    expect(dedupeCommitments(items).map((item) => item.text)).toEqual(items.map((item) => item.text));
  });

  it("drops empty commitments", () => {
    expect(dedupeCommitments([commitment({ text: "  " })])).toEqual([]);
  });
});

describe("dedupeDecisions", () => {
  it("merges a decision restated later and keeps the best evidence", () => {
    const result = dedupeDecisions([
      { id: "d1", text: "Launch the beta on 12th December", confidence: "medium", segmentId: null, quote: null },
      { id: "d2", text: "Beta launch on 12 December", confidence: "medium", segmentId: "segment-7", quote: "12 December it is" },
      { id: "d3", text: "Hire a designer next quarter", confidence: "high", segmentId: null, quote: null },
    ]);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ quote: "12 December it is" });
    expect(result[1]!.text).toBe("Hire a designer next quarter");
  });

  it("keeps decisions on different dates apart", () => {
    const result = dedupeDecisions([
      { id: "d1", text: "Launch on 12th", confidence: "high", segmentId: null, quote: null },
      { id: "d2", text: "Launch on 15th", confidence: "high", segmentId: null, quote: null },
    ]);
    expect(result).toHaveLength(2);
  });
});

describe("dedupeMemoryCandidates", () => {
  const memory = (personName: string | null, text: string): Insights["memoryCandidates"][number] => ({
    id: "m",
    personName,
    kind: "preference",
    text,
    memoryClass: "transcript_fact",
    confidence: "medium",
    segmentId: null,
    quote: null,
  });

  it("merges the same fact about the same person only", () => {
    const result = dedupeMemoryCandidates([
      memory("Priya", "Prefers calls in the morning"),
      memory("Priya", "Prefers morning calls"),
      memory("Rahul", "Prefers calls in the morning"),
    ]);
    expect(result.map((item) => item.personName)).toEqual(["Priya", "Rahul"]);
  });
});

describe("textSimilarity", () => {
  it("ignores filler words and day suffixes", () => {
    expect(textSimilarity("Send the deck to Priya on the 12th", "send deck Priya 12")).toBe(1);
    expect(textSimilarity("", "anything")).toBe(0);
  });
});
