import { useLocalSearchParams, usePathname, useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useAppTheme } from "../../theme";
import { AskChatList } from "../AskChatList";
import { Text } from "../Text";
import { DesktopIcon } from "./icons";
import { PaneHeader, paneStyles } from "./paneShared";

/** Desktop middle pane for Ask: "New chat" and the chat history (stored on this device). */
export function AskChatsPane() {
  const router = useRouter();
  const pathname = usePathname();
  const { colors } = useAppTheme();
  const { chat } = useLocalSearchParams<{ chat?: string }>();
  const onAsk = pathname === "/ask";

  const open = (id: string | undefined) => {
    if (onAsk) router.setParams({ chat: id });
    else router.navigate((id ? { pathname: "/ask", params: { chat: id } } : "/ask") as never);
  };

  return (
    <View style={[paneStyles.pane, styles.pane, { backgroundColor: colors.surface, borderRightColor: colors.line }]}>
      <View style={paneStyles.top}>
        <PaneHeader title="Chats" />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New chat"
          onPress={() => open(undefined)}
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.newChat, { backgroundColor: hovered ? colors.muted : colors.ink }]}
        >
          <DesktopIcon name="plus" size={15} color={colors.background} />
          <Text style={[styles.newChatText, { color: colors.background }]}>New chat</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={paneStyles.list}>
        <AskChatList compact activeId={chat ? String(chat) : null} onOpen={(id) => open(id)} />
      </ScrollView>
      <Text style={[styles.note, { color: colors.faint, borderTopColor: colors.line }]}>Chats are saved only on this device.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pane: { width: 280 },
  newChat: { height: 36, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  newChatText: { fontSize: 13, fontWeight: "600" },
  note: { fontSize: 10, paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1 },
});
