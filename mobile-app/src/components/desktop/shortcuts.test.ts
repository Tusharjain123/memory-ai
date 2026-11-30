import { describe, expect, it } from "vitest";
import { formatKeys, isMac, isTypingTarget, matches, shortcut, SHORTCUTS } from "./shortcuts";

const press = (over: Partial<{ key: string; code: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }>) => ({
  key: "", code: "", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...over,
});

describe("desktop shortcuts", () => {
  it("writes keys the way each platform does", () => {
    expect(formatKeys(shortcut("palette").keys, true)).toBe("⌘K");
    expect(formatKeys(shortcut("palette").keys, false)).toBe("Ctrl+K");
    expect(formatKeys(shortcut("quickSearch").keys, true)).toBe("⌘⇧Space");
    expect(formatKeys(shortcut("quickSearch").keys, false)).toBe("Ctrl+Shift+Space");
    expect(formatKeys(shortcut("recordToggle").keys, true)).toBe("⌘⌥R");
    expect(formatKeys(shortcut("recordToggle").keys, false)).toBe("Ctrl+Alt+R");
  });

  it("uses ⌘ on macOS and Ctrl on Windows/Linux", () => {
    const k = shortcut("palette").keys;
    expect(matches(press({ key: "k", metaKey: true }), k, true)).toBe(true);
    expect(matches(press({ key: "k", ctrlKey: true }), k, true)).toBe(false);
    expect(matches(press({ key: "k", ctrlKey: true }), k, false)).toBe(true);
    expect(matches(press({ key: "k", metaKey: true }), k, false)).toBe(false);
    expect(matches(press({ key: "k" }), k, false)).toBe(false);
  });

  it("tells Record (⇧) apart from Refresh, using the physical key under modifiers", () => {
    expect(matches(press({ key: "R", code: "KeyR", metaKey: true, shiftKey: true }), shortcut("record").keys, true)).toBe(true);
    expect(matches(press({ key: "R", code: "KeyR", metaKey: true, shiftKey: true }), shortcut("refresh").keys, true)).toBe(false);
    expect(matches(press({ key: "r", code: "KeyR", metaKey: true }), shortcut("refresh").keys, true)).toBe(true);
    expect(matches(press({ key: "®", code: "KeyR", metaKey: true, altKey: true }), shortcut("recordToggle").keys, true)).toBe(true);
  });

  it("never gives two shortcuts the same keys", () => {
    const seen = new Set(SHORTCUTS.map((item) => formatKeys(item.keys, true)));
    expect(seen.size).toBe(SHORTCUTS.length);
  });

  it("detects the platform and typing targets", () => {
    expect(isMac("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")).toBe(true);
    expect(isMac("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe(false);
    expect(isMac("Mozilla/5.0 (X11; Linux x86_64)")).toBe(false);
    expect(isTypingTarget({ tagName: "INPUT" } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: "DIV" } as unknown as EventTarget)).toBe(false);
  });
});
