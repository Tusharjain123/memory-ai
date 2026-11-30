/**
 * Pure helpers for the knowledge index and hybrid retrieval. No database or
 * React Native imports, so they are unit-testable in isolation.
 */

// English + common Hinglish function words. Removing them keeps FTS from
// matching every passage on "what", "did", "kya", "hai", …
const STOPWORDS = new Set([
  "a", "about", "after", "again", "all", "am", "an", "and", "any", "are", "as", "at", "be",
  "been", "before", "but", "by", "can", "could", "did", "do", "does", "for", "from", "get",
  "got", "had", "has", "have", "he", "her", "him", "his", "how", "i", "if", "in", "is", "it",
  "its", "just", "me", "my", "of", "on", "or", "our", "say", "said", "she", "so", "tell",
  "than", "that", "the", "their", "them", "then", "there", "they", "this", "to", "told", "us",
  "was", "we", "were", "what", "when", "where", "which", "who", "whom", "why", "will", "with",
  "would", "you", "your", "know", "anything", "something", "last", "time", "please",
  "aur", "bhi", "hai", "hain", "ho", "ka", "ke", "ki", "ko", "kya", "kyu", "kaise", "mein",
  "ne", "se", "tha", "thi", "the", "toh", "woh", "yeh", "ye", "wo", "kab", "kaha", "kahan",
]);

export function tokenize(text: string): string[] {
  return (text.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
}

/** Meaningful, de-duplicated query terms. */
export function queryTerms(question: string): string[] {
  return [...new Set(tokenize(question).filter((term) => term.length >= 2 && !STOPWORDS.has(term)))];
}

/**
 * FTS5 MATCH expression: any term may match (OR) and BM25 ranks documents that
 * match more of them higher. Longer terms are matched by a light prefix stem so
 * "pricing" also finds "price"/"prices" and "promised" finds "promise".
 * Terms are quoted, so user input can never inject FTS syntax.
 */
export function buildFtsQuery(question: string): string | null {
  const terms = queryTerms(question).slice(0, 16);
  if (!terms.length) return null;
  return terms
    .map((term) => {
      const stem = term.length >= 6 ? term.slice(0, Math.max(4, term.length - 3)) : term;
      return term.length >= 4 ? `"${stem}"*` : `"${term}"`;
    })
    .join(" OR ");
}

/**
 * Reciprocal rank fusion: combines rankings whose raw scores aren't comparable
 * (BM25, cosine, graph hops). k=60 is the standard constant from the RRF paper.
 */
export function reciprocalRankFusion(lists: string[][], k = 60): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((id, index) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1));
    });
  }
  return scores;
}

export function cosineSimilarity(left: ArrayLike<number>, right: ArrayLike<number>): number {
  if (!left.length || left.length !== right.length) return -1;
  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    dot += a * b;
    leftMagnitude += a * a;
    rightMagnitude += b * b;
  }
  const denominator = Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude);
  return denominator ? dot / denominator : -1;
}

export type PassageSegment = {
  id: string;
  speakerLabel: string;
  startMs: number;
  text: string;
};

export type Passage = {
  ordinal: number;
  segmentIds: string[];
  speakerLabels: string[];
  startMs: number;
  /** Lines prefixed with the speaker's display name. */
  text: string;
};

/**
 * Groups consecutive transcript segments into overlapping windows. A single
 * segment is often too short to carry meaning ("Yes, Friday works"); a window
 * keeps the question and its answer together. One segment of overlap means an
 * exchange split across a boundary is still whole in one passage.
 */
export function buildPassages(
  segments: PassageSegment[],
  speakerName: (label: string) => string,
  maxChars = 700,
  maxSegments = 6,
): Passage[] {
  const usable = segments.filter((segment) => segment.text.trim());
  const passages: Passage[] = [];
  let start = 0;
  while (start < usable.length) {
    let end = start;
    let chars = 0;
    while (end < usable.length && end - start < maxSegments) {
      chars += usable[end]!.text.length;
      end += 1;
      if (chars >= maxChars) break;
    }
    const window = usable.slice(start, end);
    passages.push({
      ordinal: passages.length,
      segmentIds: window.map((segment) => segment.id),
      speakerLabels: [...new Set(window.map((segment) => segment.speakerLabel))],
      startMs: window[0]!.startMs,
      text: window.map((segment) => `${speakerName(segment.speakerLabel)}: ${segment.text.trim()}`).join("\n"),
    });
    if (end >= usable.length) break;
    // Overlap by one segment, but always advance.
    start = end - start > 1 ? end - 1 : end;
  }
  return passages;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Which of the named people (by name or alias) appear as whole words in text. */
export function findMentionedPeople(
  text: string,
  people: Array<{ id: string; names: string[] }>,
): string[] {
  const found: string[] = [];
  for (const person of people) {
    const hit = person.names.some((name) => {
      const clean = name.trim();
      if (clean.length < 3) return false;
      return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(clean)}($|[^\\p{L}\\p{N}])`, "iu").test(text);
    });
    if (hit) found.push(person.id);
  }
  return found;
}
