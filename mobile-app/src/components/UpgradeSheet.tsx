import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { isDesktop } from "../platform/desktop";
import { folderLimit, planOptions, startProCheckout, useUpgrade, waitForPro, type ProFeature } from "../services/plan";
import type { PlanOption, PlanSummary } from "../services/wallet";
import { useWalletStore } from "../store/useWalletStore";
import { radii, spacing, useAppTheme } from "../theme";
import { BottomSheet } from "./BottomSheet";
import { Text } from "./Text";

/** "3 folders", "1 folder". */
const folders = (count: number) => `${count} folder${count === 1 ? "" : "s"}`;

/** The folder line depends on the limits the server sends (plan_limits). */
function features(plan: PlanSummary | undefined): Array<{ id: ProFeature; icon: keyof typeof Ionicons.glyphMap; title: string; body: string }> {
  const free = folderLimit(plan, "free");
  const pro = folderLimit(plan, "pro");
  return [
    { id: "sync", icon: "cloud-outline", title: "Cloud sync", body: "Your memories and folders on every device, backed up." },
    { id: "bot", icon: "people-outline", title: "Meeting bot", body: "Send Reweave to a Google Meet to record it for you." },
    { id: "agents", icon: "git-network-outline", title: "MCP connections", body: "Let Claude, ChatGPT and other AI agents read the meetings you share." },
    {
      id: "folders",
      icon: "folder-outline",
      title: pro === null ? "Unlimited folders" : `Up to ${folders(pro)}`,
      body: free === null ? "Folders for everything." : `Free includes ${folders(free)}.`,
    },
  ];
}

function lead(feature: ProFeature | "plan", plan: PlanSummary | undefined): string {
  if (feature === "sync") return "Cloud sync is part of Reweave Pro";
  if (feature === "bot") return "The meeting bot is part of Reweave Pro";
  if (feature === "agents") return "MCP connections are part of Reweave Pro";
  if (feature === "plan") return "Reweave Pro";
  const free = folderLimit(plan, "free");
  const pro = folderLimit(plan, "pro");
  const more = pro === null ? "Pro has no limit." : `Pro allows ${folders(pro)}.`;
  return free === null ? `More folders with Reweave Pro. ${more}` : `Free includes ${folders(free)}. ${more}`;
}

const INTERVAL: Record<PlanOption["interval"], string> = { month: "Monthly", year: "Yearly" };

type Phase = { kind: "idle" } | { kind: "opening" } | { kind: "waiting" } | { kind: "done" } | { kind: "error"; message: string };

/** The one "Upgrade to Pro" sheet; open it with useUpgrade().open(feature) or allowPro(feature). */
export function UpgradeSheet() {
  const feature = useUpgrade((state) => state.feature);
  const close = useUpgrade((state) => state.close);
  return (
    <BottomSheet visible={feature !== null} onClose={close} header={feature ? <Header feature={feature} /> : null}>
      {feature ? <Body feature={feature} onClose={close} /> : null}
    </BottomSheet>
  );
}

function Header({ feature }: { feature: ProFeature | "plan" }) {
  const { colors } = useAppTheme();
  const plan = useWalletStore((state) => state.wallet?.plan);
  return (
    <View style={styles.header}>
      <View style={[styles.badge, { backgroundColor: colors.accentSoft }]}>
        <Text style={[styles.badgeText, { color: colors.accent }]}>PRO</Text>
      </View>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{lead(feature, plan)}</Text>
    </View>
  );
}

