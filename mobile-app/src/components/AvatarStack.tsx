import { StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { pastelFor, useAppTheme } from "../theme";

export function personInitials(name: string): string {
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

/** Stable brand tint (rust, olive or ink) so the same person keeps the same colour. */
export function avatarColors(seed: string, isDark = false): { background: string; ink: string } {
  const tint = pastelFor(seed, isDark);
  return { background: tint.soft, ink: tint.ink };
}

/** Overlapping initials, "+N" when there are more. */
export function AvatarStack({ names, max = 3, size = 26 }: { names: string[]; max?: number; size?: number }) {
  const { colors, isDark } = useAppTheme();
  if (!names.length) return null;
  const shown = names.slice(0, max);
  const extra = names.length - shown.length;
  return (
    <View style={styles.row} accessibilityLabel={`${names.length} people`}>
      {shown.map((name, index) => {
        const tint = avatarColors(name, isDark);
        return (
          <View
            key={`${name}-${index}`}
            style={[
              styles.avatar,
              { width: size, height: size, borderRadius: size / 2, backgroundColor: tint.background, borderColor: colors.surface },
              index > 0 && { marginLeft: -size * 0.32 },
            ]}
          >
            <Text style={[styles.text, { color: tint.ink, fontSize: size * 0.38 }]}>{personInitials(name)}</Text>
          </View>
        );
      })}
      {extra > 0 ? (
        <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.ink, borderColor: colors.surface, marginLeft: -size * 0.32 }]}>
          <Text style={[styles.text, { color: colors.background, fontSize: size * 0.36 }]}>+{extra}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  avatar: { borderWidth: 2, alignItems: "center", justifyContent: "center" },
  text: { fontWeight: "800" },
});
