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
  return (
    <View
      style={{
        flex: 1,
        paddingTop: insets.top + (desktop ? 24 : 8),
        // The tab bar is absolutely positioned; reserve its height so the question box stays visible.
        paddingBottom: desktop ? 0 : TAB_BAR_HEIGHT + insets.bottom,
        backgroundColor: colors.background,
      }}
    >
      <AskScreen />
    </View>
  );
}
