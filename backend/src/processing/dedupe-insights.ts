import type { Insights } from "./result.schema.js";

/**
 * Safety net for the understanding pass: a topic discussed several times
 * (a date confirmed three times, a promise repeated at the end of a call) must
 * become one item, not three. The prompt asks for this too; this catches what
 * the model still repeats. It only merges items that clearly say the same
 * thing for the same people, and never merges two different owners.
 */

type Commitment = Insights["commitments"][number];
type Decision = Insights["decisions"][number];
type MemoryCandidate = Insights["memoryCandidates"][number];
type Evidence = { confidence: "low" | "medium" | "high"; segmentId: string | null; quote: string | null };

/** Share of distinct words two items must have in common to count as one. */
export const SAME_ITEM_SIMILARITY = 0.6;

// Filler that carries no meaning on its own, in English and Hinglish.
const STOPWORDS = new Set([
  "a", "an", "the", "to", "of", "for", "and", "or", "in", "on", "at", "by", "with", "from", "about", "as",
  "is", "are", "be", "was", "were", "will", "would", "shall", "should", "can", "could", "do", "does", "did",
  "it", "this", "that", "these", "those", "he", "she", "they", "we", "i", "you", "his", "her", "their", "our", "my",
  "also", "then", "again", "once", "up", "out", "after", "before", "next",
  "hai", "hain", "ka", "ki", "ke", "ko", "se", "me", "mein", "aur", "bhi", "toh", "to", "ye", "yeh", "vo", "woh",
  "karenge", "karega", "karegi", "karna", "kar", "dega", "degi", "denge", "lega", "legi", "lenge",
]);

// Words that only say *when*: a repeated promise with a moved date is still the same promise.
const WHEN_WORDS = new Set([
  "today", "tonight", "tomorrow", "yesterday", "morning", "evening", "afternoon", "night", "eod", "week", "weekend",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "mon", "tue", "tues", "wed", "thu", "thur", "thurs", "fri", "sat", "sun",
  "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
  "aaj", "kal", "parso", "subah", "shaam", "raat",
  "by", "until", "till", "before", "due", "deadline", "date",
]);

function words(text: string, options: { ignoreWhen?: boolean } = {}): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    // "12th" and "12" are the same day.
    const word = raw.replace(/^(\d+)(st|nd|rd|th)$/, "$1");
    if (STOPWORDS.has(word)) continue;
    if (options.ignoreWhen && (WHEN_WORDS.has(word) || /^\d{1,2}$/.test(word))) continue;
    out.add(word);
  }
  return out;
}

/** Jaccard overlap of meaningful words, 0..1. */
export function textSimilarity(a: string, b: string, options: { ignoreWhen?: boolean } = {}): number {
  const left = words(a, options);
  const right = words(b, options);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared);
}

function sameName(a: string | null, b: string | null): boolean {
  return (a?.trim().toLowerCase() || null) === (b?.trim().toLowerCase() || null);
}

/** Position in the conversation from "segment-N"; later mentions carry the final word. */
function position(item: Evidence, index: number): number {
  const n = Number(item.segmentId?.match(/^segment-(\d+)$/)?.[1]);
  return Number.isFinite(n) ? n * 10_000 + index : index;
}

const CONFIDENCE = { low: 0, medium: 1, high: 2 } as const;

/** Most confident first, then the one with evidence, then the later mention. */
function better(a: { item: Evidence; at: number }, b: { item: Evidence; at: number }): boolean {
  const byConfidence = CONFIDENCE[a.item.confidence] - CONFIDENCE[b.item.confidence];
  if (byConfidence !== 0) return byConfidence > 0;
  const byEvidence = Number(!!a.item.quote) - Number(!!b.item.quote);
  if (byEvidence !== 0) return byEvidence > 0;
  return a.at > b.at;
}

function maxConfidence(a: Evidence["confidence"], b: Evidence["confidence"]): Evidence["confidence"] {
  return CONFIDENCE[a] >= CONFIDENCE[b] ? a : b;
}

