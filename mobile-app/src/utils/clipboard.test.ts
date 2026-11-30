import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

describe("transcriptText", () => {
  it("formats one line per turn with speaker and time, skipping empty turns", async () => {
    const { transcriptText } = await import("./clipboard");
    const text = transcriptText(
      "Standup",
      [
        { speaker: "Priya Shah", startMs: 0, text: " Morning. " },
        { speaker: "Speaker 2", startMs: 14_000, text: "" },
        { speaker: "You", startMs: 28_000, text: "Ship Friday." },
      ],
      (ms) => `0:${String(ms / 1000).padStart(2, "0")}`,
    );
    expect(text).toBe("Standup\n\nPriya Shah (0:00): Morning.\n\nYou (0:28): Ship Friday.");
  });

  it("does nothing on the phone (no web clipboard)", async () => {
    const { canCopy, copyText } = await import("./clipboard");
    expect(canCopy()).toBe(false);
    expect(await copyText("x")).toBe(false);
  });
});
