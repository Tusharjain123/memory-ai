import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../src/components/Text";
import { canChangePlan, folderLimit, openBillingPortal, planColumns, planOptions, planStatusLine, trialOffer, trialStatusLine, usageLines, useUpgrade } from "../src/services/plan";
import { listFolders } from "../src/db/folders";
import { listAgentConnections } from "../src/services/agents";
import type { PlanColumn } from "../src/utils/planRules";
import type { PlanFeature, PlanSummary } from "../src/services/wallet";
import { useAuthStore } from "../src/store/useAuthStore";
import { useWalletStore } from "../src/store/useWalletStore";
import { radii, shadows, spacing, typeScale, useAppTheme } from "../src/theme";

const limitText = (limit: number | null) => (limit === null ? "Unlimited" : `${limit}`);

type Cell = boolean | string;
type Column = { name: string; current: boolean };

/**
 * Free plus one column per plan on sale (monthly and yearly share one).
 * Values: true = included, false = not, string = a limit. All from the server;
 * an older server that doesn't list features shows a single Pro column.
 */
function compareTable(plan: PlanSummary | undefined): { columns: Column[]; rows: Array<{ label: string; cells: Cell[] }> } {
  const listed = planColumns(planOptions(plan)).filter((column) => column.features !== null);
  const onPro = plan?.tier === "pro";
  const paid: Array<PlanColumn & { current: boolean }> = listed.length
    ? listed.map((column) => ({ ...column, current: onPro && !!plan?.planId && column.planIds.includes(plan.planId) }))
    : [{ name: "Pro", planIds: [], features: ["sync", "bot", "agents"], folderLimit: folderLimit(plan, "pro"), mcpConnectionLimit: null, current: onPro }];
  const has = (column: PlanColumn, feature: PlanFeature) => column.features?.includes(feature) ?? false;
  const agents = (column: PlanColumn): Cell =>
    !has(column, "agents") ? false : column.mcpConnectionLimit === null || column.mcpConnectionLimit === undefined ? true : `${column.mcpConnectionLimit}`;
  return {
    columns: [{ name: "Free", current: !onPro }, ...paid.map((column) => ({ name: column.name.replace(/^Reweave /, ""), current: column.current }))],
    rows: [
      { label: "Record conversations", cells: [true, ...paid.map(() => true)] },
      { label: "Memories, people, promises, Ask", cells: [true, ...paid.map(() => true)] },
      { label: "Folders", cells: [limitText(folderLimit(plan, "free")), ...paid.map((column) => limitText(column.folderLimit ?? null))] },
      { label: "Cloud sync on every device", cells: [false, ...paid.map((column) => has(column, "sync"))] },
      { label: "Meeting bot", cells: [false, ...paid.map((column) => has(column, "bot"))] },
      { label: "MCP connections", cells: [false, ...paid.map(agents)] },
      { label: "Tokens", cells: ["Top up", ...paid.map(() => "Top up")] },
    ],
  };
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
  const COMPARE = compareTable(plan);
  // Name of the plan the user is on, when the server says which.
  const currentName = !pro ? "Reweave Free"
    : plan?.onTrial ? "Reweave Pro trial"
    : planOptions(plan).find((option) => option.id === plan?.planId)?.name ?? "Reweave Pro";
  const canSwitch = canChangePlan(plan);
  // On the trial there's no subscription to manage yet: offer the plans instead.
  const onTrial = plan?.onTrial === true;
  // Counts for the "4 of 5 folders" lines; the server only knows bot usage.
  const [counts, setCounts] = useState({ folders: 0, mcpConnections: 0 });
  const trialLine = trialStatusLine(plan);
  const usage = usageLines(plan, counts);
  const trial = trialOffer(plan);

  const wantsConnections = plan?.entitlements?.features.includes("agents") === true && plan.entitlements.mcpConnectionLimit !== null;

  useFocusEffect(useCallback(() => { if (signedIn) void refresh(); }, [refresh, signedIn]));
  useFocusEffect(useCallback(() => {
    let live = true;
    void (async () => {
      const folders = (await listFolders().catch(() => [])).length;
      const mcpConnections = wantsConnections
        ? (await listAgentConnections().catch(() => null))?.connections.filter((connection) => !connection.revokedAt).length ?? 0
        : 0;
      if (live) setCounts({ folders, mcpConnections });
    })();
    return () => { live = false; };
  }, [wantsConnections]));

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
          <Text style={[styles.planName, { color: colors.ink }]}>{currentName}</Text>
        </View>
        {plan ? <Text style={[styles.status, { color: plan.status === "on_hold" ? colors.danger : colors.muted }]}>{planStatusLine(plan)}</Text>
          : <ActivityIndicator color={colors.accent} style={{ alignSelf: "flex-start" }} />}
        {trialLine ? <Text style={[styles.status, { color: colors.ink }]}>{trialLine}</Text> : null}
        {usage.length ? <Text style={[styles.status, { color: colors.muted }]}>{usage.join(" · ")}</Text> : null}
        {pro && onTrial ? (
          <Pressable accessibilityRole="button" onPress={() => useUpgrade.getState().open("plan")} style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent }, pressed && { opacity: 0.88 }]}>
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>Pick a plan</Text>
          </Pressable>
        ) : null}
        {pro && !onTrial ? (
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void manage()} style={({ pressed }) => [styles.secondary, { borderColor: colors.line }, pressed && { opacity: 0.8 }]}>
            {busy ? <ActivityIndicator color={colors.accent} /> : <Text style={[styles.secondaryText, { color: colors.ink }]}>Manage subscription</Text>}
          </Pressable>
        ) : null}
        {pro && canSwitch ? (
          <Pressable accessibilityRole="button" onPress={() => useUpgrade.getState().open("plan")} style={({ pressed }) => [styles.secondary, { borderColor: colors.line }, pressed && { opacity: 0.8 }]}>
            <Text style={[styles.secondaryText, { color: colors.ink }]}>Change plan</Text>
          </Pressable>
        ) : null}
        {!pro && trial ? (
          <Pressable accessibilityRole="button" onPress={() => useUpgrade.getState().open("plan")} style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent }, pressed && { opacity: 0.88 }]}>
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>{`Try Pro free for ${trial.days} days`}</Text>
          </Pressable>
        ) : null}
        {!pro && !trial ? (
          <Pressable accessibilityRole="button" onPress={() => useUpgrade.getState().open("plan")} style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent }, pressed && { opacity: 0.88 }]}>
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>Upgrade to Pro{plan?.priceLabel ? ` · ${plan.priceLabel}` : ""}</Text>
          </Pressable>
        ) : null}
        {error ? <Text style={[styles.status, { color: colors.danger }]}>{error}</Text> : null}
      </View>

      <View style={card}>
        <View style={[styles.compareHead, { borderBottomColor: colors.line }]}>
          <Text style={[styles.compareLabel, { color: colors.muted }]}>What's included</Text>
          {COMPARE.columns.map((column, index) => (
            <Text
              key={column.name}
              numberOfLines={2}
              accessibilityLabel={column.current ? `${column.name}, your plan` : column.name}
              style={[styles.compareCol, { color: index === 0 ? colors.muted : colors.accent }, column.current && styles.compareCurrent]}
            >
              {column.name}
              {column.current ? "\n(yours)" : ""}
            </Text>
          ))}
        </View>
        {COMPARE.rows.map((row, index) => (
          <View key={row.label} style={[styles.compareRow, index < COMPARE.rows.length - 1 && { borderBottomColor: colors.line, borderBottomWidth: StyleSheet.hairlineWidth }]}>
            <Text style={[styles.compareLabel, { color: colors.ink }]}>{row.label}</Text>
            {row.cells.map((value, cell) => <CellView key={COMPARE.columns[cell]?.name ?? cell} value={value} pro={cell > 0} />)}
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

function CellView({ value, pro = false }: { value: Cell; pro?: boolean }) {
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
  compareCol: { width: 68, textAlign: "center", alignItems: "center", fontSize: 12, fontWeight: "600" },
  compareCurrent: { fontWeight: "800" },
  link: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center" },
  linkText: { fontSize: 13 },
});
