import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { desktopInvoke } from "../../platform/desktop";
import { shadows, useAppTheme } from "../../theme";
import { Text } from "../Text";
import { SIDEBAR_WIDTH, useDesktopUi } from "./desktopUi";
import { DesktopIcon } from "./icons";
import { formatKeys, isMac, SHORTCUTS, type Shortcut } from "./shortcuts";

type GlobalStatus = { id: string; registered: boolean };
const GROUPS: Shortcut["group"][] = ["System-wide", "Navigate", "Actions"];

/** Mod+/ — every shortcut, written the way this platform writes keys. */
export function ShortcutsSheet() {
  const open = useDesktopUi((state) => state.help);
  const setHelp = useDesktopUi((state) => state.setHelp);
  if (!open) return null;
  return <Sheet onClose={() => setHelp(false)} />;
}

function Sheet({ onClose }: { onClose: () => void }) {
  const { colors } = useAppTheme();
  const [globals, setGlobals] = useState<GlobalStatus[] | null>(null);

  useEffect(() => {
    void desktopInvoke<GlobalStatus[]>("global_shortcuts").then(setGlobals).catch(() => setGlobals(null));
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <View pointerEvents="box-none" style={styles.position}>
        <View accessibilityViewIsModal style={[styles.card, shadows.floating, { backgroundColor: colors.surfaceElevated, borderColor: colors.line }]}>
          <View style={styles.head}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>Keyboard shortcuts</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={onClose}>
              <DesktopIcon name="close" size={16} color={colors.faint} />
            </Pressable>
          </View>
          <Text style={[styles.sub, { color: colors.muted }]}>
            {isMac() ? "⌘ is Command, ⌥ Option, ⇧ Shift." : "Ctrl, Alt and Shift as on your keyboard."}
          </Text>
          <ScrollView style={styles.body}>
            {GROUPS.map((group) => (
              <View key={group} style={styles.group}>
                <Text style={[styles.groupTitle, { color: colors.faint }]}>{group}</Text>
                {SHORTCUTS.filter((item) => item.group === group).map((item) => {
                  const status = item.global ? globals?.find((entry) => entry.id === item.id) : undefined;
                  const unavailable = status?.registered === false;
                  return (
                    <View key={item.id} style={[styles.row, { borderBottomColor: colors.line }]}>
                      <View style={styles.copy}>
                        <Text style={[styles.label, { color: colors.ink }]}>{item.label}</Text>
                        {unavailable ? <Text style={[styles.warn, { color: colors.danger }]}>Unavailable: another app is using these keys</Text> : null}
                      </View>
                      <Text style={[styles.keys, { color: unavailable ? colors.faint : colors.ink, backgroundColor: colors.surfaceMuted, borderColor: colors.line }]}>
                        {formatKeys(item.keys)}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  position: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", padding: 24, paddingLeft: SIDEBAR_WIDTH + 24 },
  card: { width: "100%", maxWidth: 560, maxHeight: "86%", borderWidth: 1, borderRadius: 14, padding: 20, paddingBottom: 8 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 16, fontWeight: "600" },
  sub: { fontSize: 11, marginTop: 4 },
  body: { marginTop: 8 },
  group: { marginTop: 12 },
  groupTitle: { fontSize: 11, marginBottom: 4 },
  row: { minHeight: 38, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 6 },
  copy: { flex: 1 },
  label: { fontSize: 13 },
  warn: { fontSize: 10, marginTop: 2 },
  keys: { fontSize: 12, fontWeight: "600", borderWidth: 1, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, overflow: "hidden" },
});
