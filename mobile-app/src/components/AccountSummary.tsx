import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, type ComponentProps, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { planBadge, useUpgrade } from "../services/plan";
import { useAuthStore } from "../store/useAuthStore";
import { useWalletStore } from "../store/useWalletStore";
import { radii, spacing, useAppTheme } from "../theme";
import { minutesLabel, tokenCount } from "../utils/money";
import { Text } from "./Text";

type IconName = ComponentProps<typeof Ionicons>["name"];

function syncedAgo(iso: string | null): string {
  if (!iso) return "Not synced yet";
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "Synced just now";
  if (minutes < 60) return `Synced ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `Synced ${hours} h ago` : `Synced ${new Date(iso).toLocaleDateString()}`;
}

/** Keeps the shared wallet fresh while a screen that shows it is focused. */
function useWalletRefresh(signedIn: boolean): void {
  const refresh = useWalletStore((state) => state.refresh);
  useFocusEffect(useCallback(() => { if (signedIn) void refresh(); }, [signedIn, refresh]));
}

/**
 * Phone Settings, top: what the desktop sidebar keeps in view. Token balance
 * with Top up (the Wallet screen runs checkout), cloud sync status (the Cloud
 * screen asks for consent before turning it on or off) and Help & feedback.
 */
export function AccountSummary() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const { status, cloudSyncEnabled, syncing, lastSyncedAt, syncError } = useAuthStore();
  const wallet = useWalletStore((state) => state.wallet);
  const signedIn = status === "signedIn";
  useWalletRefresh(signedIn);
  const cloud = status !== "unavailable" && status !== "loading";
  const low = signedIn && Boolean(wallet?.lowBalance);

  const syncDetail = !signedIn ? "Sign in to sync your devices"
    : syncError ? "Last sync failed"
    : syncing ? "Syncing…"
    : cloudSyncEnabled ? syncedAgo(lastSyncedAt)
    : "Only on this phone";

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      {cloud ? (
        <View style={[styles.tokens, { borderBottomColor: colors.line, backgroundColor: low ? colors.dangerSoft : "transparent" }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={signedIn ? `Token balance ${wallet ? tokenCount(wallet.balanceMicros) : "loading"}. Open wallet` : "Sign in. New accounts get 5,000 free tokens"}
            onPress={() => router.push((signedIn ? "/wallet" : "/cloud") as never)}
            style={styles.flex}
          >
            <Text style={[styles.label, { color: low ? colors.danger : colors.faint }]}>{low ? "Tokens running low" : "Tokens"}</Text>
            {signedIn ? (
              <>
                <Text style={[styles.amount, { color: low ? colors.danger : colors.ink }]}>{wallet ? tokenCount(wallet.balanceMicros) : "···"}</Text>
                <Text style={[styles.sub, { color: low ? colors.danger : colors.muted }]}>
                  {wallet ? (low ? "Top up to keep recording" : minutesLabel(wallet.minutesLeft)) : "Checking balance"}
                </Text>
              </>
            ) : (
              <>
                <Text style={[styles.amount, styles.offer, { color: colors.ink }]}>Sign in to use tokens</Text>
                <Text style={[styles.sub, { color: colors.muted }]}>New accounts get 5,000 free</Text>
              </>
            )}
          </Pressable>
          {!signedIn ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sign in with Google"
              onPress={() => router.push("/cloud" as never)}
              style={({ pressed }) => [styles.topUp, { backgroundColor: colors.accent }, pressed && { opacity: 0.8 }]}
            >
              <Text style={[styles.topUpText, { color: colors.onAccent }]}>Sign in</Text>
            </Pressable>
          ) : null}
          {signedIn ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Top up tokens"
              onPress={() => router.push("/wallet" as never)}
              style={({ pressed }) => [styles.topUp, { backgroundColor: low ? colors.danger : colors.ink }, pressed && { opacity: 0.8 }]}
            >
              <Text style={[styles.topUpText, { color: colors.background }]}>+ Top up</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Sync only means something once you're signed in. */}
      {cloud && signedIn ? (
        <Row
          icon={cloudSyncEnabled ? "cloud-done-outline" : "cloud-outline"}
          iconColor={cloudSyncEnabled ? colors.sage : colors.muted}
          title="Cloud sync"
          detail={syncDetail}
          detailColor={syncError ? colors.danger : colors.faint}
          accessibilityRole="switch"
          checked={cloudSyncEnabled}
          onPress={() => router.push("/cloud" as never)}
          trailing={
            <View style={[styles.track, { backgroundColor: cloudSyncEnabled ? colors.sage : colors.line }]}>
              <View style={[styles.knob, { backgroundColor: "#FBF8F1", transform: [{ translateX: cloudSyncEnabled ? 16 : 0 }] }]} />
            </View>
          }
        />
      ) : null}

      <Row
        icon="help-buoy-outline"
        iconColor={colors.accent}
        title="Help & feedback"
        detail="Report a problem or ask us anything"
        detailColor={colors.faint}
        last
        onPress={() => router.push("/feedback" as never)}
        trailing={<Ionicons name="chevron-forward-outline" size={18} color={colors.faint} />}
      />
    </View>
  );
}

function Row({ icon, iconColor, title, detail, detailColor, trailing, onPress, last = false, accessibilityRole = "button", checked }: {
  icon: IconName; iconColor: string; title: string; detail: string; detailColor: string; trailing: ReactNode; onPress: () => void;
  last?: boolean; accessibilityRole?: "button" | "switch"; checked?: boolean;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={title}
      accessibilityHint={detail}
      {...(checked === undefined ? {} : { accessibilityState: { checked } })}
      onPress={onPress}
      style={({ pressed }) => [styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line }, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={20} color={iconColor} />
      <View style={styles.flex}>
        <Text style={[styles.rowTitle, { color: colors.ink }]}>{title}</Text>
        <Text numberOfLines={1} style={[styles.rowDetail, { color: detailColor }]}>{detail}</Text>
      </View>
      {trailing}
    </Pressable>
  );
}

/** Today header (phone): the token balance at a glance; opens the Wallet. */
export function TokenChip() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const signedIn = useAuthStore((state) => state.status === "signedIn");
  const wallet = useWalletStore((state) => state.wallet);
  useWalletRefresh(signedIn);
  if (!signedIn || !wallet) return null;
  const low = wallet.lowBalance;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${tokenCount(wallet.balanceMicros)} tokens${low ? ", running low" : ""}. Open wallet`}
      hitSlop={6}
      onPress={() => router.push("/wallet" as never)}
      style={({ pressed }) => [styles.chip, { borderColor: low ? colors.danger : colors.line, backgroundColor: low ? colors.dangerSoft : colors.surface }, pressed && { opacity: 0.7 }]}
    >
      <View style={[styles.dot, { backgroundColor: low ? colors.danger : colors.accent }]} />
      <Text style={[styles.chipText, { color: low ? colors.danger : colors.ink }]}>{tokenCount(wallet.balanceMicros)}</Text>
    </Pressable>
  );
}

