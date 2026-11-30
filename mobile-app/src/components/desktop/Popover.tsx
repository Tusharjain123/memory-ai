import { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { shadows, useAppTheme } from "../../theme";
import { Text } from "../Text";
import { DesktopIcon } from "./icons";

/**
 * Small card that opens above a sidebar control (top-up packs, sync
 * confirmations). Desktop has no native Alert, so choices live here.
 */
export function Popover({ title, body, onClose, children, width }: { title: string; body?: string; onClose: () => void; children: React.ReactNode; /** Wider than the sidebar, growing to the right. */ width?: number }) {
  const { colors } = useAppTheme();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <View accessibilityRole="none" style={[styles.card, width ? { right: undefined, width } : null, shadows.floating, { backgroundColor: colors.surfaceElevated, borderColor: colors.line }]}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: colors.ink }]}>{title}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={onClose}>
          <DesktopIcon name="close" size={14} color={colors.faint} />
        </Pressable>
      </View>
      {body ? <Text style={[styles.body, { color: colors.muted }]}>{body}</Text> : null}
      <View style={styles.actions}>{children}</View>
    </View>
  );
}

export function PopoverButton({ label, detail, onPress, tone = "plain", disabled }: { label: string; detail?: string | undefined; onPress: () => void; tone?: "plain" | "primary" | "danger"; disabled?: boolean }) {
  const { colors } = useAppTheme();
  const bg = tone === "primary" ? colors.ink : "transparent";
  const fg = tone === "primary" ? colors.background : tone === "danger" ? colors.danger : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      disabled={disabled}
      onPress={onPress}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.button,
        { backgroundColor: bg, borderColor: tone === "primary" ? colors.ink : colors.line },
        hovered && tone !== "primary" && { backgroundColor: colors.surfaceMuted },
        disabled && { opacity: 0.5 },
      ]}
    >
      <Text style={[styles.label, { color: fg }]}>{label}</Text>
      {detail ? <Text style={[styles.detail, { color: tone === "primary" ? colors.background : colors.muted }]}>{detail}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { position: "absolute", left: 0, right: 0, bottom: "100%", marginBottom: 8, borderWidth: 1, borderRadius: 12, padding: 12, gap: 8, zIndex: 20 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 13, fontWeight: "600" },
  body: { fontSize: 11, lineHeight: 16 },
  actions: { gap: 6 },
  button: { minHeight: 34, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  label: { fontSize: 12, fontWeight: "600" },
  detail: { fontSize: 11 },
});
