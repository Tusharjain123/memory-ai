import type { DeepgramResult } from "./deepgram.service.js";

/**
 * Who was talking when, from the meeting platform (the bot's Meet live captions),
 * in ms from the start of the recording.
 */
export type SpeakerTurn = { name: string; startMs: number; endMs: number };

// Captions appear a little after the words are spoken, and caption timing is coarse.
const CAPTION_LEAD_MS = 1_500;
const CAPTION_TAIL_MS = 500;
/** A diarized speaker gets a name only when that name clearly dominates its speech. */
const MIN_SHARE = 0.6;
const MIN_OVERLAP_MS = 1_500;

/**
 * Names Deepgram's speakers from the platform's speaker turns. Deepgram is kept for
 * the words (it handles Hinglish far better than live captions); the turns only say
 * who spoke. Each diarized speaker takes the name its speech overlaps most, when that
 * name clearly dominates; speakers that resolve to the same person are merged (mixed
 * call audio often splits one voice into several). Speakers with no clear match keep
 * a "Speaker N" label. Returns the transcript unchanged when nothing can be named.
 */
export function nameSpeakers(transcript: DeepgramResult, turns: readonly SpeakerTurn[]): DeepgramResult {
  if (!transcript.utterances.length || transcript.speakerNames?.length) return transcript;
  const named = turns
    .map((turn) => ({ ...turn, name: turn.name.trim() }))
    // A one-word caption can have zero duration; the lead/tail padding still places it.
    .filter((turn) => turn.name && turn.endMs >= turn.startMs);
  if (!named.length) return transcript;

  // Overlap (ms) between each diarized speaker's speech and each named turn.
  const votes = new Map<number, Map<string, number>>();
  const displayName = new Map<string, string>();
  for (const utterance of transcript.utterances) {
    for (const turn of named) {
      const overlap =
        Math.min(utterance.endMs, turn.endMs + CAPTION_TAIL_MS)
        - Math.max(utterance.startMs, turn.startMs - CAPTION_LEAD_MS);
      if (overlap <= 0) continue;
      const key = turn.name.toLocaleLowerCase();
      if (!displayName.has(key)) displayName.set(key, turn.name);
      const forSpeaker = votes.get(utterance.speaker) ?? new Map<string, number>();
      forSpeaker.set(key, (forSpeaker.get(key) ?? 0) + overlap);
      votes.set(utterance.speaker, forSpeaker);
    }
  }

  const nameOf = new Map<number, string>();
  for (const [speaker, byName] of votes) {
    let best: [string, number] | null = null;
    let total = 0;
    for (const entry of byName) {
      total += entry[1];
      if (!best || entry[1] > best[1]) best = entry;
    }
    if (best && best[1] >= MIN_OVERLAP_MS && best[1] / total >= MIN_SHARE) {
      nameOf.set(speaker, best[0]);
    }
  }
  if (!nameOf.size) return transcript;

  // New speaker indexes in order of first appearance: one per person, one per unnamed speaker.
  const indexByKey = new Map<string, number>();
  const speakerNames: string[] = [];
  const remap = new Map<number, number>();
  for (const { speaker } of transcript.utterances) {
    if (remap.has(speaker)) continue;
    const key = nameOf.has(speaker) ? `name:${nameOf.get(speaker)}` : `speaker:${speaker}`;
    let index = indexByKey.get(key);
    if (index === undefined) {
      index = speakerNames.length;
      indexByKey.set(key, index);
      // Empty means unnamed: speakerLabel falls back to "Speaker N".
      speakerNames.push(nameOf.has(speaker) ? displayName.get(nameOf.get(speaker)!)! : "");
    }
    remap.set(speaker, index);
  }

  return {
    ...transcript,
    utterances: transcript.utterances.map((utterance) => ({
      ...utterance,
      speaker: remap.get(utterance.speaker)!,
    })),
    speakerNames,
  };
}
