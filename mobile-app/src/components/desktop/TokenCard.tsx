import { usePathname, useRouter } from "expo-router";
import { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useAuthStore } from "../../store/useAuthStore";
import { useWalletStore } from "../../store/useWalletStore";
import { useAppTheme } from "../../theme";
import { formatTokens, minutesLabel } from "../../utils/money";
import { Text } from "../Text";

const REFRESH_MS = 5 * 60_000;

/**
 * Desktop sidebar: the token balance as one compact row, like the rows around
 * it. "7,773 tokens · ≈ 20 h of conversations"; the whole row opens the
 * Wallet, where top-ups happen. Low balance turns it red.
 */
export function TokenCard() {
  const router = useRouter();
  const pathname = usePathname();
  const { colors } = useAppTheme();
  const status = useAuthStore((state) => state.status);
  const wallet = useWalletStore((state) => state.wallet);
  const refresh = useWalletStore((state) => state.refresh);
  const signedIn = status === "signedIn";
  const active = pathname.startsWith("/wallet");

  // Keep the number fresh: on sign-in, every few minutes, and after leaving the Wallet.
  useEffect(() => {
    if (!signedIn) return;
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [signedIn, refresh]);
  useEffect(() => {
    if (signedIn && !active) void refresh();
  }, [active, signedIn, refresh]);

  // No cloud in this build: nothing is billed, so there's no balance to show.
  if (status === "unavailable" || status === "loading") return null;

  const low = signedIn && Boolean(wallet?.lowBalance);
  const tint = low ? colors.danger : colors.accent;
  const title = !signedIn ? "Get 5,000 free tokens" : wallet ? formatTokens(wallet.balanceMicros) : "Tokens";
  const sub = !signedIn ? "Sign in with Google"
    : !wallet ? "Checking balance…"
    : low ? "Running low · top up"
    : minutesLabel(wallet.minutesLeft);
  const label = signedIn ? `${title}, ${sub}. Open wallet to top up` : "Sign in. New accounts get 5,000 free tokens";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.navigate((signedIn ? "/wallet" : "/cloud") as never)}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.row,
        low && { backgroundColor: colors.dangerSoft },
        !low && (active || hovered) && { backgroundColor: colors.surfaceMuted },
      ]}
    >
      <TokenGlyph color={tint} />
      <View style={styles.copy}>
        <Text numberOfLines={1} style={[styles.title, { color: low ? colors.danger : colors.ink }]}>{title}</Text>
        <Text numberOfLines={1} style={[styles.sub, { color: low ? colors.danger : colors.faint }]}>{sub}</Text>
      </View>
    </Pressable>
  );
}

/** Two stacked coins, drawn with views so it inherits the theme colour. */
function TokenGlyph({ color }: { color: string }) {
  return (
    <View style={styles.glyph}>
      <View style={[styles.coin, { borderColor: color, top: 0 }]} />
      <View style={[styles.coin, { borderColor: color, top: 4 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 44, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10 },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 13 },
  sub: { fontSize: 10, marginTop: 1 },
  glyph: { width: 14, height: 12 },
  coin: { position: "absolute", left: 0, width: 14, height: 8, borderRadius: 7, borderWidth: 1.4 },
});
