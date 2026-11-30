import { isDesktop } from "../src/platform/desktop";
import { appAlert } from "../src/components/ConfirmDialog";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../src/components/Text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { createCheckout, getTransactions, runCheckout, summarizeTransactions, verifyPayment, type WalletActivity, type WalletPack } from "../src/services/wallet";
import { useAuthStore } from "../src/store/useAuthStore";
import { useWalletStore } from "../src/store/useWalletStore";
import type { CheckoutOutcome } from "../src/utils/checkoutReturn";
import { formatCents, formatTokens, minutesLabel, tokenCount } from "../src/utils/money";
import { fonts, radii, shadows, spacing, typeScale, useAppTheme } from "../src/theme";
import { track } from "../src/services/telemetry";

const POLL_INTERVAL_MS = 2_000;
const POLL_LIMIT_MS = 30_000;
/** Desktop pays in the system browser, which takes longer than the in-app tab. */
const DESKTOP_POLL_LIMIT_MS = 5 * 60_000;

function activityDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export default function WalletScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();
  const signedIn = useAuthStore((state) => state.status === "signedIn");
  const { wallet, refresh, loading, error } = useWalletStore();
  const [activity, setActivity] = useState<WalletActivity[]>([]);
  const [buying, setBuying] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!useAuthStore.getState().userId) return;
    const [, transactions] = await Promise.all([refresh(), getTransactions(60).catch(() => [])]);
    setActivity(summarizeTransactions(transactions));
  }, [refresh]);

  const [noticeTone, setNoticeTone] = useState<"success" | "info" | "error">("success");
  const beforeRef = useRef(0);
  const checkoutOpenRef = useRef(false);

  /** After the in-app checkout closes: wait for the webhook to credit the tokens. */
  const settleCheckout = useCallback(async (status: CheckoutOutcome, paymentId: string | null) => {
    if (status === "cancelled") {
      // Closed early: a payment may still have gone through, so take one quick look.
      const next = await refresh();
      setBuying(null);
      if (next && next.balanceMicros > beforeRef.current) {
        setNoticeTone("success");
        setNotice(`Added ${formatTokens(next.balanceMicros - beforeRef.current)} to your wallet.`);
      }
      return;
    }
    if (status === "failed") {
      setBuying(null);
      setNoticeTone("error");
      setNotice("The payment didn't go through. You weren't charged; try another card or method.");
      return;
    }
    const before = beforeRef.current;
    const deadline = Date.now() + (isDesktop() ? DESKTOP_POLL_LIMIT_MS : POLL_LIMIT_MS);
    if (isDesktop()) {
      setNoticeTone("success");
      setNotice("Finish paying in your browser. Your tokens appear here once it goes through.");
    }
    if (paymentId) {
      // Confirm with Dodo through our backend; the webhook may arrive later or not at all.
      await verifyPayment(paymentId).catch(() => undefined);
    }
    try {
      while (Date.now() < deadline) {
        const next = await refresh();
        if (next && next.balanceMicros > before) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setNoticeTone("success");
          setNotice(`Added ${formatTokens(next.balanceMicros - before)} to your wallet.`);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      }
      setNoticeTone("info");
      setNotice("Payment received. Your tokens will appear in a moment.");
    } finally {
      setBuying(null);
      await load();
    }
  }, [load, refresh]);

  useFocusEffect(useCallback(() => {
    // The Custom Tab returning also refocuses this screen; buy() settles that itself.
    if (!checkoutOpenRef.current) void load();
  }, [load]));

  async function buy(pack: WalletPack): Promise<void> {
    if (buying) return;
    track("topup_started", { pack: pack.id });
    void Haptics.selectionAsync();
    setBuying(pack.id);
    setNotice(null);
    beforeRef.current = wallet?.balanceMicros ?? 0;
    let url: string;
    try {
      url = await createCheckout(pack.id);
    } catch (cause) {
      setBuying(null);
      appAlert("Couldn't start checkout", cause instanceof Error ? cause.message : "Please try again.");
      return;
    }
    checkoutOpenRef.current = true;
    try {
      const result = await runCheckout(url, { toolbar: colors.surface, controls: colors.accent });
      await settleCheckout(result.status, result.paymentId);
    } finally {
      checkoutOpenRef.current = false;
    }
  }

  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.line }, !isDark && shadows.card];

  if (!signedIn) {
    return (
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]}>
        <View style={[card, styles.center]}>
          <View style={[styles.bigIcon, { backgroundColor: colors.accentSoft }]}>
            <Ionicons name="wallet-outline" size={28} color={colors.accent} />
          </View>
          <Text style={[styles.signInTitle, { color: colors.ink }]}>Sign in to use tokens</Text>
          <Text style={[styles.body, { color: colors.muted, textAlign: "center" }]}>
            Sign in with Google to turn recordings into memories. Tokens pay for transcription and AI. New accounts get 5,000 free.
          </Text>
          <Pressable accessibilityRole="button" onPress={() => router.push("/cloud" as never)}
            style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent }, pressed && styles.pressed]}>
            <Ionicons name="logo-google" size={18} color={colors.background} />
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>Continue with Google</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  const packs = wallet?.packs ?? [];
  const bestValue = packs.length > 1 ? packs.reduce((best, pack) => (pack.priceCents > best.priceCents ? pack : best)) : null;

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]}
      refreshControl={<RefreshControl refreshing={loading && wallet != null} onRefresh={() => void load()} tintColor={colors.accent} />}
    >
      <View style={[styles.balanceCard, { borderColor: colors.line }]}>
        <Text style={[styles.balanceEyebrow, { color: colors.muted }]}>Your tokens</Text>
        {wallet ? (
          <>
            <View style={styles.balanceRow}>
              <Text accessibilityRole="header" style={[styles.balance, { color: colors.ink }]}>{tokenCount(wallet.balanceMicros)}</Text>
              <Text style={[styles.balanceUnit, { color: colors.muted }]}>tokens</Text>
            </View>
            <Text style={[styles.balanceMeta, { color: colors.muted }]}>{minutesLabel(wallet.minutesLeft)}</Text>
          </>
        ) : error ? (
          <Text style={[styles.balanceMeta, { color: colors.danger }]}>{error}</Text>
        ) : (
          <ActivityIndicator color={colors.muted} style={{ alignSelf: "flex-start", marginVertical: spacing.md }} />
        )}
        {wallet?.lowBalance ? (
          <View style={styles.lowPill}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={[styles.lowText, { color: colors.danger }]}>Running low. Top up to keep recording.</Text>
          </View>
        ) : null}
      </View>

      {notice ? (
        <View style={[styles.notice, { backgroundColor: noticeTone === "error" ? colors.dangerSoft : noticeTone === "info" ? colors.surfaceMuted : colors.accentSoft }]}>
          <Ionicons
            name={noticeTone === "error" ? "alert-circle-outline" : noticeTone === "info" ? "time-outline" : "checkmark-circle-outline"}
            size={18}
            color={noticeTone === "error" ? colors.danger : noticeTone === "info" ? colors.muted : colors.accent}
          />
          <Text style={[styles.noticeText, { color: colors.ink }]}>{notice}</Text>
        </View>
      ) : null}

      <Text style={[styles.section, { color: colors.muted }]}>Top up</Text>
      {wallet && !wallet.paymentsEnabled ? (
        <View style={card}>
          <Text style={[styles.body, { color: colors.muted }]}>Top-ups aren't available yet. Your free tokens keep working in the meantime.</Text>
        </View>
      ) : (
        <View style={styles.packs}>
          {packs.map((pack) => {
            const best = bestValue?.id === pack.id;
            return (
              <Pressable
                key={pack.id}
                accessibilityRole="button"
                accessibilityLabel={`Pay ${formatCents(pack.priceCents)} for ${formatTokens(pack.creditMicros)}`}
                disabled={buying != null}
                onPress={() => void buy(pack)}
                style={({ pressed }) => [
                  styles.pack,
                  { backgroundColor: colors.surface, borderColor: best ? colors.accent : colors.line },
                  !isDark && shadows.card,
                  pressed && styles.pressed,
                ]}
              >
                {best ? (
                  <View style={[styles.bestTag, { backgroundColor: colors.accent }]}>
                    <Text style={[styles.bestText, { color: colors.onAccent }, { color: colors.onAccent }]}>Most tokens</Text>
                  </View>
                ) : null}
                <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.packCredit, { color: colors.ink }]}>{tokenCount(pack.creditMicros)}</Text>
                <Text style={[styles.packLabel, { color: colors.muted }]}>tokens</Text>
                <View style={[styles.packPrice, { backgroundColor: colors.accent }]}>
                  {buying === pack.id
                    ? <ActivityIndicator size="small" color={colors.background} />
                    : <Text style={[styles.packPriceText, { color: colors.onAccent }]}>Pay {formatCents(pack.priceCents)}</Text>}
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
      <Text style={[styles.footnote, { color: colors.faint }]}>
        Tokens pay for transcription and AI on each conversation; you're only charged what it actually uses, rounded up to a whole token. Prices are in USD; checkout may show your local currency plus taxes. Payments are handled securely by Dodo Payments.
      </Text>

      <Text style={[styles.section, { color: colors.muted }]}>Activity</Text>
      <View style={card}>
        {activity.length ? activity.map((item, index) => (
          <View key={item.id} style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
            <View style={[styles.rowIcon, { backgroundColor: item.kind === "credit" ? colors.accentSoft : colors.surfaceMuted }]}>
              <Ionicons
                name={item.kind === "credit" ? "add-outline" : item.kind === "pending" ? "hourglass-outline" : "remove-circle-outline"}
                size={16}
                color={item.kind === "credit" ? colors.accent : colors.muted}
              />
            </View>
            <View style={styles.flex}>
              <Text numberOfLines={1} style={[styles.rowTitle, { color: colors.ink }]}>{item.title}</Text>
              <Text style={[styles.rowMeta, { color: colors.muted }]}>
                {activityDate(item.createdAt)}{item.kind === "pending" ? " · processing" : ""}
              </Text>
            </View>
            <Text style={[styles.rowAmount, { color: item.amount > 0 ? colors.accent : colors.ink }]}>
              {formatTokens(item.amount, { sign: true })}
            </Text>
          </View>
        )) : (
          <Text style={[styles.body, { color: colors.muted }]}>Charges for each conversation will appear here.</Text>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.sm },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  card: { borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth, padding: spacing.md },
  center: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xl },
  bigIcon: { width: 60, height: 60, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  signInTitle: { fontFamily: fonts.display, fontSize: 30, textAlign: "center" },
  body: { fontSize: typeScale.body, lineHeight: 22 },
  primary: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs, minHeight: 52, borderRadius: radii.sm, alignSelf: "stretch", marginTop: spacing.sm },
  primaryText: { fontSize: typeScale.bodyLarge, fontWeight: "800" },
  balanceCard: { borderRadius: radii.lg, borderWidth: 1, padding: spacing.lg, gap: 2 },
  balanceEyebrow: { fontSize: 12, fontWeight: "500" },
  balanceRow: { flexDirection: "row", alignItems: "baseline", gap: spacing.xs },
  balance: { fontFamily: fonts.display, fontSize: 56, lineHeight: 64 },
  balanceUnit: { fontSize: typeScale.bodyLarge, fontWeight: "500" },
  balanceMeta: { fontSize: typeScale.body },
  lowPill: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm },
  lowText: { fontSize: 14, fontWeight: "500" },
  notice: { flexDirection: "row", alignItems: "center", gap: spacing.xs, borderRadius: radii.md, padding: spacing.sm },
  noticeText: { flex: 1, fontSize: 14, fontWeight: "700" },
  section: { fontSize: 11, fontWeight: "800", marginTop: spacing.md, marginLeft: spacing.xs },
  packs: { flexDirection: "row", gap: spacing.xs },
  pack: { flex: 1, borderRadius: radii.lg, borderWidth: 1.5, paddingHorizontal: spacing.sm, paddingTop: spacing.lg, paddingBottom: spacing.sm, alignItems: "center" },
  bestTag: { position: "absolute", top: -9, borderRadius: radii.sm, paddingHorizontal: 8, paddingVertical: 2 },
  bestText: { fontSize: 9, fontWeight: "900" },
  packCredit: { fontFamily: fonts.display, fontSize: 30 },
  packLabel: { fontSize: 12, fontWeight: "700" },
  packPrice: { alignSelf: "stretch", minHeight: 36, borderRadius: radii.sm, alignItems: "center", justifyContent: "center", marginTop: spacing.sm },
  packPriceText: { fontSize: 13.5, fontWeight: "800" },
  footnote: { fontSize: 12, lineHeight: 17, marginHorizontal: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 11 },
  rowIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: typeScale.body, fontWeight: "700" },
  rowMeta: { fontSize: 12, marginTop: 1 },
  rowAmount: { fontSize: typeScale.body, fontWeight: "800" },
});
