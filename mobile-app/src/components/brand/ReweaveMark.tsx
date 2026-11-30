import { Image, Platform, StyleSheet, View, type ViewStyle } from "react-native";
import { useAppTheme } from "../../theme";
import { Text } from "../Text";

// The Reweave logo: the same artwork as the website (web/public/icon-512.png),
// shown as an image so the app and the site always match.
const LOGO = require("../../../assets/brand/reweave-logo.png") as number;

export function ReweaveMark({ size = 28 }: { size?: number; /** @deprecated the logo always has its tile */ tile?: boolean }) {
  return (
    <Image
      source={LOGO}
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.22) }}
    />
  );
}

/** The R tile + "Reweave" in Sora, "weave" in the rust thread colour (as on the website). */
export function Wordmark({ size = 20, style }: { size?: number; style?: ViewStyle }) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.row, style]} accessibilityRole="header" accessibilityLabel="Reweave">
      <ReweaveMark size={Math.round(size * 1.45)} />
      <Text style={[styles.word, { fontSize: size, color: colors.ink, letterSpacing: -0.04 * size }]}>
        Re<Text style={[styles.word, { fontSize: size, color: colors.accent, letterSpacing: -0.04 * size }]}>weave</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 7 },
  // Web registers Sora as one variable family; native loads the 600 file by name.
  word: Platform.OS === "web" ? { fontFamily: "Sora", fontWeight: "600" } : { fontFamily: "Sora_600SemiBold" },
});
