import { FolderNameInput } from "../../src/components/FolderNameInput";
import { AddMemoriesSheet } from "../../src/components/AddMemoriesSheet";
import { Ionicons } from "@expo/vector-icons";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../../src/components/Text";
import {
  getFolder,
  getFolderIdsForConversation,
  listFolderConversations,
  renameFolder,
  setConversationFolders,
  type Folder,
  type FolderConversation,
} from "../../src/db/folders";
import { formatDuration, relativeDate } from "../../src/utils/format";
import { radii, shadows, spacing, typeScale, useAppTheme } from "../../src/theme";

export default function FolderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors, isDark } = useAppTheme();
  const [folder, setFolder] = useState<Folder | null | undefined>();
  const [items, setItems] = useState<FolderConversation[]>([]);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setFolder(await getFolder(id));
    setItems(await listFolderConversations(id));
  }, [id]);
  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  async function removeFromFolder(conversationId: string): Promise<void> {
    const current = await getFolderIdsForConversation(conversationId);
    await setConversationFolders(conversationId, current.filter((folderId) => folderId !== id));
    await load();
  }

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: folder?.name ?? "Folder" }} />
      {folder && renaming ? (
        <FolderNameInput
          initialValue={folder.name}
          actionLabel="Save"
          autoFocus
          onCancel={() => setRenaming(false)}
          onSubmit={async (name) => {
            await renameFolder(folder.id, name);
            setRenaming(false);
            await load();
          }}
        />
      ) : null}
      {folder && !renaming ? (
        <View style={styles.toolbar}>
          <Text style={[styles.count, { color: colors.muted }]}>
            {items.length} {items.length === 1 ? "memory" : "memories"}
          </Text>
          <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Rename folder ${folder.name}`}
            onPress={() => setRenaming(true)}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.renameButton,
              { borderColor: colors.line },
              (pressed || hovered) && { backgroundColor: colors.surfaceMuted },
            ]}
          >
            <Ionicons name="create-outline" size={15} color={colors.ink} />
            <Text style={[styles.addText, { color: colors.ink }]}>Rename</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setAdding(true)}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.addButton,
              { backgroundColor: colors.accent },
              (pressed || hovered) && { opacity: 0.88 },
            ]}
          >
            <Ionicons name="add" size={16} color={colors.onAccent} />
            <Text style={[styles.addText, { color: colors.onAccent }]}>Add memories</Text>
          </Pressable>
          </View>
        </View>
      ) : null}
      {folder === null ? (
        <Text style={[styles.empty, { color: colors.muted }]}>This folder was deleted.</Text>
      ) : items.length === 0 && folder ? (
        <View style={styles.emptyBox}>
          <Ionicons name="albums-outline" size={32} color={colors.faint} />
          <Text style={[styles.empty, { color: colors.muted }]}>
            No memories here yet. Use “Add memories” to pick them, starting with the ones that aren’t in any folder.
          </Text>
        </View>
      ) : null}
      {items.map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="button"
          onPress={() => router.push(`/conversation/${item.id}`)}
          style={({ pressed }) => [styles.card, { backgroundColor: colors.surface, borderColor: colors.line }, !isDark && shadows.card, pressed && { opacity: 0.7 }]}
        >
          <View style={styles.copy}>
            <Text numberOfLines={1} style={[styles.title, { color: colors.ink }]}>{item.title}</Text>
            <Text numberOfLines={2} style={[styles.summary, { color: colors.muted }]}>{item.summary}</Text>
            <Text style={[styles.meta, { color: colors.faint }]}>{relativeDate(item.createdAt)} · {formatDuration(item.durationMs)}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${item.title} from this folder`}
            hitSlop={10}
            onPress={() => void removeFromFolder(item.id)}
          >
            <Ionicons name="remove-circle-outline" size={22} color={colors.muted} />
          </Pressable>
        </Pressable>
      ))}
      {folder ? (
        <AddMemoriesSheet
          folderId={folder.id}
          folderName={folder.name}
          visible={adding}
          onClose={() => setAdding(false)}
          onAdded={() => void load()}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xxxl },
  toolbar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.xs },
  count: { fontSize: 13 },
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  renameButton: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: 12, minHeight: 36 },
  addButton: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: radii.pill, paddingHorizontal: 14, minHeight: 36 },
  addText: { fontSize: 13, fontWeight: "700" },
  emptyBox: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xxl },
  empty: { fontSize: typeScale.body, lineHeight: 21, textAlign: "center", maxWidth: 300 },
  card: { borderWidth: 1, borderRadius: radii.lg, flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md },
  copy: { flex: 1 },
  title: { fontSize: typeScale.bodyLarge, fontWeight: "800" },
  summary: { fontSize: typeScale.caption, lineHeight: 18, marginTop: 3 },
  meta: { fontSize: 11, marginTop: 6 },
});
