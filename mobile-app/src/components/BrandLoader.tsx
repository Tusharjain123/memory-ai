import { ActivityIndicator, StyleSheet, View } from "react-native";
import { APP_NAME } from "../config/brand";
import { spacing, useAppTheme } from "../theme";
import { Mark } from "./Mark";
import { Text } from "./Text";

/** Loading screen: the mark, the name and a quiet spinner. No effects. */
export function BrandLoader({ label = "Loading", size = 56 }: { label?: string; size?: number }) {
  const { colors } = useAppTheme();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} style={[styles.page, { backgroundColor: colors.background }]}>
      <Mark size={size} />
      <Text style={[styles.name, { color: colors.ink }]}>{APP_NAME}</Text>
      <ActivityIndicator color={colors.muted} style={styles.spinner} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.xs },
  name: { fontSize: 22, lineHeight: 28, fontWeight: "600" },
  spinner: { marginTop: spacing.md },
});
