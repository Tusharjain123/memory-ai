import { usePathname } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { listPeople, type PersonMemory } from "../../db/insights";
import { pastelFor, useAppTheme } from "../../theme";
import { relativeDate } from "../../utils/format";
import { Text } from "../Text";
import { PaneHeader, PaneSearch, paneStyles, useOpenDetail } from "./paneShared";

/** Desktop middle pane for People: everyone you've talked to, most recent first. */
export function PeoplePane() {
  const { colors, isDark } = useAppTheme();
  const pathname = usePathname();
  const open = useOpenDetail();
  const [people, setPeople] = useState<PersonMemory[] | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => { void listPeople().then(setPeople).catch(() => setPeople([])); }, [pathname]);

  const shown = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean || !people) return people ?? [];
    return people.filter((person) => [person.name, ...person.topics].some((value) => value.toLowerCase().includes(clean)));
  }, [people, query]);

  return (
    <View style={[paneStyles.pane, { backgroundColor: colors.surface, borderRightColor: colors.line }]}>
      <View style={paneStyles.top}>
        <PaneHeader title="People" count={people?.length} />
        <PaneSearch label="Search people" value={query} onChange={setQuery} placeholder="Names, topics" />
      </View>
      <ScrollView contentContainerStyle={[paneStyles.list, styles.list]}>
        {shown.map((person) => {
          const href = `/person/${person.id}`;
          const selected = pathname === href || pathname.startsWith(`${href}/`);
          const tint = pastelFor(person.id, isDark);
          return (
            <Pressable
              key={person.id}
              accessibilityRole="button"
              accessibilityLabel={`Open ${person.name}`}
              accessibilityState={{ selected }}
              onPress={() => open(href)}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.row, (hovered || selected) && { backgroundColor: colors.surfaceMuted }]}
            >
              {selected ? <View style={[styles.thread, { backgroundColor: colors.accent }]} /> : null}
              <View style={[styles.avatar, { backgroundColor: tint.soft }]}>
                <Text style={[styles.initial, { color: tint.ink }]}>{person.name.slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={styles.copy}>
                <Text numberOfLines={1} style={[styles.name, { color: colors.ink }]}>{person.name}</Text>
                <Text numberOfLines={1} style={[styles.meta, { color: colors.muted }]}>
                  {person.conversationCount} conversation{person.conversationCount === 1 ? "" : "s"} · {relativeDate(person.lastInteractionAt)}
                </Text>
              </View>
            </Pressable>
          );
        })}
        {people && !shown.length ? (
          <View style={paneStyles.empty}>
            <Text style={[paneStyles.emptyTitle, { color: colors.ink }]}>{query.trim() ? "Nobody matches" : "No people yet"}</Text>
            <Text style={[paneStyles.emptyBody, { color: colors.muted }]}>
              {query.trim() ? "Try another name or topic." : "Name the voices in a memory and they'll show up here."}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: 8 },
  row: { minHeight: 56, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, overflow: "hidden" },
  thread: { position: "absolute", left: 0, top: 12, bottom: 12, width: 2, borderRadius: 1 },
  avatar: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  initial: { fontSize: 13, fontWeight: "600" },
  copy: { flex: 1 },
  name: { fontSize: 13, fontWeight: "500" },
  meta: { fontSize: 11, marginTop: 1 },
});
