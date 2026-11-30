import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";
import { usePlanTier, useUpgrade } from "../../services/plan";
import { useWalletStore } from "../../store/useWalletStore";
import { radii, useAppTheme } from "../../theme";
import { Text } from "../Text";

/** Sidebar invitation to Pro. Free accounts only; hidden on Pro or while the plan is unknown. */
export function UpgradeCard() {
  const { colors } = useAppTheme();
  const tier = usePlanTier();
  const price = useWalletStore((state) => state.wallet?.plan?.priceLabel ?? null);
  if (tier !== "free") return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Upgrade to Reweave Pro${price ? `, ${price}` : ""}`}
      onPress={() => useUpgrade.getState().open("plan")}
      style={({ hovered, pressed }: { pressed: boolean; hovered?: boolean }) => [
        styles.card,
        { backgroundColor: colors.accentSoft, borderColor: colors.accent },
        (hovered || pressed) && { opacity: 0.9 },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: colors.accent }]}>
        <Ionicons name="sparkles" size={13} color={colors.onAccent} />
      </View>
      <View style={styles.copy}>
        <Text style={[styles.title, { color: colors.ink }]}>Upgrade to Pro</Text>
        <Text numberOfLines={1} style={[styles.sub, { color: colors.muted }]}>Sync, bot, folders</Text>
      </View>
      <Ionicons name="chevron-forward" size={14} color={colors.accent} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: radii.lg, paddingHorizontal: 10, paddingVertical: 9 },
  icon: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 13, fontWeight: "600" },
  sub: { fontSize: 10, marginTop: 1 },
});
