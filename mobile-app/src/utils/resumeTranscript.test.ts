import { describe, expect, it } from "vitest";
import { resumeTranscriptText } from "./resumeTranscript";

describe("resumeTranscriptText", () => {
  it("labels each utterance with its speaker, using real names when known", () => {
    const json = JSON.stringify({
      rawTranscript: "ignored",
      speakerNames: ["Priya"],
      utterances: [
        { speaker: 0, text: " Kal tak bhej dunga 👍 " },
        { speaker: 1, text: "ठीक है" },
        { speaker: 1, text: "   " },
      ],
    });
    expect(resumeTranscriptText(json)).toBe("Priya: Kal tak bhej dunga 👍\nSpeaker 2: ठीक है");
  });

  it("falls back to the raw text, and to null when unreadable", () => {
    expect(resumeTranscriptText(JSON.stringify({ rawTranscript: " hello ", utterances: [] }))).toBe("hello");
    expect(resumeTranscriptText("{not json")).toBeNull();
    expect(resumeTranscriptText(JSON.stringify({ utterances: [] }))).toBeNull();
  });
});
