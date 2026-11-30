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
          Help us improve Reweave
        </Text>
        <Text style={[styles.text, { color: colors.muted }]}>
          Can we see which features you use? It shows us what to fix and what to build next.
        </Text>

        <View style={[styles.list, { backgroundColor: colors.background, borderColor: colors.line }]}>
          <View style={styles.row}>
            <Ionicons name="checkmark-circle-outline" size={20} color={colors.sage} />
            <View style={styles.rowCopy}>
              <Text style={[styles.rowTitle, { color: colors.ink }]}>What we’d see</Text>
              <Text style={[styles.rowBody, { color: colors.muted }]}>
                Actions like “recording finished” or “question answered”, and the app version.
              </Text>
            </View>
          </View>
          <View style={[styles.row, styles.rowDivider, { borderTopColor: colors.line }]}>
            <Ionicons name="lock-closed-outline" size={20} color={colors.accent} />
            <View style={styles.rowCopy}>
              <Text style={[styles.rowTitle, { color: colors.ink }]}>What stays private</Text>
              <Text style={[styles.rowBody, { color: colors.muted }]}>
                Your recordings, transcripts, questions, answers, and anyone’s names. Never your email.
              </Text>
            </View>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={() => choose(true)}
          style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent }, pressed && styles.pressed]}
        >
          <Text style={[styles.primaryText, { color: colors.onAccent }]}>Yes, share</Text>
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
  list: { alignSelf: "stretch", borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, marginTop: spacing.sm },
  row: { flexDirection: "row", gap: spacing.sm, padding: spacing.md },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth },
  rowCopy: { flex: 1 },
  rowTitle: { fontSize: 14, fontWeight: "700" },
  rowBody: { fontSize: 13, lineHeight: 19, marginTop: 2 },
});
