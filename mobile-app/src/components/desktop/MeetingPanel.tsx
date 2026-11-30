import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { MeetingDetail } from "../../../app/meeting/[id]";
import { isDesktop } from "../../platform/desktop";
import { useAppTheme } from "../../theme";
import { Text } from "../Text";
import { useDesktopUi } from "./desktopUi";
import { DesktopIcon } from "./icons";

/**
 * Desktop: a meeting opens beside the Today/Calendar timeline instead of on a
 * new page. The open meeting lives in the URL (?meeting=<eventId>), so it
 * survives navigation back and stays linkable.
 */
export function useMeetingPanel(): { selected: string | null; open: (eventId: string) => boolean; close: () => void } {
  const router = useRouter();
  const { meeting } = useLocalSearchParams<{ meeting?: string }>();
  return {
    selected: isDesktop() && meeting ? String(meeting) : null,
    // Returns false on the phone, where the caller opens the full page as before.
    open: (eventId) => {
      if (!isDesktop()) return false;
      router.setParams({ meeting: eventId });
      return true;
    },
    close: () => router.setParams({ meeting: undefined }),
  };
}

/** Wraps a timeline screen: the screen on the left, the open meeting on the right. */
export function WithMeetingPanel({ children }: { children: ReactNode }) {
  const { selected, close } = useMeetingPanel();
  if (!selected) return <>{children}</>;
  return (
    <View style={styles.row}>
      <View style={styles.main}>{children}</View>
      <MeetingPanel eventId={selected} onClose={close} />
    </View>
  );
}

function MeetingPanel({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const { colors } = useAppTheme();
  const router = useRouter();

  // Esc closes the panel (unless search or the shortcuts sheet is on top).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const ui = useDesktopUi.getState();
      if (event.key === "Escape" && !ui.palette && !ui.help) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <View style={[styles.panel, { backgroundColor: colors.background, borderLeftColor: colors.line }]}>
      <View style={[styles.bar, { borderBottomColor: colors.line }]}>
        <Text style={[styles.barTitle, { color: colors.muted }]}>Meeting</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open as a full page"
          hitSlop={6}
          onPress={() => router.push(`/meeting/${encodeURIComponent(eventId)}` as never)}
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.iconButton, hovered && { backgroundColor: colors.surfaceMuted }]}
        >
          <Text style={[styles.expand, { color: colors.muted }]}>↗</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close meeting (Esc)"
          hitSlop={6}
          onPress={onClose}
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.iconButton, hovered && { backgroundColor: colors.surfaceMuted }]}
        >
          <DesktopIcon name="close" size={16} color={colors.muted} />
        </Pressable>
      </View>
      {/* key: a fresh view per meeting, so nothing from the previous one lingers. */}
      <View style={styles.body}><MeetingDetail key={eventId} eventId={eventId} /></View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: "row" },
  main: { flex: 1, minWidth: 0 },
  panel: { width: "40%", minWidth: 380, maxWidth: 560, borderLeftWidth: 1 },
  bar: { height: 48, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, borderBottomWidth: 1 },
  barTitle: { flex: 1, fontSize: 12, fontWeight: "600" },
  iconButton: { width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  expand: { fontSize: 15 },
  body: { flex: 1 },
});
