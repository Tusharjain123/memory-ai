import { usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { Pressable, StyleSheet, View, type TextInput as RNTextInput } from "react-native";
import { useAppTheme } from "../../theme";
import { Text, TextInput } from "../Text";
import { provideAction } from "./desktopUi";
import { DesktopIcon } from "./icons";
import { formatKeys, shortcut } from "./shortcuts";

/** Detail routes that the list panes open; opening another one replaces it. */
const DETAIL = /^\/(conversation|folder|person|folders)(\/|$)/;

/** Opens a detail route without growing history while you click down the list. */
export function useOpenDetail(): (href: string) => void {
  const router = useRouter();
  const pathname = usePathname();
  return useCallback((href: string) => {
    if (pathname === href) return;
    if (DETAIL.test(pathname)) router.replace(href as never);
    else router.push(href as never);
  }, [pathname, router]);
}

export function PaneHeader({ title, count, action }: { title: string; count?: number | undefined; action?: React.ReactNode }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{title}</Text>
      <View style={styles.headerRight}>
        {count !== undefined ? <Text style={[styles.count, { color: colors.faint }]}>{count}</Text> : null}
        {action}
      </View>
    </View>
  );
}

export function PaneSearch({ value, onChange, placeholder, label }: { value: string; onChange: (value: string) => void; placeholder: string; label: string }) {
  const { colors } = useAppTheme();
  const input = useRef<RNTextInput>(null);
  // Mod+F focuses the list search while this pane is on screen.
  useEffect(() => provideAction("focusSearch", () => input.current?.focus()), []);
  return (
    <View style={[styles.search, { backgroundColor: colors.background, borderColor: colors.line }]}>
      <DesktopIcon name="search" size={15} color={colors.faint} />
      <TextInput
        ref={input}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
        style={[styles.input, { color: colors.ink }]}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => onChange("")}>
          <DesktopIcon name="close" size={14} color={colors.faint} />
        </Pressable>
      ) : <Text style={[styles.kbd, { color: colors.faint }]}>{formatKeys(shortcut("focusSearch").keys)}</Text>}
    </View>
  );
}

export function GroupLabel({ children }: { children: string }) {
  const { colors } = useAppTheme();
  return <Text style={[styles.group, { color: colors.faint }]}>{children}</Text>;
}

export const paneStyles = StyleSheet.create({
  pane: { width: 320, borderRightWidth: 1 },
  top: { paddingHorizontal: 16, paddingTop: 22, gap: 12, paddingBottom: 8 },
  list: { paddingHorizontal: 8, paddingBottom: 24 },
  empty: { paddingHorizontal: 20, paddingVertical: 32, gap: 6 },
  emptyTitle: { fontSize: 13, fontWeight: "600" },
  emptyBody: { fontSize: 12, lineHeight: 18 },
});

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 30 },
  title: { fontSize: 18, fontWeight: "600", letterSpacing: -0.3 },
  count: { fontSize: 12 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  search: { height: 36, borderWidth: 1, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10 },
  input: { flex: 1, height: 34, fontSize: 12, outlineStyle: "none" } as never,
  kbd: { fontSize: 10 },
  group: { fontSize: 11, paddingHorizontal: 8, marginTop: 16, marginBottom: 4 },
});
