import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../src/components/Text";
import { folderLimit, openBillingPortal, planStatusLine, useUpgrade } from "../src/services/plan";
import type { PlanSummary } from "../src/services/wallet";
import { useAuthStore } from "../src/store/useAuthStore";
import { useWalletStore } from "../src/store/useWalletStore";
import { radii, shadows, spacing, typeScale, useAppTheme } from "../src/theme";

const limitText = (limit: number | null) => (limit === null ? "Unlimited" : `${limit}`);

/** Free vs Pro, side by side. Values: true = included, false = not, string = a limit. Limits come from the server. */
function compareRows(plan: PlanSummary | undefined): Array<{ label: string; free: boolean | string; pro: boolean | string }> {
  return [
    { label: "Record conversations", free: true, pro: true },
    { label: "Memories, people, promises, Ask", free: true, pro: true },
    { label: "Folders", free: limitText(folderLimit(plan, "free")), pro: limitText(folderLimit(plan, "pro")) },
    { label: "Cloud sync on every device", free: false, pro: true },
    { label: "Meeting bot", free: false, pro: true },
    { label: "Tokens", free: "Top up", pro: "Top up" },
  ];
}

/** Settings → Your plan. */
export default function PlanScreen() {
  const router = useRouter();
  const { colors, isDark } = useAppTheme();
  const signedIn = useAuthStore((state) => state.status === "signedIn");
  const wallet = useWalletStore((state) => state.wallet);
  const refresh = useWalletStore((state) => state.refresh);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plan = wallet?.plan;
  const pro = plan?.tier === "pro";
  const COMPARE = compareRows(plan);

  useFocusEffect(useCallback(() => { if (signedIn) void refresh(); }, [refresh, signedIn]));

  async function manage(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await openBillingPortal();
      void refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't open billing");
    } finally {
      setBusy(false);
    }
  }

  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.line }, !isDark && shadows.card];

  if (!signedIn) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={[styles.planName, { color: colors.ink }]}>Sign in to see your plan</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push("/cloud" as never)} style={[styles.primary, { backgroundColor: colors.accent }]}>
          <Text style={[styles.primaryText, { color: colors.onAccent }]}>Sign in</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <View style={card}>
        <View style={styles.planRow}>
          <View style={[styles.tag, { backgroundColor: pro ? colors.accent : colors.surfaceMuted }]}>
            <Text style={[styles.tagText, { color: pro ? colors.onAccent : colors.ink }]}>{pro ? "PRO" : "FREE"}</Text>
          </View>
          <Text style={[styles.planName, { color: colors.ink }]}>{pro ? "Reweave Pro" : "Reweave Free"}</Text>
        </View>
        {plan ? <Text style={[styles.status, { color: plan.status === "on_hold" ? colors.danger : colors.muted }]}>{planStatusLine(plan)}</Text>
          : <ActivityIndicator color={colors.accent} style={{ alignSelf: "flex-start" }} />}
        {pro ? (
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void manage()} style={({ pressed }) => [styles.secondary, { borderColor: colors.line }, pressed && { opacity: 0.8 }]}>
            {busy ? <ActivityIndicator color={colors.accent} /> : <Text style={[styles.secondaryText, { color: colors.ink }]}>Manage subscription</Text>}
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => useUpgrade.getState().open("plan")} style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent }, pressed && { opacity: 0.88 }]}>
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>Upgrade to Pro{plan?.priceLabel ? ` · ${plan.priceLabel}` : ""}</Text>
          </Pressable>
        )}
        {error ? <Text style={[styles.status, { color: colors.danger }]}>{error}</Text> : null}
      </View>

      <View style={card}>
        <View style={[styles.compareHead, { borderBottomColor: colors.line }]}>
          <Text style={[styles.compareLabel, { color: colors.muted }]}>What's included</Text>
          <Text style={[styles.compareCol, { color: colors.muted }]}>Free</Text>
          <Text style={[styles.compareCol, { color: colors.accent }]}>Pro</Text>
        </View>
        {COMPARE.map((row, index) => (
          <View key={row.label} style={[styles.compareRow, index < COMPARE.length - 1 && { borderBottomColor: colors.line, borderBottomWidth: StyleSheet.hairlineWidth }]}>
            <Text style={[styles.compareLabel, { color: colors.ink }]}>{row.label}</Text>
            <Cell value={row.free} />
            <Cell value={row.pro} pro />
          </View>
        ))}
      </View>

      <Pressable accessibilityRole="button" onPress={() => router.push("/wallet" as never)} style={styles.link}>
        <Text style={[styles.linkText, { color: colors.muted }]}>Tokens are separate from your plan. </Text>
        <Text style={[styles.linkText, { color: colors.accent }]}>Top up tokens</Text>
      </Pressable>
    </ScrollView>
  );
}

function Cell({ value, pro = false }: { value: boolean | string; pro?: boolean }) {
  const { colors } = useAppTheme();
  if (typeof value === "string") return <Text style={[styles.compareCol, { color: colors.ink }]}>{value}</Text>;
  return (
    <View style={styles.compareCol}>
      <Ionicons
        name={value ? "checkmark-circle" : "remove-outline"}
        size={18}
        color={value ? (pro ? colors.accent : colors.sage) : colors.faint}
        accessibilityLabel={value ? "Included" : "Not included"}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.xl },
  card: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.md, gap: spacing.sm },
  planRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  tag: { borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 2 },
  tagText: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6 },
  planName: { fontSize: typeScale.title3, fontWeight: "700" },
  status: { fontSize: 13, lineHeight: 19 },
  primary: { minHeight: 46, borderRadius: radii.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg, marginTop: spacing.xs },
  primaryText: { fontSize: 15, fontWeight: "700" },
  secondary: { minHeight: 44, borderRadius: radii.pill, borderWidth: 1, alignItems: "center", justifyContent: "center", marginTop: spacing.xs },
  secondaryText: { fontSize: 14, fontWeight: "600" },
  compareHead: { flexDirection: "row", alignItems: "center", paddingBottom: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  compareRow: { flexDirection: "row", alignItems: "center", paddingVertical: 10 },
  compareLabel: { flex: 1, fontSize: 13, lineHeight: 18 },
  compareCol: { width: 76, textAlign: "center", alignItems: "center", fontSize: 12, fontWeight: "600" },
  link: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center" },
  linkText: { fontSize: 13 },
});
