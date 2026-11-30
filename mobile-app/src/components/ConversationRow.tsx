import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "./Text";
import type { ConversationListItem } from "../db/conversations";
import { formatDuration, relativeDate } from "../utils/format";
import { spacing, useAppTheme } from "../theme";

/** Compact memory row: icon tile, title, "Today · 12 min · 3 people", review tag or chevron. */
export function ConversationRow({
  item,
  onPress,
  showDate = true,
  compact = false,
  selected = false,
}: {
  item: ConversationListItem;
  onPress: () => void;
  /** Hide the day when the row already sits under a day heading. */
  showDate?: boolean;
  /** Desktop list pane: tighter row, no chevron. */
  compact?: boolean;
  /** Desktop list pane: the memory open in the detail pane. */
  selected?: boolean;
}) {
  const { colors } = useAppTheme();
  const meet = item.source === "google_meet";
  const when = showDate
    ? relativeDate(item.createdAt)
    : new Date(item.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const meta = [
    when,
    formatDuration(item.durationMs),
    item.people.length ? `${item.people.length} ${item.people.length === 1 ? "person" : "people"}` : null,
  ].filter(Boolean).join(" · ");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.title}. ${meta}`}
      onPress={onPress}
      accessibilityState={{ selected }}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.row,
        { borderBottomColor: colors.line },
        compact && styles.compactRow,
        (pressed || (compact && hovered)) && { backgroundColor: colors.surfaceMuted },
        selected && { backgroundColor: colors.surfaceMuted, borderBottomColor: "transparent" },
      ]}
    >
      {selected ? <View style={[styles.thread, { backgroundColor: colors.accent }]} /> : null}
      {/* Source: a Meet import is online; a recording is shown with the mic. */}
      <Ionicons name={meet ? "videocam-outline" : "mic-outline"} size={compact ? 17 : 20} color={selected ? colors.accent : colors.muted} style={styles.icon} />
      <View style={styles.copy}>
        <Text numberOfLines={compact ? 1 : 2} style={[styles.title, compact && styles.compactTitle, { color: colors.ink }]}>{item.title}</Text>
        <Text numberOfLines={1} style={[styles.meta, compact && styles.compactMeta, { color: colors.muted }]}>{meta}</Text>
      </View>
      {item.pendingReviewCount > 0 ? (
        <Text style={[styles.tagText, compact && styles.compactMeta, { color: colors.accent }]}>Review</Text>
      ) : compact ? null : (
        <Ionicons name="chevron-forward-outline" size={17} color={colors.faint} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 72,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  icon: { width: 24, textAlign: "center" },
  copy: { flex: 1 },
  title: { fontSize: 16, lineHeight: 22, fontWeight: "600" },
  meta: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  tagText: { fontSize: 14, fontWeight: "500" },
  compactRow: { minHeight: 58, borderRadius: 8, paddingHorizontal: spacing.sm, borderBottomWidth: 0, overflow: "hidden" },
  compactTitle: { fontSize: 13, lineHeight: 19, fontWeight: "500" },
  compactMeta: { fontSize: 11, lineHeight: 16, marginTop: 1 },
  thread: { position: "absolute", left: 0, top: 12, bottom: 12, width: 2, borderRadius: 1 },
});
