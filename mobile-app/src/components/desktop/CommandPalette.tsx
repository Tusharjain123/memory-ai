import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View, type TextInput as RNTextInput } from "react-native";
import { listConversations, type ConversationListItem } from "../../db/conversations";
import { listFolders, type Folder } from "../../db/folders";
import { listPeople, type PersonMemory } from "../../db/insights";
import { useThemeStore } from "../../store/useThemeStore";
import { shadows, useAppTheme } from "../../theme";
import { formatDuration, relativeDate } from "../../utils/format";
import { filterConversations } from "../../utils/grouping";
import { Text, TextInput } from "../Text";
import { runAction, SIDEBAR_WIDTH, useDesktopUi } from "./desktopUi";
import { DesktopIcon, type DesktopIconName } from "./icons";
import { formatKeys, shortcut, type ShortcutId } from "./shortcuts";

type Row = {
  id: string;
  group: string;
  icon: DesktopIconName;
  title: string;
  detail?: string | undefined;
  hint?: string | undefined;
  run: () => void;
};

const PER_GROUP = 6;
const ROW_HEIGHT = 44;
const HEADER_HEIGHT = 28;

/**
 * ⌘K / Ctrl+K (and the system-wide quick-search key): search memories,
 * people and folders, jump to any page or run an action. Free text can always
 * be sent to Ask. Everything it searches is local, so results are instant.
 */
export function CommandPalette() {
  const open = useDesktopUi((state) => state.palette);
  const setPalette = useDesktopUi((state) => state.setPalette);
  if (!open) return null;
  return <Palette onClose={() => setPalette(false)} />;
}

