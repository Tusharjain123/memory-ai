/**
 * Desktop keyboard shortcuts: one list drives the key handler, the hints in
 * the UI and the shortcuts sheet. "mod" is ⌘ on macOS and Ctrl on
 * Windows/Linux, so every label renders the way that platform writes it.
 */
export type Keys = { mod?: boolean; shift?: boolean; alt?: boolean; key: string };

export type ShortcutId =
  | "quickSearch" | "recordToggle"
  | "palette" | "ask" | "today" | "people" | "memories" | "askSection" | "review" | "settings"
  | "record" | "focusSearch" | "refresh" | "back" | "forward" | "theme" | "help" | "feedback" | "sendBot";

export type Shortcut = {
  id: ShortcutId;
  keys: Keys;
  label: string;
  group: "System-wide" | "Navigate" | "Actions";
  /** Registered with the OS by the desktop shell; works when Reweave is in the background. */
  global?: boolean;
  /** Still fires while typing in a text field. */
  whileTyping?: boolean;
  /** Route to open, for navigation shortcuts. */
  href?: string;
};

export const SHORTCUTS: Shortcut[] = [
  { id: "quickSearch", keys: { mod: true, shift: true, key: " " }, label: "Quick search from anywhere", group: "System-wide", global: true },
  { id: "recordToggle", keys: { mod: true, alt: true, key: "r" }, label: "Record or stop recording from anywhere", group: "System-wide", global: true },

  { id: "palette", keys: { mod: true, key: "k" }, label: "Search and commands", group: "Navigate", whileTyping: true },
  { id: "today", keys: { mod: true, key: "1" }, label: "Today", group: "Navigate", href: "/" },
  { id: "people", keys: { mod: true, key: "2" }, label: "People", group: "Navigate", href: "/people" },
  { id: "memories", keys: { mod: true, key: "3" }, label: "Memories", group: "Navigate", href: "/memories" },
  { id: "askSection", keys: { mod: true, key: "4" }, label: "Ask", group: "Navigate", href: "/ask" },
  { id: "review", keys: { mod: true, key: "5" }, label: "Review", group: "Navigate", href: "/review" },
  { id: "settings", keys: { mod: true, key: "," }, label: "Settings", group: "Navigate", href: "/account" },
  { id: "back", keys: { mod: true, key: "[" }, label: "Back", group: "Navigate" },
  { id: "forward", keys: { mod: true, key: "]" }, label: "Forward", group: "Navigate" },

  { id: "ask", keys: { mod: true, key: "j" }, label: "Ask a question", group: "Actions", whileTyping: true, href: "/ask" },
  { id: "record", keys: { mod: true, shift: true, key: "r" }, label: "Record", group: "Actions", href: "/record" },
  { id: "sendBot", keys: { mod: true, shift: true, key: "b" }, label: "Send bot to a meeting (paste a Meet link)", group: "Actions", whileTyping: true },
  { id: "focusSearch", keys: { mod: true, key: "f" }, label: "Search this list", group: "Actions" },
  { id: "refresh", keys: { mod: true, key: "r" }, label: "Refresh memories (sync now)", group: "Actions" },
  { id: "theme", keys: { mod: true, shift: true, key: "l" }, label: "Switch light / dark", group: "Actions" },
  { id: "help", keys: { mod: true, key: "/" }, label: "Keyboard shortcuts", group: "Actions" },
  { id: "feedback", keys: { mod: true, shift: true, key: "f" }, label: "Help and feedback (report a problem)", group: "Actions", href: "/feedback" },
];

export function shortcut(id: ShortcutId): Shortcut {
  return SHORTCUTS.find((item) => item.id === id)!;
}

export function isMac(userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  return /Mac|iPhone|iPad/i.test(userAgent);
}

const KEY_NAMES: Record<string, { mac: string; other: string }> = {
  " ": { mac: "Space", other: "Space" },
  enter: { mac: "↩", other: "Enter" },
  escape: { mac: "Esc", other: "Esc" },
  arrowup: { mac: "↑", other: "↑" },
  arrowdown: { mac: "↓", other: "↓" },
};

/** "⌘⇧K" on macOS, "Ctrl+Shift+K" on Windows/Linux. */
export function formatKeys(keys: Keys, mac = isMac()): string {
  const name = KEY_NAMES[keys.key]?.[mac ? "mac" : "other"] ?? keys.key.toUpperCase();
  if (mac) return `${keys.mod ? "⌘" : ""}${keys.alt ? "⌥" : ""}${keys.shift ? "⇧" : ""}${name}`;
  return [keys.mod && "Ctrl", keys.alt && "Alt", keys.shift && "Shift", name].filter(Boolean).join("+");
}

type KeyEventLike = { key: string; code?: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean };

/** Whether a keydown matches. Mod is ⌘ on macOS and Ctrl elsewhere; the other one must be up. */
export function matches(event: KeyEventLike, keys: Keys, mac = isMac()): boolean {
  const mod = mac ? event.metaKey : event.ctrlKey;
  const other = mac ? event.ctrlKey : event.metaKey;
  if (Boolean(keys.mod) !== mod || other) return false;
  if (Boolean(keys.shift) !== event.shiftKey || Boolean(keys.alt) !== event.altKey) return false;
  // ⌥ and ⇧ change event.key ("®", "R"), so compare the physical key when they're held.
  const fromCode = event.code?.startsWith("Key") ? event.code.slice(3).toLowerCase()
    : event.code?.startsWith("Digit") ? event.code.slice(5)
    : event.code === "Space" ? " " : null;
  const key = (keys.alt || keys.shift) && fromCode !== null ? fromCode : event.key.toLowerCase();
  return key === keys.key;
}

/** True when focus is in something you type into, where single shortcuts must not fire. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!element) return false;
  return element.isContentEditable === true || element.tagName === "INPUT" || element.tagName === "TEXTAREA";
}
