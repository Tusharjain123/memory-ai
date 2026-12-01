import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { getSpeakerSample, suggestPeople, type KnownPerson } from "../../db/people";
import { isDesktop } from "../../platform/desktop";
import { pastelFor, radii, spacing, typeScale, useAppTheme } from "../../theme";
import { relativeDate } from "../../utils/format";
import { Text, TextInput } from "../Text";

/**
 * "Who is Speaker 1?" for an unnamed speaker. What they said comes first (so
 * you can tell who it is), then two explicit choices, each its own short step:
 * link to someone you know (search + your people), or create a new person (a
 * name). Relationship, email etc. come later, on the profile.
 */
export function WhoIsThis({
  personId,
  speakerLabel,
  conversation,
  busy,
  onLink,
  onCreate,
}: {
  personId: string;
  speakerLabel: string;
  conversation: { id: string; title: string } | null;
  busy: boolean;
  onLink: (person: KnownPerson) => void;
  onCreate: (name: string) => void;
}) {
  const { colors, isDark } = useAppTheme();
  const [mode, setMode] = useState<"choose" | "link" | "new">("choose");
  const [query, setQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [people, setPeople] = useState<KnownPerson[] | null>(null);
  const [sample, setSample] = useState<string[]>([]);

  useEffect(() => {
    if (!conversation) return;
    let active = true;
    void getSpeakerSample(conversation.id, speakerLabel).then((lines) => { if (active) setSample(lines); }, () => undefined);
    return () => { active = false; };
  }, [conversation, speakerLabel]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      suggestPeople(query, personId, 8).then((rows) => { if (active) setPeople(rows); }, () => { if (active) setPeople([]); });
    }, query ? 150 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [query, personId]);

  const typed = query.trim();
  const exact = useMemo(
    () => (people ?? []).some((person) => person.name.toLocaleLowerCase() === typed.toLocaleLowerCase()),
    [people, typed],
  );

  const header = (
    <>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>Who is {speakerLabel}?</Text>
      {sample.length ? (
        <View style={[styles.sample, { backgroundColor: colors.background, borderColor: colors.line }]}>
          {conversation?.title ? (
            <Text numberOfLines={1} style={[styles.sampleFrom, { color: colors.faint }]}>In “{conversation.title}”, they said</Text>
          ) : null}
          {sample.map((line, index) => (
            <Text key={index} numberOfLines={2} style={[styles.quote, { color: colors.ink, borderLeftColor: colors.accent }]}>“{line}”</Text>
          ))}
        </View>
      ) : null}
    </>
  );

  if (mode === "new") {
    const name = newName.trim();
    return (
      <View style={styles.wrap}>
        {header}
        <Text style={[styles.section, { color: colors.muted }]}>New person</Text>
        <TextInput
          accessibilityLabel="New person's name"
          value={newName}
          onChangeText={setNewName}
          placeholder="Their name"
          placeholderTextColor={colors.faint}
          autoFocus
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={() => { if (name && !busy) onCreate(name); }}
          style={[styles.nameInput, { color: colors.ink, backgroundColor: colors.surfaceMuted, borderColor: colors.line }]}
        />
        <Text style={[styles.hint, { color: colors.faint }]}>You can add how you know them, email and notes on their profile afterwards.</Text>
        <Pressable
          accessibilityRole="button"
          disabled={!name || busy}
          onPress={() => onCreate(name)}
          style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent, opacity: !name || busy ? 0.5 : pressed ? 0.85 : 1 }]}
        >
          {busy ? <ActivityIndicator color={colors.onAccent} /> : <Text style={[styles.primaryText, { color: colors.onAccent }]}>Save as new person</Text>}
        </Pressable>
        <BackButton onPress={() => setMode("choose")} />
      </View>
    );
  }

  if (mode === "choose") {
    const options: Array<{ key: "link" | "new"; icon: keyof typeof Ionicons.glyphMap; title: string; body: string }> = [
      { key: "link", icon: "link-outline", title: "Link to someone you know", body: `${speakerLabel} is a person already in Reweave` },
      { key: "new", icon: "person-add-outline", title: "Create a new person", body: `Give ${speakerLabel} a name` },
    ];
    return (
      <View style={styles.wrap}>
        {header}
        {options.map((option) => (
          <Pressable
            key={option.key}
            accessibilityRole="button"
            accessibilityLabel={option.title}
            disabled={busy}
            onPress={() => { setNewName(""); setQuery(""); setMode(option.key); }}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.option,
              { borderColor: colors.line, backgroundColor: hovered || pressed ? colors.surfaceMuted : colors.surface },
            ]}
          >
            <View style={[styles.optionIcon, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name={option.icon} size={20} color={colors.accent} />
            </View>
            <View style={styles.rowCopy}>
              <Text style={[styles.optionTitle, { color: colors.ink }]}>{option.title}</Text>
              <Text style={[styles.meta, { color: colors.muted }]}>{option.body}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.faint} />
          </Pressable>
        ))}
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {header}

      <Text style={[styles.section, { color: colors.muted }]}>Link to someone you know</Text>
      <View style={[styles.search, { backgroundColor: colors.surfaceMuted, borderColor: colors.line }]}>
        <Ionicons name="search-outline" size={17} color={colors.faint} />
        <TextInput
          accessibilityLabel="Search your people"
          value={query}
          onChangeText={setQuery}
          placeholder="Search your people"
          placeholderTextColor={colors.faint}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="search"
          style={[styles.searchInput, { color: colors.ink }]}
        />
        {query ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => setQuery("")}>
            <Ionicons name="close-circle" size={17} color={colors.faint} />
          </Pressable>
        ) : null}
      </View>

      {people === null ? (
        <ActivityIndicator color={colors.accent} style={{ marginVertical: spacing.md }} />
      ) : (
        <View style={styles.list}>
          {people.map((person) => {
            const tint = pastelFor(person.id, isDark);
            const initials = person.name.split(/\s+/).map((part) => part[0] ?? "").join("").slice(0, 2).toUpperCase();
            return (
              <Pressable
                key={person.id}
                accessibilityRole="button"
                accessibilityLabel={`${speakerLabel} is ${person.name}`}
                disabled={busy}
                onPress={() => onLink(person)}
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.row,
                  { borderColor: colors.line, backgroundColor: hovered || pressed ? colors.surfaceMuted : colors.surface },
                ]}
              >
                <View style={[styles.avatar, { backgroundColor: tint.soft }]}>
                  <Text style={[styles.avatarText, { color: tint.ink }]}>{initials || "?"}</Text>
                </View>
                <View style={styles.rowCopy}>
                  <Text numberOfLines={1} style={[styles.name, { color: colors.ink }]}>{person.name}</Text>
                  <Text numberOfLines={1} style={[styles.meta, { color: colors.muted }]}>
                    {[
                      person.relationship,
                      person.conversationCount ? `${person.conversationCount} conversation${person.conversationCount === 1 ? "" : "s"}` : null,
                      person.lastInteractionAt ? relativeDate(person.lastInteractionAt) : null,
                    ].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                <Text style={[styles.action, { color: colors.accent }]}>{isDesktop() ? "This is them" : "Link"}</Text>
              </Pressable>
            );
          })}
          {!people.length ? (
            <Text style={[styles.empty, { color: colors.muted }]}>
              {typed ? `No one called “${typed}” yet.` : "No named people yet."}
            </Text>
          ) : null}
          {!exact && (typed || !people.length) ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => { setNewName(typed); setMode("new"); }}
              style={({ pressed }) => [styles.secondary, pressed && { opacity: 0.6 }]}
            >
              <Ionicons name="person-add-outline" size={15} color={colors.accent} />
              <Text style={[styles.secondaryText, { color: colors.accent }]}>
                {typed ? `Create “${typed}” as a new person instead` : "Create a new person instead"}
              </Text>
            </Pressable>
          ) : null}
        </View>
      )}
      <BackButton onPress={() => setMode("choose")} />
    </View>
  );
}

