import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TAB_BAR_HEIGHT } from "../../src/components/FloatingTabBar";
import { isDesktop } from "../../src/platform/desktop";
import { useAppTheme } from "../../src/theme";
import AskScreen from "../search";

/** Ask as a tab: the same screen as /search, kept clear of the docked tab bar. */
export default function AskTab() {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const desktop = isDesktop();
  const tabBarSpace = desktop ? 0 : TAB_BAR_HEIGHT + insets.bottom;
  return (
    <View
      style={{
        flex: 1,
        paddingTop: insets.top + (desktop ? 24 : 8),
        // The tab bar is absolutely positioned; reserve its height so the question box stays visible.
        paddingBottom: tabBarSpace,
        backgroundColor: colors.background,
      }}
    >
      {/* The composer sits above the tab bar's space; it must land on the keyboard, not that far above it. */}
      <AskScreen bottomInset={tabBarSpace} />
    </View>
  );
}