function Body({ feature, onClose }: { feature: ProFeature | "plan"; onClose: () => void }) {
  const { colors } = useAppTheme();
  const plan = useWalletStore((state) => state.wallet?.plan);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const options = planOptions(plan);
  const [chosenId, setChosenId] = useState<string | null>(null);
  // The server's first plan is the default; a removed plan falls back to it.
  const chosen = options.find((option) => option.id === chosenId) ?? options[0];
  const price = chosen?.priceLabel ?? plan?.priceLabel ?? null;
  const available = plan?.available !== false;

  async function upgrade(): Promise<void> {
    setPhase({ kind: "opening" });
    try {
      await startProCheckout(chosen?.id);
      if (!alive.current) return;
      setPhase({ kind: "waiting" });
      const pro = await waitForPro(isDesktop() ? 5 * 60_000 : 60_000);
      if (!alive.current) return;
      setPhase(pro ? { kind: "done" } : { kind: "error", message: "We haven't seen the payment yet. If you paid, it'll show up in a minute." });
    } catch (cause) {
      if (alive.current) setPhase({ kind: "error", message: cause instanceof Error ? cause.message : "Couldn't start the upgrade." });
    }
  }

  if (phase.kind === "done") {
    return (
      <View style={styles.body}>
        <View style={[styles.done, { backgroundColor: colors.sageSoft }]}>
          <Ionicons name="checkmark-circle" size={20} color={colors.sage} />
          <Text style={[styles.doneText, { color: colors.ink }]}>You're on Reweave Pro. Everything is unlocked.</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={onClose} style={[styles.primary, { backgroundColor: colors.accent }]}>
          <Text style={[styles.primaryText, { color: colors.onAccent }]}>Done</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.body}>
      <View style={styles.features}>
        {features(plan).map((item) => {
          const lead = item.id === feature;
          return (
            <View key={item.id} style={[styles.feature, lead && { backgroundColor: colors.accentSoft, borderColor: colors.accent }, !lead && { borderColor: "transparent" }]}>
              <View style={[styles.featureIcon, { backgroundColor: lead ? colors.accent : colors.surfaceMuted }]}>
                <Ionicons name={item.icon} size={16} color={lead ? colors.onAccent : colors.ink} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.featureTitle, { color: colors.ink }]}>{item.title}</Text>
                <Text style={[styles.featureBody, { color: colors.muted }]}>{item.body}</Text>
              </View>
            </View>
          );
        })}
      </View>

      {options.length > 1 ? (
        <View accessibilityRole="radiogroup" style={styles.options}>
          {options.map((option) => {
            const selected = option.id === chosen?.id;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${INTERVAL[option.interval]}, ${option.priceLabel}${option.badge ? `, ${option.badge}` : ""}`}
                disabled={phase.kind === "opening" || phase.kind === "waiting"}
                onPress={() => setChosenId(option.id)}
                style={[styles.option, { borderColor: selected ? colors.accent : colors.line }, selected && { backgroundColor: colors.accentSoft }]}
              >
                <View style={styles.optionTop}>
                  <Text style={[styles.optionName, { color: colors.ink }]}>{INTERVAL[option.interval]}</Text>
                  {option.badge ? (
                    <View style={[styles.optionBadge, { backgroundColor: colors.accent }]}>
                      <Text style={[styles.optionBadgeText, { color: colors.onAccent }]}>{option.badge}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.optionPrice, { color: colors.ink }]}>{option.priceLabel}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={styles.priceRow}>
        {price && options.length <= 1 ? <Text style={[styles.price, { color: colors.ink }]}>{price}</Text> : null}
        <Text style={[styles.priceNote, { color: colors.muted }]}>Cancel anytime · tokens are separate</Text>
      </View>

      {phase.kind === "waiting" ? (
        <View style={[styles.waiting, { backgroundColor: colors.surfaceMuted }]}>
          <ActivityIndicator color={colors.accent} />
          <Text style={[styles.waitingText, { color: colors.ink }]}>
            {isDesktop() ? "Finish paying in your browser. This updates on its own." : "Checking your payment…"}
          </Text>
        </View>
      ) : null}
      {phase.kind === "error" ? <Text style={[styles.error, { color: colors.danger }]}>{phase.message}</Text> : null}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !available || phase.kind === "opening" || phase.kind === "waiting" }}
        disabled={!available || phase.kind === "opening" || phase.kind === "waiting"}
        onPress={() => void upgrade()}
        style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent, opacity: !available ? 0.45 : pressed ? 0.88 : 1 }]}
      >
        {phase.kind === "opening" ? <ActivityIndicator color={colors.onAccent} /> : (
          <Text style={[styles.primaryText, { color: colors.onAccent }]}>
            {!available ? "Pro is coming soon" : phase.kind === "waiting" ? "Waiting for payment…" : "Upgrade to Pro"}
          </Text>
        )}
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8} style={styles.secondary}>
        <Text style={[styles.secondaryText, { color: colors.muted }]}>Not now</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: 8, paddingRight: 36 },
  badge: { alignSelf: "flex-start", borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6 },
  title: { fontSize: 17, lineHeight: 23, fontWeight: "600" },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.xxs, gap: spacing.sm },
  features: { gap: 2 },
  feature: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderWidth: 1, borderRadius: radii.md, paddingHorizontal: spacing.xs, paddingVertical: 6 },
  featureIcon: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  featureTitle: { fontSize: 14, fontWeight: "600" },
  featureBody: { fontSize: 12, lineHeight: 17 },
  priceRow: { gap: 2 },
  options: { flexDirection: "row", gap: spacing.xs },
  option: { flex: 1, borderWidth: 1, borderRadius: radii.md, paddingHorizontal: spacing.sm, paddingVertical: 8, gap: 2 },
  optionTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
  optionName: { fontSize: 13, fontWeight: "600" },
  optionPrice: { fontSize: 16, fontWeight: "700" },
  optionBadge: { borderRadius: radii.pill, paddingHorizontal: 6, paddingVertical: 1 },
  optionBadgeText: { fontSize: 10, fontWeight: "700" },
  price: { fontSize: 20, fontWeight: "700" },
  priceNote: { fontSize: 12 },
  waiting: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderRadius: radii.md, padding: spacing.sm },
  waitingText: { flex: 1, fontSize: 13, lineHeight: 18 },
  error: { fontSize: 13, lineHeight: 18 },
  done: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderRadius: radii.md, padding: spacing.sm },
  doneText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600" },
  primary: { minHeight: 48, borderRadius: radii.pill, alignItems: "center", justifyContent: "center" },
  primaryText: { fontSize: 15, fontWeight: "700" },
  secondary: { alignItems: "center", paddingVertical: 4 },
  secondaryText: { fontSize: 14, fontWeight: "600" },
});
