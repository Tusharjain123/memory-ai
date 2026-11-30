import { Platform } from "react-native";

/** Copy works where there's a web clipboard (the desktop app). On the phone the text stays selectable. */
export function canCopy(): boolean {
  return Platform.OS === "web" && typeof document !== "undefined";
}

/**
 * Puts text on the clipboard. Uses the async Clipboard API, falling back to a
 * hidden textarea + execCommand for webviews that don't expose it.
 */
export async function copyText(text: string): Promise<boolean> {
  if (!canCopy()) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path (e.g. permission denied in an older webview).
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

type Line = { speaker: string; startMs: number; text: string };

/** "Priya Shah (0:12): …" one line per turn, blank line between turns: pastes cleanly into docs and chats. */
export function transcriptText(title: string, lines: Line[], formatTime: (ms: number) => string): string {
  const body = lines
    .filter((line) => line.text.trim())
    .map((line) => `${line.speaker} (${formatTime(line.startMs)}): ${line.text.trim()}`)
    .join("\n\n");
  return title.trim() ? `${title.trim()}\n\n${body}` : body;
}