function BackButton({ onPress }: { onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.secondary, pressed && { opacity: 0.6 }]}>
      <Ionicons name="arrow-back" size={15} color={colors.muted} />
      <Text style={[styles.secondaryText, { color: colors.muted }]}>Back</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, marginTop: spacing.md },
  title: { fontSize: typeScale.title3, fontWeight: "800" },
  sample: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, padding: spacing.sm, gap: 6 },
  sampleFrom: { fontSize: 12 },
  quote: { fontSize: 14, lineHeight: 20, fontStyle: "italic", borderLeftWidth: 2, paddingLeft: spacing.xs },
  option: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, paddingHorizontal: spacing.md },
  optionIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  optionTitle: { fontSize: typeScale.body, fontWeight: "800" },
  search: { flexDirection: "row", alignItems: "center", gap: spacing.xs, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, paddingHorizontal: spacing.sm, minHeight: 48 },
  searchInput: { flex: 1, fontSize: typeScale.body, paddingVertical: 10 },
  section: { fontSize: 12, fontWeight: "700", marginTop: spacing.xs },
  list: { gap: spacing.xs },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, paddingHorizontal: spacing.sm },
  avatar: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 13, fontWeight: "800" },
  rowCopy: { flex: 1, minWidth: 0 },
  name: { fontSize: typeScale.body, fontWeight: "700" },
  meta: { fontSize: 12, marginTop: 1 },
  action: { fontSize: 14, fontWeight: "800" },
  empty: { fontSize: 13, paddingVertical: spacing.sm },
  nameInput: { minHeight: 52, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, paddingHorizontal: spacing.md, fontSize: typeScale.bodyLarge },
  hint: { fontSize: 12, lineHeight: 17 },
  primary: { minHeight: 52, borderRadius: radii.md, alignItems: "center", justifyContent: "center", marginTop: spacing.xs },
  primaryText: { fontSize: typeScale.body, fontWeight: "800" },
  secondary: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  secondaryText: { fontSize: 14, fontWeight: "700" },
});
