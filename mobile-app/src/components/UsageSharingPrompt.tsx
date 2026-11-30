import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { setUsageSharing, telemetryAvailable, useUsageSharing } from "../services/telemetry";
import { fonts, radii, spacing, typeScale, useAppTheme } from "../theme";
import { BottomSheet } from "./BottomSheet";
import { Text } from "./Text";

/**
 * Asks once whether this device may share anonymous usage data. Shown only in
 * builds with usage metrics configured, only while the choice is still open,
 * and only when `ready` (after onboarding, so it never competes with it).
 * Either answer is saved; Settings → Privacy changes it later.
 */
export function UsageSharingPrompt({ ready }: { ready: boolean }) {
  const { colors } = useAppTheme();
  const { consent, loaded } = useUsageSharing();
  const [answered, setAnswered] = useState(false);
  const visible = telemetryAvailable && loaded && consent === "unknown" && ready && !answered;

  function choose(enabled: boolean): void {
    setAnswered(true);
    void setUsageSharing(enabled);
  }

  return (
    // Closing it without choosing asks again next launch; only a choice is remembered.
    <BottomSheet visible={visible} onClose={() => setAnswered(true)}>
      <View style={styles.body}>
        <View style={[styles.icon, { backgroundColor: colors.accentSoft }]}>
          <Ionicons name="stats-chart-outline" size={26} color={colors.accent} />
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
          Help improve Reweave?
        </Text>
        <Text style={[styles.text, { color: colors.muted }]}>
          Share anonymous counts of what you use, like “a recording finished” or “a question was answered”.
        </Text>
        <Text style={[styles.text, { color: colors.muted }]}>
          Never your recordings, transcripts, questions, answers or the names in them.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => choose(true)}
          style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent }, pressed && styles.pressed]}
        >
          <Text style={[styles.primaryText, { color: colors.onAccent }]}>Share usage data</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => choose(false)} style={({ pressed }) => [styles.secondary, pressed && { opacity: 0.6 }]}>
          <Text style={[styles.secondaryText, { color: colors.muted }]}>No thanks</Text>
        </Pressable>
        <Text style={[styles.note, { color: colors.faint }]}>You can change this anytime in Settings → Privacy.</Text>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: "center", paddingHorizontal: spacing.xl, paddingBottom: spacing.sm, gap: spacing.xs },
  icon: { width: 60, height: 60, borderRadius: 20, alignItems: "center", justifyContent: "center", marginTop: spacing.xs },
  title: { fontFamily: fonts.display, fontSize: 26, lineHeight: 32, textAlign: "center", marginTop: spacing.xs },
  text: { fontSize: typeScale.body, lineHeight: 22, textAlign: "center" },
  primary: { alignSelf: "stretch", minHeight: 54, borderRadius: radii.sm, alignItems: "center", justifyContent: "center", marginTop: spacing.md },
  primaryText: { fontSize: typeScale.bodyLarge, fontWeight: "800" },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  secondary: { minHeight: 44, justifyContent: "center" },
  secondaryText: { fontSize: 15, fontWeight: "700" },
  note: { fontSize: typeScale.caption, textAlign: "center" },
});
