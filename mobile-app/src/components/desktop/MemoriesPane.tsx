import { usePathname } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { listConversations, type ConversationListItem } from "../../db/conversations";
import { listFolders, onFoldersChanged, type Folder } from "../../db/folders";
import { syncFolders } from "../../services/folderSync";
import { onMemoriesSynced, syncMemories } from "../../services/memorySync";
import { useAuthStore } from "../../store/useAuthStore";
import { onMeetingRecordingsSaved } from "../../services/processingOrchestrator";
import { useAppTheme } from "../../theme";
import { filterConversations, groupByDay, type ConversationFilter } from "../../utils/grouping";
import { ConversationRow } from "../ConversationRow";
import { SegmentedChips } from "../SegmentedChips";
import { Text } from "../Text";
import { MemoryListSkeleton } from "../ui";
import { provideAction } from "./desktopUi";
import { DesktopIcon } from "./icons";
import { formatKeys, shortcut } from "./shortcuts";
import { GroupLabel, PaneHeader, PaneSearch, paneStyles, useOpenDetail } from "./paneShared";

/** Desktop middle pane for Memories: search, filters, folders, memories by day. */
export function MemoriesPane() {
  const { colors } = useAppTheme();
  const pathname = usePathname();
  const open = useOpenDetail();
  const [items, setItems] = useState<ConversationListItem[] | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ConversationFilter>("all");
  const syncOn = useAuthStore((state) => state.status === "signedIn" && state.cloudSyncEnabled);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [conversations, folderList] = await Promise.all([listConversations(), listFolders()]);
    setItems(conversations);
    setFolders(folderList);
  }, []);
  // Reload when the detail changes too (a rename, a delete, a finished review).
  useEffect(() => { void load().catch(() => undefined); }, [load, pathname]);
  useEffect(() => onMeetingRecordingsSaved(() => void load()), [load]);
  useEffect(() => onMemoriesSynced(() => void load()), [load]);
  useEffect(() => onFoldersChanged(() => void listFolders().then(setFolders)), []);

  // Manual refresh: with sync on, pull from the cloud now instead of waiting
  // for the next scheduled sync; either way, re-read the local list.
  async function refreshNow(): Promise<void> {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshNote(null);
    try {
      let note = "Up to date";
      if (syncOn) {
        const [, memories] = await Promise.all([syncFolders(), syncMemories()]);
        if (memories.pulled > 0) note = `${memories.pulled} updated from the cloud`;
      }
      await load();
      setRefreshNote(note);
    } catch (cause) {
      setRefreshNote(cause instanceof Error ? `Couldn't refresh: ${cause.message}` : "Couldn't refresh");
    } finally {
      setRefreshing(false);
    }
  }
  // Mod+R runs the same refresh while the Memories list is on screen.
  const refreshRef = useRef(refreshNow);
  refreshRef.current = refreshNow;
  useEffect(() => provideAction("refresh", () => void refreshRef.current()), []);
  useEffect(() => {
    if (!refreshNote) return;
    const timer = setTimeout(() => setRefreshNote(null), 4000);
    return () => clearTimeout(timer);
  }, [refreshNote]);

  const filterOptions = useMemo(() => {
    const options: Array<{ value: ConversationFilter; label: string }> = [
      { value: "all", label: "All" },
      { value: "recordings", label: "Recordings" },
    ];
    if (items?.some((item) => item.source === "google_meet")) options.push({ value: "meet", label: "Meet" });
    if (items?.some((item) => item.pendingReviewCount > 0)) options.push({ value: "review", label: "Review" });
    return options;
  }, [items]);
  const groups = useMemo(() => groupByDay(filterConversations(items ?? [], { query, filter })), [items, query, filter]);
  const searching = Boolean(query.trim()) || filter !== "all";

  return (
    <View style={[paneStyles.pane, { backgroundColor: colors.surface, borderRightColor: colors.line }]}>
      <View style={paneStyles.top}>
        <PaneHeader
          title="Memories"
          count={items?.length}
          action={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${syncOn ? "Refresh: sync with the cloud now" : "Refresh memories"} (${formatKeys(shortcut("refresh").keys)})`}
              disabled={refreshing}
              onPress={() => void refreshNow()}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.refresh, { borderColor: colors.line }, hovered && { backgroundColor: colors.surfaceMuted }]}
            >
              {refreshing ? <ActivityIndicator size="small" color={colors.muted} /> : <DesktopIcon name="refresh" size={15} color={colors.muted} />}
            </Pressable>
          }
        />
        {refreshNote ? <Text style={[styles.note, { color: refreshNote.startsWith("Couldn't") ? colors.danger : colors.sage }]}>{refreshNote}</Text> : null}
        <PaneSearch label="Search memories" value={query} onChange={setQuery} placeholder="Titles, summaries, people" />
        <SegmentedChips options={filterOptions} value={filter} onChange={setFilter} />
      </View>
      <ScrollView contentContainerStyle={paneStyles.list}>
        {!searching ? (
          <>
            <View style={styles.folderHead}>
              <GroupLabel>Folders</GroupLabel>
              <Pressable accessibilityRole="button" accessibilityLabel="Manage folders" hitSlop={8} onPress={() => open("/folders")} style={styles.manage}>
                <DesktopIcon name="plus" size={14} color={colors.faint} />
              </Pressable>
            </View>
            {folders.map((folder) => {
              const href = `/folder/${folder.id}`;
              const selected = pathname === href;
              return (
                <Pressable
                  key={folder.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${folder.name}, ${folder.conversationCount} memories`}
                  accessibilityState={{ selected }}
                  onPress={() => open(href)}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.folder, (hovered || selected) && { backgroundColor: colors.surfaceMuted }]}
                >
                  <DesktopIcon name="folder" size={16} color={selected ? colors.accent : colors.muted} />
                  <Text numberOfLines={1} style={[styles.folderName, { color: colors.ink }]}>{folder.name}</Text>
                  <Text style={[styles.folderCount, { color: colors.faint }]}>{folder.conversationCount}</Text>
                </Pressable>
              );
            })}
            {!folders.length ? <Text style={[styles.hint, { color: colors.faint }]}>No folders yet</Text> : null}
          </>
        ) : null}
        {items == null ? (
          <View style={styles.skeleton}><MemoryListSkeleton rows={4} /></View>
        ) : groups.length ? (
          groups.map((group) => (
            <View key={group.title}>
              <GroupLabel>{group.title}</GroupLabel>
              {group.items.map((item) => (
                <ConversationRow
                  key={item.id}
                  item={item}
                  compact
                  selected={pathname === `/conversation/${item.id}`}
                  showDate={group.title !== "Today" && group.title !== "Yesterday"}
                  onPress={() => open(`/conversation/${item.id}`)}
                />
              ))}
            </View>
          ))
        ) : (
          <View style={paneStyles.empty}>
            <Text style={[paneStyles.emptyTitle, { color: colors.ink }]}>{searching ? "No matching memories" : "No memories yet"}</Text>
            <Text style={[paneStyles.emptyBody, { color: colors.muted }]}>
              {searching
                ? `Try other words, or press ${formatKeys(shortcut("ask").keys)} to ask about what was said.`
                : `Press Record (${formatKeys(shortcut("record").keys)}) to capture your first conversation.`}
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  refresh: { width: 30, height: 30, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  note: { fontSize: 11, marginTop: -6 },
  folderHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingRight: 8 },
  manage: { marginBottom: 4 },
  folder: { height: 34, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12 },
  folderName: { flex: 1, fontSize: 13 },
  folderCount: { fontSize: 11 },
  hint: { fontSize: 12, paddingHorizontal: 12, paddingVertical: 6 },
  skeleton: { paddingHorizontal: 8, marginTop: 12 },
});
