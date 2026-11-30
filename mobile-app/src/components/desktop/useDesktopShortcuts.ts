import { useRouter } from "expo-router";
import { useEffect } from "react";
import { useThemeStore } from "../../store/useThemeStore";
import { useAppTheme } from "../../theme";
import { runAction, useDesktopUi } from "./desktopUi";
import { isTypingTarget, matches, SHORTCUTS } from "./shortcuts";

/**
 * Window-level shortcuts for the desktop app (the system-wide ones are
 * registered by the Tauri shell and arrive through the bridges below).
 */
export function useDesktopShortcuts(): void {
  const router = useRouter();
  const { isDark } = useAppTheme();
  const setTheme = useThemeStore((state) => state.setPreference);

  // Bridges for the shell: menu-bar items and system-wide shortcuts call these.
  useEffect(() => {
    const scope = window as unknown as { __memoryNavigate?: (route: string) => void; __memoryOpenPalette?: () => void };
    scope.__memoryNavigate = (route) => router.navigate(route as never);
    scope.__memoryOpenPalette = () => useDesktopUi.getState().setPalette(true);
    return () => { delete scope.__memoryNavigate; delete scope.__memoryOpenPalette; };
  }, [router]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = isTypingTarget(event.target);
      const hit = SHORTCUTS.find((item) => !item.global && matches(event, item.keys));
      if (!hit) return;
      if (typing && !hit.whileTyping) return;
      // Mod+R would reload the webview; Mod+F/K would open browser UI. Always ours.
      event.preventDefault();
      const ui = useDesktopUi.getState();
      switch (hit.id) {
        case "palette": ui.setPalette(!ui.palette); return;
        case "help": ui.setHelp(!ui.help); return;
        case "sendBot": ui.setBot(true); return;
        case "back": router.canGoBack() && router.back(); return;
        case "forward": window.history.forward(); return;
        case "theme": void setTheme(isDark ? "light" : "dark"); return;
        case "focusSearch": if (!runAction("focusSearch")) ui.setPalette(true); return;
        case "refresh": runAction("refresh"); return;
        default:
          if (hit.href) {
            ui.setPalette(false);
            router.navigate(hit.href as never);
          }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, isDark, setTheme]);
}
