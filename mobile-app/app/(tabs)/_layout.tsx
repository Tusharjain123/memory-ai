import { Tabs } from "expo-router";
import { FloatingTabBar } from "../../src/components/FloatingTabBar";
import { isDesktop } from "../../src/platform/desktop";
import { useAppTheme } from "../../src/theme";

/**
 * Mobile: Today, People, Record (centre), Memories, Ask. Calendar opens from
 * Today's header. Desktop has a sidebar instead (see src/components/desktop).
 */
export default function TabsLayout() {
  const { colors } = useAppTheme();
  return (
    <Tabs
      tabBar={(props) => (isDesktop() ? null : <FloatingTabBar {...props} />)}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="people" />
      <Tabs.Screen name="memories" />
      <Tabs.Screen name="ask" />
      <Tabs.Screen name="calendar" options={{ href: null }} />
    </Tabs>
  );
}