function Palette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { colors, isDark } = useAppTheme();
  const setTheme = useThemeStore((state) => state.setPreference);
  const setHelp = useDesktopUi((state) => state.setHelp);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [memories, setMemories] = useState<ConversationListItem[]>([]);
  const [people, setPeople] = useState<PersonMemory[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const input = useRef<RNTextInput>(null);
  const scroll = useRef<ScrollView>(null);

  useEffect(() => {
    void Promise.all([
      listConversations().then(setMemories),
      listPeople().then(setPeople),
      listFolders().then(setFolders),
    ]).catch(() => undefined);
    // The Modal mounts a frame later; focus once it's there.
    const timer = setTimeout(() => input.current?.focus(), 30);
    return () => clearTimeout(timer);
  }, []);

  const go = (href: string) => () => { onClose(); router.navigate(href as never); };
  const key = (id: ShortcutId) => formatKeys(shortcut(id).keys);

  const rows = useMemo<Row[]>(() => {
    const q = query.trim().toLowerCase();
    const has = (...values: Array<string | null | undefined>) => !q || values.some((value) => value?.toLowerCase().includes(q));

    const memoryRows: Row[] = (q ? filterConversations(memories, { query: q, filter: "all" }) : memories)
      .slice(0, q ? PER_GROUP : 4)
      .map((item) => ({
        id: `m:${item.id}`,
        group: q ? "Memories" : "Recent memories",
        icon: "memories",
        title: item.title,
        detail: [relativeDate(item.createdAt), formatDuration(item.durationMs)].filter(Boolean).join(" · "),
        run: go(`/conversation/${item.id}`),
      }));
    const peopleRows: Row[] = q
      ? people.filter((person) => has(person.name, ...person.topics)).slice(0, PER_GROUP).map((person) => ({
          id: `p:${person.id}`,
          group: "People",
          icon: "people",
          title: person.name,
          detail: `${person.conversationCount} conversation${person.conversationCount === 1 ? "" : "s"}`,
          run: go(`/person/${person.id}`),
        }))
      : [];
    const folderRows: Row[] = q
      ? folders.filter((folder) => has(folder.name)).slice(0, PER_GROUP).map((folder) => ({
          id: `f:${folder.id}`,
          group: "Folders",
          icon: "folder",
          title: folder.name,
          detail: `${folder.conversationCount} memor${folder.conversationCount === 1 ? "y" : "ies"}`,
          run: go(`/folder/${folder.id}`),
        }))
      : [];
    const actions: Row[] = [
      { id: "a:record", group: "Actions", icon: "record", title: "Record", hint: key("record"), run: go("/record") },
      { id: "a:ask", group: "Actions", icon: "ask", title: "Ask a question", hint: key("ask"), run: go("/ask") },
      { id: "a:bot", group: "Actions", icon: "people", title: "Send bot to a meeting", detail: "Paste a Meet link", hint: key("sendBot"), run: () => useDesktopUi.getState().setBot(true) },
      { id: "a:newchat", group: "Actions", icon: "plus", title: "New Ask chat", detail: "Start fresh", run: go("/ask") },
      { id: "a:today", group: "Go to", icon: "today", title: "Today", hint: key("today"), run: go("/") },
      { id: "a:people", group: "Go to", icon: "people", title: "People", hint: key("people"), run: go("/people") },
      { id: "a:memories", group: "Go to", icon: "memories", title: "Memories", hint: key("memories"), run: go("/memories") },
      { id: "a:review", group: "Go to", icon: "review", title: "Review", hint: key("review"), run: go("/review") },
      { id: "a:settings", group: "Go to", icon: "settings", title: "Settings", hint: key("settings"), run: go("/account") },
      { id: "a:wallet", group: "Go to", icon: "plus", title: "Wallet and top up", detail: "Tokens", run: go("/wallet") },
      { id: "a:cloud", group: "Go to", icon: "cloud", title: "Cloud sync and account", run: go("/cloud") },
      { id: "a:agents", group: "Go to", icon: "cloud", title: "Connected agents", detail: "Claude, Cursor and other MCP clients", run: go("/agents") },
      { id: "a:refresh", group: "Actions", icon: "refresh", title: "Refresh memories", detail: "Sync now", hint: key("refresh"), run: () => { onClose(); if (!runAction("refresh")) router.navigate("/memories" as never); } },
      { id: "a:theme", group: "Actions", icon: "settings", title: isDark ? "Switch to light theme" : "Switch to dark theme", hint: key("theme"), run: () => { onClose(); void setTheme(isDark ? "light" : "dark"); } },
      { id: "a:bug", group: "Actions", icon: "bug", title: "Report a problem", detail: "Help and feedback", hint: key("feedback"), run: () => { onClose(); router.navigate({ pathname: "/feedback", params: { category: "bug" } } as never); } },
      { id: "a:idea", group: "Actions", icon: "idea", title: "Suggest an idea", detail: "Help and feedback", run: () => { onClose(); router.navigate({ pathname: "/feedback", params: { category: "suggestion" } } as never); } },
      { id: "a:contact", group: "Actions", icon: "chat", title: "Contact the team", detail: "Questions, billing, support", run: () => { onClose(); router.navigate({ pathname: "/feedback", params: { category: "other" } } as never); } },
      { id: "a:help", group: "Actions", icon: "settings", title: "Keyboard shortcuts", hint: key("help"), run: () => setHelp(true) },
    ].filter((row) => has(row.title, row.detail, row.group)) as Row[];
    // Keep each group together (Actions, then Go to) so headers don't repeat.
    const byGroup = (rows: Row[]) => [...rows].sort((a, b) => (a.group === "Actions" ? 0 : 1) - (b.group === "Actions" ? 0 : 1));
    const visibleActions = byGroup(q ? actions.slice(0, PER_GROUP) : actions.filter((row) => ["a:record", "a:ask", "a:review", "a:help"].includes(row.id)));

    const ask: Row[] = q
      ? [{
          id: "ask",
          group: "Ask",
          icon: "ask",
          title: `Ask Reweave: “${query.trim()}”`,
          detail: "Answers come from your memories",
          hint: "↩",
          run: () => {
            onClose();
            router.navigate({ pathname: "/search", params: { question: query.trim(), autoSubmit: "1" } } as never);
          },
        }]
      : [];
    return [...memoryRows, ...peopleRows, ...folderRows, ...visibleActions, ...ask];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, memories, people, folders, isDark]);

  // Keep the selection valid and visible as results change.
  useEffect(() => { setSelected(0); }, [query]);
  useEffect(() => {
    let y = 0;
    let lastGroup = "";
    for (let index = 0; index < rows.length && index <= selected; index += 1) {
      if (rows[index]!.group !== lastGroup) { y += HEADER_HEIGHT; lastGroup = rows[index]!.group; }
      if (index < selected) y += ROW_HEIGHT;
    }
    scroll.current?.scrollTo({ y: Math.max(0, y - ROW_HEIGHT * 2), animated: false });
  }, [selected, rows]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
      if (event.key === "ArrowDown") { event.preventDefault(); setSelected((index) => Math.min(rows.length - 1, index + 1)); return; }
      if (event.key === "ArrowUp") { event.preventDefault(); setSelected((index) => Math.max(0, index - 1)); return; }
      if (event.key === "Enter") {
        event.preventDefault();
        // With text typed and nothing better picked, Enter asks.
        const row = rows[selected] ?? rows[rows.length - 1];
        row?.run();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [rows, selected, onClose]);

  let lastGroup = "";
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close search" style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <View pointerEvents="box-none" style={styles.position}>
        <View accessibilityViewIsModal style={[styles.card, shadows.floating, { backgroundColor: colors.surfaceElevated, borderColor: colors.line }]}>
          <View style={[styles.searchRow, { borderBottomColor: colors.line }]}>
            <DesktopIcon name="search" size={18} color={colors.faint} />
            <TextInput
              ref={input}
              accessibilityLabel="Search memories, people and commands"
              value={query}
              onChangeText={setQuery}
              placeholder="Search memories, people, commands… or ask a question"
              placeholderTextColor={colors.faint}
              style={[styles.input, { color: colors.ink }]}
            />
            <Text style={[styles.esc, { color: colors.faint, borderColor: colors.line }]}>Esc</Text>
          </View>
          <ScrollView ref={scroll} style={styles.results} keyboardShouldPersistTaps="handled">
            {rows.map((row, index) => {
              const header = row.group !== lastGroup ? row.group : null;
              lastGroup = row.group;
              const active = index === selected;
              return (
                <View key={row.id}>
                  {header ? <Text style={[styles.group, { color: colors.faint }]}>{header}</Text> : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={[row.title, row.detail].filter(Boolean).join(", ")}
                    accessibilityState={{ selected: active }}
                    onPress={row.run}
                    onHoverIn={() => setSelected(index)}
                    style={[styles.row, active && { backgroundColor: colors.surfaceMuted }]}
                  >
                    {active ? <View style={[styles.thread, { backgroundColor: colors.accent }]} /> : null}
                    <DesktopIcon name={row.icon} size={16} color={active ? colors.accent : colors.muted} />
                    <Text numberOfLines={1} style={[styles.title, { color: colors.ink }]}>{row.title}</Text>
                    {row.detail ? <Text numberOfLines={1} style={[styles.detail, { color: colors.faint }]}>{row.detail}</Text> : null}
                    {row.hint ? <Text style={[styles.hint, { color: colors.faint, borderColor: colors.line }]}>{row.hint}</Text> : null}
                  </Pressable>
                </View>
              );
            })}
            {!rows.length ? <Text style={[styles.empty, { color: colors.muted }]}>Nothing matches.</Text> : null}
          </ScrollView>
          <View style={[styles.footer, { borderTopColor: colors.line }]}>
            <Text style={[styles.footerText, { color: colors.faint }]}>↑↓ move   ↩ open   Esc close</Text>
            <Text style={[styles.footerText, { color: colors.faint }]}>{key("help")} all shortcuts</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  position: { ...StyleSheet.absoluteFillObject, alignItems: "center", paddingTop: "12%", paddingHorizontal: 24, paddingLeft: SIDEBAR_WIDTH + 24 },
  card: { width: "100%", maxWidth: 580, borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  searchRow: { height: 54, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, borderBottomWidth: 1 },
  input: { flex: 1, height: 52, fontSize: 15, outlineStyle: "none" } as never,
  esc: { fontSize: 10, borderWidth: 1, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
  results: { maxHeight: 400, paddingHorizontal: 8, paddingBottom: 8 },
  group: { height: HEADER_HEIGHT, fontSize: 11, paddingHorizontal: 10, paddingTop: 10 },
  row: { height: ROW_HEIGHT, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, overflow: "hidden" },
  thread: { position: "absolute", left: 0, top: 12, bottom: 12, width: 2, borderRadius: 1 },
  title: { flexShrink: 1, fontSize: 13, fontWeight: "500" },
  detail: { flex: 1, fontSize: 11 },
  hint: { marginLeft: "auto", fontSize: 10, borderWidth: 1, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
  empty: { fontSize: 13, padding: 16 },
  footer: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, paddingHorizontal: 16, paddingVertical: 8 },
  footerText: { fontSize: 10 },
});
