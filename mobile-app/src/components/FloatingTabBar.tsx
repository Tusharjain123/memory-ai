import { Ionicons } from "@expo/vector-icons";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { spacing, useAppTheme } from "../theme";
import { desktopInvoke, isDesktop } from "../platform/desktop";

/** Height of the docked bar itself (without the bottom inset). */
export const TAB_BAR_HEIGHT = 64;
/** How far the Record button rises above the bar. */
export const RECORD_LIFT = 12;

type IconName = keyof typeof Ionicons.glyphMap;

const TAB_ICONS: Record<string, { label: string; icon: IconName; active: IconName }> = {
  index: { label: "Today", icon: "today-outline", active: "today-outline" },
  people: { label: "People", icon: "people-outline", active: "people-outline" },
  memories: { label: "Memories", icon: "library-outline", active: "library-outline" },
  ask: { label: "Ask", icon: "search-outline", active: "search-outline" },
};

/** Space a tab screen should leave at the bottom so content clears the bar. */
export function useTabBarClearance(): number {
  const insets = useSafeAreaInsets();
  // Desktop uses a sidebar, so there is no bar to clear.
  if (isDesktop()) return spacing.xl;
  return TAB_BAR_HEIGHT + insets.bottom + spacing.md;
}

/**
 * Docked tab bar (1px line on top, no shadow) with the Record button in the middle. Custom options:
 * `tabBarHidden` hides the whole bar (Home's first-run guide) and `tabHidden`
 * hides one tab (Calendar in builds without cloud config).
 */
export function FloatingTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const focused = state.routes[state.index];
  const focusedOptions = focused ? (descriptors[focused.key]?.options as { tabBarHidden?: boolean } | undefined) : undefined;
  if (focusedOptions?.tabBarHidden) return null;

  const visible = state.routes.filter((route) => {
    const options = descriptors[route.key]?.options as { tabHidden?: boolean } | undefined;
    return Boolean(TAB_ICONS[route.name]) && !options?.tabHidden;
  });
  const middle = Math.ceil(visible.length / 2);

  const renderTab = (route: (typeof state.routes)[number]) => {
    const meta = TAB_ICONS[route.name]!;
    const isFocused = focused?.key === route.key;
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: isFocused }}
        accessibilityLabel={meta.label}
        onPress={() => {
          const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
          if (!isFocused && !event.defaultPrevented) {
            void Haptics.selectionAsync();
            navigation.navigate(route.name, route.params);
          }
        }}
        style={styles.tab}
      >
        <Ionicons name={isFocused ? meta.active : meta.icon} size={22} color={isFocused ? colors.accent : colors.faint} />
        <Text style={[styles.label, { color: isFocused ? colors.accent : colors.faint }]}>{meta.label}</Text>
      </Pressable>
    );
  };

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: insets.bottom, backgroundColor: colors.background, borderTopColor: colors.line }]}>
      <View style={styles.bar}>
        {visible.slice(0, middle).map(renderTab)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Record"
          onPress={() => {
            if (isDesktop()) {
              // Desktop records meetings (mic + computer audio) in the recorder window.
              void desktopInvoke("open_recorder").catch(() => router.push("/record"));
              return;
            }
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            router.push("/record");
          }}
          style={({ pressed }) => [styles.record, { backgroundColor: pressed ? colors.accentPressed : colors.accent }]}
        >
          <Ionicons name="mic-outline" size={26} color={colors.onAccent} />
        </Pressable>
        {visible.slice(middle).map(renderTab)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopWidth: 1 },
  bar: {
    height: TAB_BAR_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingHorizontal: spacing.xs,
  },
  tab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3, height: "100%" },
  label: { fontSize: 12, fontWeight: "500" },
  record: {
    width: 56,
    height: 56,
    borderRadius: 28,
    marginTop: -RECORD_LIFT,
    marginHorizontal: spacing.xs,
    alignItems: "center",
    justifyContent: "center",
  },
});
