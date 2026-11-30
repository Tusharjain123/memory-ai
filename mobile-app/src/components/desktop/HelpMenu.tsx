import { usePathname, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useAppTheme } from "../../theme";
import { Text } from "../Text";
import { useDesktopUi } from "./desktopUi";
import { DesktopIcon, type DesktopIconName } from "./icons";
import { Popover } from "./Popover";
import { formatKeys, shortcut } from "./shortcuts";

type Choice = { icon: DesktopIconName; title: string; detail: string; run: () => void };

/**
 * Sidebar "Help & feedback": one click from anywhere to report a problem,
 * suggest something or reach the team. Each choice opens the feedback form
 * with the right topic already picked.
 */
export function HelpMenu() {
  const router = useRouter();
  const pathname = usePathname();
  const { colors } = useAppTheme();
  const setHelp = useDesktopUi((state) => state.setHelp);
  const [open, setOpen] = useState(false);
  const active = pathname.startsWith("/feedback");

  const go = (category: string) => () => {
    setOpen(false);
    router.navigate({ pathname: "/feedback", params: { category } } as never);
  };
  const choices: Choice[] = [
    { icon: "bug", title: "Report a problem", detail: "Something broke or didn't work", run: go("bug") },
    { icon: "idea", title: "Suggest an idea", detail: "What should Reweave do next?", run: go("suggestion") },
    { icon: "chat", title: "Contact the team", detail: "Questions, billing or anything else", run: go("other") },
    { icon: "keyboard", title: "Keyboard shortcuts", detail: formatKeys(shortcut("help").keys), run: () => { setOpen(false); setHelp(true); } },
  ];

  return (
    <View style={[styles.wrap, open ? styles.raised : null]}>
      {open ? (
        <Popover width={300} title="How can we help?" body="We read every message and reply by email." onClose={() => setOpen(false)}>
          {choices.map((choice) => (
            <Pressable
              key={choice.title}
              accessibilityRole="button"
              accessibilityLabel={`${choice.title}. ${choice.detail}`}
              onPress={choice.run}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.choice, { borderColor: colors.line }, hovered && { backgroundColor: colors.surfaceMuted }]}
            >
              <View style={[styles.choiceIcon, { backgroundColor: colors.accentSoft }]}>
                <DesktopIcon name={choice.icon} size={15} color={colors.accent} />
              </View>
              <View style={styles.copy}>
                <Text style={[styles.choiceTitle, { color: colors.ink }]}>{choice.title}</Text>
                <Text numberOfLines={1} style={[styles.choiceDetail, { color: colors.faint }]}>{choice.detail}</Text>
              </View>
            </Pressable>
          ))}
        </Popover>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Help and feedback"
        accessibilityState={{ expanded: open, selected: active }}
        onPress={() => setOpen((value) => !value)}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.row, (active || open || hovered) && { backgroundColor: colors.surfaceMuted }]}
      >
        <View style={[styles.thread, { backgroundColor: active ? colors.accent : "transparent" }]} />
        <DesktopIcon name="help" size={18} color={active ? colors.accent : colors.muted} />
        <Text style={[styles.label, { color: active ? colors.ink : colors.muted, fontWeight: active ? "600" : "500" }]}>Help & feedback</Text>
        <Text style={[styles.hint, { color: colors.faint }]}>{formatKeys(shortcut("feedback").keys)}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "relative", zIndex: 1 },
  raised: { zIndex: 50 },
  row: { height: 36, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, overflow: "hidden" },
  thread: { position: "absolute", left: 0, top: 9, bottom: 9, width: 2, borderRadius: 1 },
  label: { flex: 1, fontSize: 13 },
  hint: { fontSize: 11 },
  choice: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 10, padding: 8 },
  choiceIcon: { width: 28, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1 },
  choiceTitle: { fontSize: 12, fontWeight: "600" },
  choiceDetail: { fontSize: 10, marginTop: 1 },
});
