import { create } from "zustand";

/** Sidebar width. Dialogs centre over the content to its right, so they look centred where you're working. */
export const SIDEBAR_WIDTH = 236;

/** Desktop overlays opened by shortcuts, the sidebar or the menu-bar icon. */
type DesktopUi = {
  palette: boolean;
  help: boolean;
  /** "Send bot to a meeting" dialog (meetings not in your calendar). */
  bot: boolean;
  setPalette: (open: boolean) => void;
  setHelp: (open: boolean) => void;
  setBot: (open: boolean) => void;
};

export const useDesktopUi = create<DesktopUi>((set) => ({
  palette: false,
  help: false,
  bot: false,
  setPalette: (palette) => set({ palette, help: false, bot: false }),
  setHelp: (help) => set({ help, palette: false, bot: false }),
  setBot: (bot) => set({ bot, palette: false, help: false }),
}));

/**
 * Screen-specific actions a shortcut can trigger ("search this list",
 * "refresh"). The screen that can do it registers a handler while mounted.
 */
type Action = "focusSearch" | "refresh";
const handlers = new Map<Action, () => void>();

export function provideAction(action: Action, handler: () => void): () => void {
  handlers.set(action, handler);
  return () => { if (handlers.get(action) === handler) handlers.delete(action); };
}

/** Runs the action if a screen currently provides it; false when nothing does. */
export function runAction(action: Action): boolean {
  const handler = handlers.get(action);
  handler?.();
  return Boolean(handler);
}
