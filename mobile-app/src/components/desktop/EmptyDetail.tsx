import { StyleSheet, View } from "react-native";
import { useAppTheme } from "../../theme";
import { ReweaveMark } from "../brand/ReweaveMark";
import { Text } from "../Text";
import { formatKeys, shortcut } from "./shortcuts";

/** Desktop detail pane before anything is picked from the list. */
export function EmptyDetail({ title, body }: { title: string; body: string }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.wrap}>
      <ReweaveMark size={56} />
      <Text style={[styles.title, { color: colors.ink }]}>{title}</Text>
      <Text style={[styles.body, { color: colors.muted }]}>{body}</Text>
      <View style={[styles.keys, { borderColor: colors.line, backgroundColor: colors.surface }]}>
        <Text style={[styles.key, { color: colors.faint }]}>
          {`${formatKeys(shortcut("palette").keys)} search · ${formatKeys(shortcut("record").keys)} record · ${formatKeys(shortcut("help").keys)} all shortcuts`}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 32 },
  title: { fontSize: 16, fontWeight: "600", marginTop: 8 },
  body: { fontSize: 13, lineHeight: 20, textAlign: "center", maxWidth: 340 },
  keys: { marginTop: 10, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  key: { fontSize: 11 },
});
