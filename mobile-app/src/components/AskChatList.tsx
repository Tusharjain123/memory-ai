import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { deleteAskChat, listAskChats, onAskChatsChanged, type AskChat } from "../db/askTurns";
import { useAppTheme } from "../theme";
import { groupByDay } from "../utils/grouping";
import { BottomSheet } from "./BottomSheet";
import { Text } from "./Text";

/** Ask chats from this device, newest first, grouped by day; kept fresh as chats change. */
export function useAskChats(): AskChat[] | null {
  const [chats, setChats] = useState<AskChat[] | null>(null);
  const load = useCallback(() => { void listAskChats().then(setChats).catch(() => setChats([])); }, []);
  useEffect(() => { load(); return onAskChatsChanged(load); }, [load]);
  return chats;
}

/** The chat history list: used by the desktop side pane and the phone sheet. */
export function AskChatList({ activeId, onOpen, compact = false }: { activeId: string | null; onOpen: (id: string) => void; compact?: boolean }) {
  const { colors } = useAppTheme();
  const chats = useAskChats();
  const [confirm, setConfirm] = useState<string | null>(null);

  if (chats === null) return null;
  if (!chats.length) {
    return (
      <View style={styles.empty}>
        <Text style={[styles.emptyTitle, { color: colors.ink }]}>No chats yet</Text>
        <Text style={[styles.emptyBody, { color: colors.muted }]}>Ask a question and it’s saved here, only on this device.</Text>
      </View>
    );
  }

  // groupByDay works on createdAt; a chat belongs to the day it was last used.
  const groups = groupByDay(chats.map((chat) => ({ ...chat, createdAt: chat.updatedAt })));
  return (
    <View>
      {groups.map((group) => (
        <View key={group.title}>
          <Text style={[styles.group, { color: colors.faint }]}>{group.title}</Text>
          {group.items.map((chat) => {
            const active = chat.id === activeId;
            const confirming = confirm === chat.id;
            return (
              <Pressable
                key={chat.id}
                accessibilityRole="button"
                accessibilityLabel={`${chat.title}, ${chat.turnCount} question${chat.turnCount === 1 ? "" : "s"}`}
                accessibilityState={{ selected: active }}
                onPress={() => onOpen(chat.id)}
                onHoverOut={() => setConfirm(null)}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.row,
                  compact && styles.compactRow,
                  (active || hovered) && { backgroundColor: colors.surfaceMuted },
                ]}
              >
                {active ? <View style={[styles.thread, { backgroundColor: colors.accent }]} /> : null}
                <Ionicons name="chatbubble-ellipses-outline" size={15} color={active ? colors.accent : colors.faint} />
                <View style={styles.copy}>
                  <Text numberOfLines={1} style={[styles.title, { color: colors.ink, fontWeight: active ? "600" : "500" }]}>{chat.title}</Text>
                  <Text style={[styles.meta, { color: colors.faint }]}>{chat.turnCount} question{chat.turnCount === 1 ? "" : "s"}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={confirming ? `Confirm delete ${chat.title}` : `Delete ${chat.title}`}
                  hitSlop={6}
                  onPress={() => {
                    if (!confirming) { setConfirm(chat.id); return; }
                    setConfirm(null);
                    void deleteAskChat(chat.id);
                  }}
                  style={[styles.delete, confirming && { backgroundColor: colors.dangerSoft }]}
                >
                  {confirming
                    ? <Text style={[styles.deleteText, { color: colors.danger }]}>Delete</Text>
                    : <Ionicons name="trash-outline" size={14} color={colors.faint} />}
                </Pressable>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** Phone: chat history in a bottom sheet. */
export function AskChatsSheet({ visible, activeId, onClose, onOpen, onNew }: {
  visible: boolean; activeId: string | null; onClose: () => void; onOpen: (id: string) => void; onNew: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      maxHeightRatio={0.8}
      header={
        <View style={styles.sheetHeader}>
          <Text accessibilityRole="header" style={[styles.sheetTitle, { color: colors.ink }]}>Chats</Text>
          <Pressable accessibilityRole="button" onPress={onNew} style={[styles.newButton, { backgroundColor: colors.ink }]}>
            <Ionicons name="add-outline" size={16} color={colors.background} />
            <Text style={[styles.newText, { color: colors.background }]}>New chat</Text>
          </Pressable>
        </View>
      }
    >
      <ScrollView contentContainerStyle={styles.sheetList}>
        <AskChatList activeId={activeId} onOpen={onOpen} />
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  group: { fontSize: 11, paddingHorizontal: 8, marginTop: 14, marginBottom: 4 },
  row: { minHeight: 52, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, overflow: "hidden" },
  compactRow: { minHeight: 48 },
  thread: { position: "absolute", left: 0, top: 12, bottom: 12, width: 2, borderRadius: 1 },
  copy: { flex: 1 },
  title: { fontSize: 13 },
  meta: { fontSize: 11, marginTop: 1 },
  delete: { minWidth: 26, height: 26, borderRadius: 6, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  deleteText: { fontSize: 11, fontWeight: "600" },
  empty: { paddingHorizontal: 12, paddingVertical: 24, gap: 6 },
  emptyTitle: { fontSize: 13, fontWeight: "600" },
  emptyBody: { fontSize: 12, lineHeight: 18 },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 8 },
  sheetTitle: { fontSize: 20, fontWeight: "700" },
  newButton: { minHeight: 34, borderRadius: 999, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12 },
  newText: { fontSize: 13, fontWeight: "600" },
  sheetList: { paddingHorizontal: 16, paddingBottom: 24 },
});
