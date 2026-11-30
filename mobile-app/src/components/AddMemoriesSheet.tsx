import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, SectionList, StyleSheet, View } from "react-native";
import { addConversationsToFolder, listAddableConversations, type AddableConversation } from "../db/folders";
import { isDesktop } from "../platform/desktop";
import { radii, spacing, useAppTheme } from "../theme";
import { formatDuration } from "../utils/format";
import { groupByDay, timeLabel } from "../utils/memoryDays";
import { BottomSheet } from "./BottomSheet";
import { Text, TextInput } from "./Text";

type Scope = "unfiled" | "all";
const PAGE = 50;

/**
 * Adds memories to a folder from inside the folder. Starts with the memories
 * that aren't in any folder yet; "All memories" shows the rest too. Grouped by
 * day with the time each was recorded; loads 50 at a time as you scroll, and
 * search covers every memory. The Add button stays pinned at the bottom.
 */
export function AddMemoriesSheet({
  folderId,
  folderName,
  visible,
  onClose,
  onAdded,
}: {
  folderId: string;
  folderName: string;
  visible: boolean;
  onClose: () => void;
  onAdded: (count: number) => void;
}) {
  const { colors } = useAppTheme();
  const [scope, setScope] = useState<Scope>("unfiled");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<AddableConversation[] | null>(null);
  const [done, setDone] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const request = useRef(0);

  // Debounce typing so each keystroke doesn't query the database.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 200);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!visible) {
      setSelected(new Set());
      setQuery("");
      setSearch("");
      setScope("unfiled");
      return;
    }
    const id = ++request.current;
    setItems(null);
    setDone(false);
    void listAddableConversations(folderId, { includeFiled: scope === "all", query: search, limit: PAGE })
      .then((page) => {
        if (id !== request.current) return;
        setItems(page);
        setDone(page.length < PAGE);
      })
      .catch(() => { if (id === request.current) setItems([]); });
  }, [folderId, scope, search, visible]);

  const loadMore = useCallback(() => {
    if (!items || done || loadingMore) return;
    const id = request.current;
    setLoadingMore(true);
    void listAddableConversations(folderId, { includeFiled: scope === "all", query: search, limit: PAGE, offset: items.length })
      .then((page) => {
        if (id !== request.current) return;
        setItems((current) => [...(current ?? []), ...page]);
        setDone(page.length < PAGE);
      })
      .finally(() => setLoadingMore(false));
  }, [done, folderId, items, loadingMore, scope, search]);

  const sections = useMemo(() => groupByDay(items ?? []), [items]);
  const allShownSelected = Boolean(items?.length) && items!.every((item) => selected.has(item.id));

  function toggle(id: string): void {
    void Haptics.selectionAsync().catch(() => undefined);
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll(): void {
    setSelected((current) => {
      const next = new Set(current);
      for (const item of items ?? []) {
        if (allShownSelected) next.delete(item.id);
        else next.add(item.id);
      }
      return next;
    });
  }

  async function add(): Promise<void> {
    if (!selected.size || saving) return;
    setSaving(true);
    try {
      await addConversationsToFolder(folderId, [...selected]);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      onAdded(selected.size);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  const header = visible ? (
    <View style={styles.header}>
      <Text accessibilityRole="header" numberOfLines={1} style={[styles.title, { color: colors.ink }]}>Add to “{folderName}”</Text>
      <View style={styles.controls}>
        <View style={[styles.segment, { backgroundColor: colors.surfaceMuted }]}>
          {(["unfiled", "all"] as const).map((value) => {
            const active = scope === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setScope(value)}
                style={[styles.segmentItem, active && { backgroundColor: colors.surface }]}
              >
                <Text style={[styles.segmentText, { color: active ? colors.ink : colors.muted }]}>
                  {value === "unfiled" ? "Not in a folder" : "All memories"}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={[styles.searchBox, { backgroundColor: colors.background, borderColor: colors.line }]}>
        <Ionicons name="search" size={15} color={colors.faint} />
        <TextInput
          accessibilityLabel="Search memories"
          value={query}
          onChangeText={setQuery}
          placeholder="Search all memories"
          placeholderTextColor={colors.faint}
          style={[styles.searchInput, { color: colors.ink }, isDesktop() && NO_OUTLINE]}
        />
        {query ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => setQuery("")}>
            <Ionicons name="close-circle" size={16} color={colors.faint} />
          </Pressable>
        ) : null}
      </View>
    </View>
  ) : null;

  const footer = visible ? (
    <View style={[styles.footer, { borderTopColor: colors.line }]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: allShownSelected }}
        disabled={!items?.length}
        onPress={toggleAll}
        hitSlop={6}
        style={[styles.selectAll, !items?.length && { opacity: 0.4 }]}
      >
        <Ionicons name={allShownSelected ? "checkbox" : "square-outline"} size={18} color={allShownSelected ? colors.accent : colors.muted} />
        <Text style={[styles.selectAllText, { color: colors.muted }]}>{allShownSelected ? "Clear" : "Select all"}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !selected.size || saving }}
        disabled={!selected.size || saving}
        onPress={() => void add()}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
          styles.primary,
          { backgroundColor: colors.accent, opacity: selected.size ? 1 : 0.45 },
          hovered && selected.size ? { opacity: 0.9 } : null,
        ]}
      >
        {saving ? <ActivityIndicator color={colors.onAccent} /> : (
          <Text style={[styles.primaryText, { color: colors.onAccent }]}>
            {selected.size ? `Add ${selected.size} ${selected.size === 1 ? "memory" : "memories"}` : "Select memories"}
          </Text>
        )}
      </Pressable>
    </View>
  ) : null;

  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightRatio={0.88} header={header} footer={footer} selfScrolling>
      {visible ? (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          stickySectionHeadersEnabled
          keyboardShouldPersistTaps="handled"
          initialNumToRender={20}
          windowSize={7}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          contentContainerStyle={styles.list}
          renderSectionHeader={({ section }) => (
            <Text style={[styles.day, { color: colors.muted, backgroundColor: colors.surfaceElevated }]}>{section.title}</Text>
          )}
          renderItem={({ item }) => {
            const checked = selected.has(item.id);
            return (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                accessibilityLabel={`${item.title}, ${timeLabel(item.recordedAt)}`}
                onPress={() => toggle(item.id)}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.row,
                  checked && { backgroundColor: colors.accentSoft },
                  hovered && !checked && { backgroundColor: colors.surfaceMuted },
                ]}
              >
                <Ionicons name={checked ? "checkbox" : "square-outline"} size={20} color={checked ? colors.accent : colors.faint} />
                <View style={styles.copy}>
                  <Text numberOfLines={1} style={[styles.rowTitle, { color: colors.ink }]}>{item.title || "Untitled memory"}</Text>
                  {item.summary ? <Text numberOfLines={1} style={[styles.rowSummary, { color: colors.muted }]}>{item.summary}</Text> : null}
                </View>
                <View style={styles.when}>
                  <Text style={[styles.time, { color: colors.ink }]}>{timeLabel(item.recordedAt)}</Text>
                  <Text style={[styles.duration, { color: colors.faint }]}>{formatDuration(item.durationMs)}</Text>
                </View>
              </Pressable>
            );
          }}
          ListEmptyComponent={items === null ? (
            <ActivityIndicator color={colors.accent} style={{ paddingVertical: spacing.xl }} />
          ) : (
            <Text style={[styles.empty, { color: colors.muted }]}>
              {search ? "No memories match that search."
                : scope === "unfiled" ? "Every memory is already in a folder. Switch to “All memories” to add one here too."
                : "Every memory is already in this folder."}
            </Text>
          )}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.accent} style={{ paddingVertical: spacing.sm }} /> : null}
        />
      ) : null}
    </BottomSheet>
  );
}

