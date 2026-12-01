import { appAlert } from "../../src/components/ConfirmDialog";
import { FolderNameInput } from "../../src/components/FolderNameInput";
import { AddMemoriesSheet } from "../../src/components/AddMemoriesSheet";
import { Ionicons } from "@expo/vector-icons";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../../src/components/Text";
import {
  deleteFolder,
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

  function openOptions(target: Folder): void {
    appAlert(target.name, undefined, [
      { text: "Rename folder", onPress: () => setRenaming(true) },
      { text: "Delete folder", style: "destructive", onPress: () => confirmDelete(target) },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  function confirmDelete(target: Folder): void {
    appAlert(
      `Delete “${target.name}”?`,
      "The folder is removed. The memories inside it stay where they are.",
      [
        { text: "Keep folder", style: "cancel" },
        {
          text: "Delete folder",
          style: "destructive",
          onPress: () => {
            void deleteFolder(target.id).then(() => {
              if (router.canGoBack()) router.back();
              else router.replace("/folders" as never);
            });
          },
        },
      ],
    );
  }

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: "Folder" }} />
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
        <View style={[styles.header, { backgroundColor: colors.surface, borderColor: colors.line }, !isDark && shadows.card]}>
          <View style={[styles.folderIcon, { backgroundColor: colors.accentSoft }]}>
            <Ionicons name="folder-outline" size={24} color={colors.accent} />
          </View>
          <View style={styles.copy}>
            <Text numberOfLines={2} style={[styles.folderName, { color: colors.ink }]}>{folder.name}</Text>
            <Text style={[styles.count, { color: colors.muted }]}>
              {items.length} {items.length === 1 ? "memory" : "memories"}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Options for folder ${folder.name}`}
            hitSlop={8}
            onPress={() => openOptions(folder)}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.moreButton,
              { borderColor: colors.line },
              (pressed || hovered) && { backgroundColor: colors.surfaceMuted },
            ]}
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={colors.ink} />
          </Pressable>
        </View>
      ) : null}
      {folder === null ? (
        <Text style={[styles.empty, { color: colors.muted }]}>This folder was deleted.</Text>
      ) : items.length === 0 && folder ? (
        <View style={styles.emptyBox}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceMuted }]}>
            <Ionicons name="albums-outline" size={28} color={colors.muted} />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.ink }]}>Nothing in “{folder.name}” yet</Text>
          <Text style={[styles.empty, { color: colors.muted }]}>
            Pick the conversations that belong here. A memory can be in more than one folder.
          </Text>
          <AddButton onPress={() => setAdding(true)} />
        </View>
      ) : folder ? (
        <AddButton onPress={() => setAdding(true)} />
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
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, borderWidth: 1, borderRadius: radii.lg, padding: spacing.md },
  folderIcon: { width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  folderName: { fontSize: typeScale.title3, fontWeight: "800" },
  count: { fontSize: 13, marginTop: 2 },
  moreButton: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  addButton: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: radii.md, minHeight: 50, marginTop: spacing.xs },
  addText: { fontSize: typeScale.body, fontWeight: "800" },
  emptyBox: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xl, paddingHorizontal: spacing.md },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", marginBottom: spacing.xs },
  emptyTitle: { fontSize: typeScale.bodyLarge, fontWeight: "800", textAlign: "center" },
  empty: { fontSize: typeScale.body, lineHeight: 21, textAlign: "center", maxWidth: 300 },
  card: { borderWidth: 1, borderRadius: radii.lg, flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md },
  copy: { flex: 1 },
  title: { fontSize: typeScale.bodyLarge, fontWeight: "800" },
  summary: { fontSize: typeScale.caption, lineHeight: 18, marginTop: 3 },
  meta: { fontSize: 11, marginTop: 6 },
});

function AddButton({ onPress }: { onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.addButton,
        { backgroundColor: colors.accent },
        (pressed || hovered) && { opacity: 0.88 },
      ]}
    >
      <Ionicons name="add" size={18} color={colors.onAccent} />
      <Text style={[styles.addText, { color: colors.onAccent }]}>Add memories</Text>
    </Pressable>
  );
}
