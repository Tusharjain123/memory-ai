import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text, TextInput } from "./Text";
import { listConversations, type ConversationListItem } from "../db/conversations";
import { listFolders, type Folder } from "../db/folders";
import { suggestPeople, type KnownPerson } from "../db/people";
import type { AskScope } from "../search/knowledgeSearch";
import { relativeDate } from "../utils/format";
import { radii, spacing, typeScale, useAppTheme } from "../theme";
import { BottomSheet } from "./BottomSheet";

type PickerKind = "person" | "meeting" | "folder";

const ADD_LABEL: Record<PickerKind, string> = { person: "Person", meeting: "Meeting", folder: "Folder" };

/**
 * Optional Ask filters: tag people, meetings and/or folders. Several tags of
 * one kind mean "any of them"; meetings and folders both pick which memories,
 * and a person on top of that means "both".
 */
export function AskScopeBar({
  scope,
  onChange,
  disabled = false,
}: {
  scope: AskScope;
  onChange: (scope: AskScope) => void;
  disabled?: boolean;
}) {
  const { colors } = useAppTheme();
  const [picker, setPicker] = useState<PickerKind | null>(null);

  const remove = (kind: PickerKind, id: string) => onChange(
    kind === "person" ? { ...scope, people: scope.people.filter((item) => item.id !== id) }
      : kind === "meeting" ? { ...scope, meetings: scope.meetings.filter((item) => item.id !== id) }
        : { ...scope, folders: (scope.folders ?? []).filter((item) => item.id !== id) },
  );

  return (
    <>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {scope.people.map((person) => (
          <ScopeChip
            key={`p:${person.id}`}
            icon="person-outline"
            label={person.name}
            onRemove={disabled ? undefined : () => remove("person", person.id)}
          />
        ))}
        {scope.meetings.map((meeting) => (
          <ScopeChip
            key={`m:${meeting.id}`}
            icon="calendar-outline"
            label={meeting.title}
            onRemove={disabled ? undefined : () => remove("meeting", meeting.id)}
          />
        ))}
        {(scope.folders ?? []).map((folder) => (
          <ScopeChip
            key={`f:${folder.id}`}
            icon="folder-outline"
            label={folder.name}
            onRemove={disabled ? undefined : () => remove("folder", folder.id)}
          />
        ))}
        {(["person", "meeting", "folder"] as const).map((kind) => (
          <Pressable
            key={kind}
            accessibilityRole="button"
            accessibilityLabel={`Tag a ${kind}`}
            disabled={disabled}
            onPress={() => setPicker(kind)}
            style={({ pressed }) => [
              styles.add,
              { borderColor: colors.line },
              pressed && { opacity: 0.6 },
              disabled && { opacity: 0.4 },
            ]}
          >
            <Ionicons name="add-outline" size={15} color={colors.muted} />
            <Text style={[styles.addText, { color: colors.muted }]}>{ADD_LABEL[kind]}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScopePickerSheet
        kind={picker}
        scope={scope}
        onClose={() => setPicker(null)}
        onPick={(next) => {
          onChange(next);
          setPicker(null);
        }}
      />
    </>
  );
}

function ScopeChip({
  icon,
  label,
  onRemove,
}: {
  icon: "person-outline" | "calendar-outline" | "folder-outline";
  label: string;
  onRemove?: (() => void) | undefined;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.chip, { backgroundColor: colors.accentSoft }]}>
      <Ionicons name={icon} size={13} color={colors.accentPressed} />
      <Text numberOfLines={1} style={[styles.chipText, { color: colors.accentPressed }]}>{label}</Text>
      {onRemove ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${label}`} hitSlop={10} onPress={onRemove}>
          <Ionicons name="close-outline" size={15} color={colors.accentPressed} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Read-only scope shown under a saved question. */
export function AskScopeSummary({ scope }: { scope: AskScope | undefined }) {
  const { colors } = useAppTheme();
  if (!scope || (!scope.people.length && !scope.meetings.length && !scope.folders?.length)) return null;
  const labels = [
    ...scope.people.map((item) => item.name),
    ...scope.meetings.map((item) => item.title),
    ...(scope.folders ?? []).map((item) => `${item.name} folder`),
  ];
  return (
    <View accessibilityLabel={`Asked about ${labels.join(", ")}`} style={styles.summary}>
      <Ionicons name="pricetag-outline" size={12} color={colors.faint} />
      <Text numberOfLines={1} style={[styles.summaryText, { color: colors.faint }]}>{labels.join(" · ")}</Text>
    </View>
  );
}

function ScopePickerSheet({
  kind,
  scope,
  onClose,
  onPick,
}: {
  kind: PickerKind | null;
  scope: AskScope;
  onClose: () => void;
  onPick: (scope: AskScope) => void;
}) {
  const { colors } = useAppTheme();
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<KnownPerson[] | null>(null);
  const [meetings, setMeetings] = useState<ConversationListItem[] | null>(null);
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!kind) {
      setQuery("");
      return;
    }
    setError(null);
    if (kind === "meeting" && meetings === null) {
      listConversations().then(setMeetings, () => setError("Couldn’t load meetings"));
    }
    // Folders change often (new ones, new memories filed): reload each time the picker opens.
    if (kind === "folder") listFolders().then(setFolders, () => setError("Couldn’t load folders"));
  }, [kind, meetings]);

  useEffect(() => {
    if (kind !== "person") return;
    let active = true;
    suggestPeople(query, undefined, 40).then(
      (rows) => { if (active) setPeople(rows); },
      () => { if (active) setError("Couldn’t load people"); },
    );
    return () => { active = false; };
  }, [kind, query]);

  const selectedPeople = new Set(scope.people.map((item) => item.id));
  const selectedMeetings = new Set(scope.meetings.map((item) => item.id));
  const needle = query.trim().toLocaleLowerCase();
  const meetingRows = (meetings ?? [])
    .filter((item) => !needle
      || item.title.toLocaleLowerCase().includes(needle)
      || item.people.some((name) => name.toLocaleLowerCase().includes(needle)))
    .slice(0, 40);
  const selectedFolders = new Set((scope.folders ?? []).map((item) => item.id));
  const folderRows = (folders ?? []).filter((item) => !needle || item.name.toLocaleLowerCase().includes(needle));
  const loading = kind === "person" ? people === null : kind === "folder" ? folders === null : meetings === null;
  const empty = kind === "person" ? !people?.length : kind === "folder" ? !folderRows.length : !meetingRows.length;

  return (
    <BottomSheet
      visible={kind !== null}
      onClose={onClose}
      maxHeightRatio={0.8}
      header={
        <View style={styles.sheetHeader}>
          <Text accessibilityRole="header" style={[styles.sheetTitle, { color: colors.ink }]}>
            {kind === "meeting" ? "Ask about a meeting" : kind === "folder" ? "Ask about a folder" : "Ask about a person"}
          </Text>
          <View style={[styles.searchBox, { backgroundColor: colors.surfaceMuted }]}>
            <Ionicons name="search-outline" size={16} color={colors.faint} />
            <TextInput
              accessibilityLabel={kind === "meeting" ? "Search meetings" : kind === "folder" ? "Search folders" : "Search people"}
              value={query}
              onChangeText={setQuery}
              placeholder={kind === "meeting" ? "Meeting title or person" : kind === "folder" ? "Folder name" : "Name"}
              placeholderTextColor={colors.faint}
              style={[styles.searchInput, { color: colors.ink }]}
              autoCorrect={false}
            />
          </View>
        </View>
      }
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
        {error ? (
          <Text style={[styles.emptyText, { color: colors.danger }]}>{error}</Text>
        ) : loading ? (
          <Text style={[styles.emptyText, { color: colors.muted }]}>Loading…</Text>
        ) : empty ? (
          <Text style={[styles.emptyText, { color: colors.muted }]}>
            {kind === "person"
              ? needle ? "No one by that name yet." : "Name people in your recordings to tag them here."
              : kind === "folder"
                ? needle ? "No folders match." : "No folders yet. Create one in Memories to group recordings."
                : needle ? "No meetings match." : "No meetings yet."}
          </Text>
        ) : kind === "person" ? (
          people!.map((person) => {
            const selected = selectedPeople.has(person.id);
            return (
              <PickerRow
                key={person.id}
                icon="person-outline"
                title={person.name}
                subtitle={[
                  person.relationship,
                  person.conversationCount
                    ? `${person.conversationCount} conversation${person.conversationCount === 1 ? "" : "s"}`
                    : "Mentioned in conversations",
                  person.lastInteractionAt ? relativeDate(person.lastInteractionAt) : "",
                ].filter(Boolean).join(" · ")}
                selected={selected}
                onPress={() => onPick({
                  ...scope,
                  people: selected
                    ? scope.people.filter((item) => item.id !== person.id)
                    : [...scope.people, { id: person.id, name: person.name }],
                })}
              />
            );
          })
        ) : kind === "folder" ? (
          folderRows.map((folder) => {
            const selected = selectedFolders.has(folder.id);
            return (
              <PickerRow
                key={folder.id}
                icon="folder-outline"
                title={folder.name}
                subtitle={`${folder.conversationCount} memor${folder.conversationCount === 1 ? "y" : "ies"}`}
                selected={selected}
                onPress={() => onPick({
                  ...scope,
                  folders: selected
                    ? (scope.folders ?? []).filter((item) => item.id !== folder.id)
                    : [...(scope.folders ?? []), { id: folder.id, name: folder.name }],
                })}
              />
            );
          })
        ) : (
          meetingRows.map((meeting) => {
            const selected = selectedMeetings.has(meeting.id);
            return (
              <PickerRow
                key={meeting.id}
                icon={meeting.source === "google_meet" ? "videocam-outline" : "mic-outline"}
                title={meeting.title}
                subtitle={[relativeDate(meeting.createdAt), meeting.people.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}
                selected={selected}
                onPress={() => onPick({
                  ...scope,
                  meetings: selected
                    ? scope.meetings.filter((item) => item.id !== meeting.id)
                    : [...scope.meetings, { id: meeting.id, title: meeting.title }],
                })}
              />
            );
          })
        )}
      </ScrollView>
    </BottomSheet>
  );
}

function PickerRow({
  icon,
  title,
  subtitle,
  selected,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.pickerRow, { borderBottomColor: colors.line }, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={20} color={colors.sage} />
      <View style={styles.pickerCopy}>
        <Text numberOfLines={1} style={[styles.pickerTitle, { color: colors.ink }]}>{title}</Text>
        {subtitle ? <Text numberOfLines={1} style={[styles.pickerSubtitle, { color: colors.muted }]}>{subtitle}</Text> : null}
      </View>
      <Ionicons
        name={selected ? "checkmark-circle-outline" : "add-circle-outline"}
        size={22}
        color={selected ? colors.accent : colors.faint}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: spacing.xs },
  chip: { maxWidth: 220, minHeight: 32, borderRadius: 16, flexDirection: "row", alignItems: "center", gap: 5, paddingLeft: 10, paddingRight: 8 },
  chipText: { flexShrink: 1, fontSize: 13, fontWeight: "700" },
  add: { minHeight: 32, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 10 },
  addText: { fontSize: 13, fontWeight: "700" },
  summary: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4, maxWidth: "88%" },
  summaryText: { fontSize: 12, fontWeight: "600" },
  sheetHeader: { paddingBottom: spacing.sm, gap: spacing.sm },
  sheetTitle: { fontSize: typeScale.title3, fontWeight: "800", paddingRight: 36 },
  searchBox: { minHeight: 44, borderRadius: radii.md, flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.sm },
  searchInput: { flex: 1, fontSize: typeScale.body, paddingVertical: 8 },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  emptyText: { fontSize: 14, lineHeight: 20, paddingVertical: spacing.lg, textAlign: "center" },
  pickerRow: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  pickerCopy: { flex: 1 },
  pickerTitle: { fontSize: typeScale.body, fontWeight: "700" },
  pickerSubtitle: { fontSize: 12, marginTop: 2 },
});