const NO_OUTLINE = { outlineStyle: "none" } as object;

const styles = StyleSheet.create({
  header: { gap: spacing.sm, alignSelf: "stretch" },
  title: { fontSize: 17, fontWeight: "600", paddingRight: 36 },
  controls: { flexDirection: "row", alignItems: "center" },
  segment: { flexDirection: "row", borderRadius: radii.pill, padding: 3 },
  segmentItem: { borderRadius: radii.pill, paddingHorizontal: 12, paddingVertical: 6 },
  segmentText: { fontSize: 12, fontWeight: "600" },
  searchBox: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 8, height: 40, borderWidth: 1, borderRadius: radii.md, paddingHorizontal: spacing.sm },
  searchInput: { flex: 1, height: 38, fontSize: 14 },
  list: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  day: { fontSize: 11, fontWeight: "600", letterSpacing: 0.3, paddingHorizontal: spacing.xs, paddingTop: spacing.sm, paddingBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderRadius: radii.md, paddingHorizontal: spacing.xs, paddingVertical: 9 },
  copy: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 14, fontWeight: "600" },
  rowSummary: { fontSize: 12, marginTop: 2 },
  when: { alignItems: "flex-end", minWidth: 64 },
  time: { fontSize: 12, fontWeight: "600" },
  duration: { fontSize: 11, marginTop: 2 },
  empty: { fontSize: 13, lineHeight: 19, textAlign: "center", paddingVertical: spacing.xl, paddingHorizontal: spacing.md },
  footer: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  selectAll: { flexDirection: "row", alignItems: "center", gap: 6 },
  selectAllText: { fontSize: 13, fontWeight: "600" },
  primary: { flex: 1, minHeight: 44, borderRadius: radii.pill, alignItems: "center", justifyContent: "center" },
  primaryText: { fontSize: 14, fontWeight: "700" },
});