/**
 * Small plan tag pinned under the profile avatar: "FREE", "TRIAL · 5D" or the plan's name.
 * Render it inside the avatar's wrapper (position: relative). On Free it opens the
 * upgrade sheet (which offers the trial when there is one); otherwise the plan screen.
 */
export function PlanTag() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const signedIn = useAuthStore((state) => state.status === "signedIn");
  const badge = planBadge(useWalletStore((state) => state.wallet?.plan));
  if (!signedIn || !badge) return null;
  const free = badge.kind === "free";
  return (
    <View pointerEvents="box-none" style={styles.tagRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={badge.accessibilityLabel}
        hitSlop={{ top: 4, bottom: 12, left: 10, right: 10 }}
        onPress={() => (free ? useUpgrade.getState().open("plan") : router.push("/plan" as never))}
        style={({ pressed }) => [
          styles.tag,
          { borderColor: colors.background },
          { backgroundColor: free ? colors.ink : colors.accent },
          pressed && { opacity: 0.75 },
        ]}
      >
        <Text numberOfLines={1} style={[styles.tagText, { color: free ? colors.background : colors.onAccent }]}>{badge.label.toUpperCase()}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderWidth: 1, borderRadius: radii.lg, overflow: "hidden", marginTop: spacing.md },
  tokens: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth },
  label: { fontSize: 12 },
  amount: { fontSize: 26, fontWeight: "600", letterSpacing: -0.5, marginTop: 2 },
  offer: { fontSize: 17 },
  sub: { fontSize: 12, marginTop: 2 },
  topUp: { minHeight: 40, borderRadius: radii.pill, paddingHorizontal: spacing.md, alignItems: "center", justifyContent: "center" },
  topUpText: { fontSize: 13, fontWeight: "600" },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  rowTitle: { fontSize: 15, fontWeight: "600" },
  rowDetail: { fontSize: 12, marginTop: 2 },
  track: { width: 36, height: 20, borderRadius: 10, padding: 2 },
  knob: { width: 16, height: 16, borderRadius: 8 },
  chip: { height: 36, borderRadius: radii.pill, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  chipText: { fontSize: 13, fontWeight: "600" },
  // Right-aligned to the avatar so a long tag ("TRIAL · 7D") grows inward, not off-screen.
  tagRow: { position: "absolute", left: -48, right: -2, bottom: -12, alignItems: "flex-end" },
  tag: { borderRadius: radii.pill, borderWidth: 2, paddingHorizontal: 6, paddingVertical: 1 },
  tagText: { fontSize: 9, fontWeight: "700", letterSpacing: 0.5 },
});