/**
 * Groups items with `same`, keeping each group's best item (by `pick`) in the
 * position of the group's first mention.
 */
function mergeGroups<T extends Evidence>(
  items: T[],
  same: (a: T, b: T) => boolean,
  merge: (kept: { item: T; at: number }, other: { item: T; at: number }) => { item: T; at: number },
): T[] {
  const groups: Array<{ members: T[]; kept: { item: T; at: number } }> = [];
  items.forEach((item, index) => {
    const entry = { item, at: position(item, index) };
    const group = groups.find((candidate) => candidate.members.some((member) => same(member, item)));
    if (!group) {
      groups.push({ members: [item], kept: entry });
      return;
    }
    group.members.push(item);
    group.kept = merge(group.kept, entry);
  });
  return groups.map((group) => group.kept.item);
}

function compatibleDirection(a: Commitment["direction"], b: Commitment["direction"]): boolean {
  return a === b || a === "unclear" || b === "unclear";
}

function sameCommitment(a: Commitment, b: Commitment): boolean {
  // Two different people promising similar things are two commitments.
  if (!sameName(a.ownerName, b.ownerName)) return false;
  if (!compatibleDirection(a.direction, b.direction)) return false;
  return textSimilarity(a.text, b.text, { ignoreWhen: true }) >= SAME_ITEM_SIMILARITY;
}

function mergeCommitments(
  kept: { item: Commitment; at: number },
  other: { item: Commitment; at: number },
): { item: Commitment; at: number } {
  const a = kept.item;
  const b = other.item;
  const datesDisagree = !!a.dueAt && !!b.dueAt && a.dueAt.trim().toLowerCase() !== b.dueAt.trim().toLowerCase();
  // When the date moved ("Friday… actually Monday"), the later mention is the final word.
  const winner = datesDisagree ? (other.at > kept.at ? other : kept) : better(other, kept) ? other : kept;
  const loser = winner === kept ? other : kept;
  return {
    at: winner.at,
    item: {
      ...winner.item,
      dueAt: winner.item.dueAt ?? loser.item.dueAt,
      counterpartyName: winner.item.counterpartyName ?? loser.item.counterpartyName,
      direction: winner.item.direction === "unclear" ? loser.item.direction : winner.item.direction,
      confidence: maxConfidence(winner.item.confidence, loser.item.confidence),
      segmentId: winner.item.quote ? winner.item.segmentId : loser.item.segmentId ?? winner.item.segmentId,
      quote: winner.item.quote ?? loser.item.quote,
    },
  };
}

function keepBest<T extends Evidence>(kept: { item: T; at: number }, other: { item: T; at: number }) {
  const winner = better(other, kept) ? other : kept;
  const loser = winner === kept ? other : kept;
  return {
    at: winner.at,
    item: { ...winner.item, confidence: maxConfidence(winner.item.confidence, loser.item.confidence) },
  };
}

export function dedupeCommitments(items: Commitment[]): Commitment[] {
  return mergeGroups(items.filter((item) => item.text.trim()), sameCommitment, mergeCommitments);
}

export function dedupeDecisions(items: Decision[]): Decision[] {
  return mergeGroups(
    items.filter((item) => item.text.trim()),
    (a, b) => textSimilarity(a.text, b.text) >= SAME_ITEM_SIMILARITY,
    keepBest,
  );
}

export function dedupeMemoryCandidates(items: MemoryCandidate[]): MemoryCandidate[] {
  return mergeGroups(
    items.filter((item) => item.text.trim()),
    (a, b) => sameName(a.personName, b.personName) && a.kind === b.kind &&
      textSimilarity(a.text, b.text) >= SAME_ITEM_SIMILARITY,
    keepBest,
  );
}

export function dedupeInsights<T extends Pick<Insights, "decisions" | "commitments" | "memoryCandidates">>(insights: T): T {
  return {
    ...insights,
    decisions: dedupeDecisions(insights.decisions),
    commitments: dedupeCommitments(insights.commitments),
    memoryCandidates: dedupeMemoryCandidates(insights.memoryCandidates),
  };
}
