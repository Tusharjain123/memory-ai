/**
 * Readable text for the transcript a failed job handed back (a JSON string,
 * kept byte for byte for the retry). Only reads it; the stored string is
 * never changed. Null when it can't be read, so the screen just hides it.
 */
export function resumeTranscriptText(transcriptJson: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(transcriptJson);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { utterances, rawTranscript, speakerNames } = parsed as {
    utterances?: unknown;
    rawTranscript?: unknown;
    speakerNames?: unknown;
  };
  const names = Array.isArray(speakerNames) ? speakerNames : [];
  const lines = Array.isArray(utterances)
    ? utterances.flatMap((item) => {
      const { speaker, text } = (item ?? {}) as { speaker?: unknown; text?: unknown };
      if (typeof text !== "string" || !text.trim()) return [];
      const index = typeof speaker === "number" ? speaker : 0;
      const name = typeof names[index] === "string" && names[index].trim() ? names[index].trim() : `Speaker ${index + 1}`;
      return [`${name}: ${text.trim()}`];
    })
    : [];
  if (lines.length) return lines.join("\n");
  return typeof rawTranscript === "string" && rawTranscript.trim() ? rawTranscript.trim() : null;
}
