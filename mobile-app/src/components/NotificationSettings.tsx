import { openSystemSettings } from "../utils/openExternal";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { useCallback, useState, type ComponentProps } from "react";
import { Linking, Platform, Pressable, StyleSheet, Switch, View } from "react-native";
import { isDesktop } from "../platform/desktop";
import { getNotificationPermission, requestNotificationPermission, type NotificationPermission } from "../services/notifications";
import { useNotificationPrefs, type NotificationPrefs } from "../store/useNotificationPrefs";
import { radii, shadows, spacing, useAppTheme } from "../theme";
import { Text } from "./Text";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** Settings → Notifications: what this device shows, plus the system permission. */
export function NotificationSettings() {
  const { colors, isDark } = useAppTheme();
  const prefs = useNotificationPrefs((state) => state.prefs);
  const update = useNotificationPrefs((state) => state.update);
  const [permission, setPermission] = useState<NotificationPermission | null>(null);

  useFocusEffect(useCallback(() => {
    void getNotificationPermission().then(setPermission).catch(() => setPermission(null));
  }, []));

  // Android 12+: without "Alarms & reminders" the system may deliver a reminder up
  // to an hour late (it batches inexact alarms). Newer Android doesn't grant it by default.
  const needsExactAlarms = Platform.OS === "android" && Number(Platform.Version) >= 31;
  function openAlarmSettings(): void {
    void Linking.sendIntent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM")
      .catch(() => openSystemSettings())
      .catch(() => undefined);
  }

  async function turnOn(): Promise<void> {
    if (await requestNotificationPermission()) setPermission("granted");
    else {
      setPermission("denied");
      if (!isDesktop()) void openSystemSettings().catch(() => undefined);
    }
  }

  type ToggleKey = Exclude<keyof NotificationPrefs, "meetingLeadMin">;
  const toggles: Array<{ key: ToggleKey; icon: IconName; title: string; body: string }> = [
    { key: "reminders", icon: "notifications-outline", title: "Promise reminders", body: "At the time you set on a promise" },
    { key: "memoryReady", icon: "sparkles-outline", title: "Memory is ready", body: "When a recording or meeting finishes processing" },
    { key: "reviewItems", icon: "checkbox-outline", title: "Items to review", body: "Include new promises and facts waiting for you" },
    // Phone recordings only; the desktop records online meetings, and the bot leaves on its own.
    ...(isDesktop() ? [] : [{ key: "quietRecording" as ToggleKey, icon: "mic-off-outline" as IconName, title: "Recording goes quiet", body: "Ask if the meeting is over when no one has spoken for a few minutes. It never stops on its own." }]),
    { key: "meetingSoon", icon: "videocam-outline", title: "Meeting starting soon", body: "From your Google Calendar, with record and bot options" },
  ];

  return (
    <View style={styles.section}>
      <Text style={[styles.groupTitle, { color: colors.muted }]}>Notifications</Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }, !isDark && shadows.card]}>
        {permission && permission !== "granted" ? (
          <View style={[styles.row, styles.border, { borderBottomColor: colors.line, backgroundColor: colors.dangerSoft }]}>
            <Ionicons name="notifications-off-outline" size={20} color={colors.danger} />
            <View style={styles.copy}>
              <Text style={[styles.title, { color: colors.ink }]}>Notifications are off</Text>
              <Text style={[styles.body, { color: colors.muted }]}>
                {isDesktop() ? "Allow Reweave in System Settings → Notifications." : "Allow Reweave to send notifications."}
              </Text>
            </View>
            <Pressable accessibilityRole="button" onPress={() => void turnOn()} hitSlop={8}>
              <Text style={[styles.link, { color: colors.accent }]}>Turn on</Text>
            </Pressable>
          </View>
        ) : null}
        {needsExactAlarms && permission === "granted" ? (
          <View style={[styles.row, styles.border, { borderBottomColor: colors.line }]}>
            <Ionicons name="alarm-outline" size={20} color={colors.accent} />
            <View style={styles.copy}>
              <Text style={[styles.title, { color: colors.ink }]}>Reminders on time</Text>
              <Text style={[styles.body, { color: colors.muted }]}>
                Allow “Alarms & reminders” for Reweave, or Android may deliver reminders and meeting alerts late.
              </Text>
            </View>
            <Pressable accessibilityRole="button" onPress={openAlarmSettings} hitSlop={8}>
              <Text style={[styles.link, { color: colors.accent }]}>Allow</Text>
            </Pressable>
          </View>
        ) : null}
        {toggles.map((toggle, index) => (
          <View key={toggle.key} style={[styles.row, (index < toggles.length - 1 || prefs.meetingSoon) && [styles.border, { borderBottomColor: colors.line }]]}>
            <Ionicons name={toggle.icon} size={20} color={colors.accent} />
            <View style={styles.copy}>
              <Text style={[styles.title, { color: colors.ink }]}>{toggle.title}</Text>
              <Text style={[styles.body, { color: colors.muted }]}>{toggle.body}</Text>
            </View>
            <Switch
              accessibilityLabel={toggle.title}
              value={prefs[toggle.key]}
              onValueChange={(value) => void update({ [toggle.key]: value })}
              trackColor={{ false: colors.line, true: colors.sage }}
              // A light knob reads on both the light and dark tracks.
              thumbColor="#FBF8F1"
              // Web (desktop) has its own "on" knob colour; keep it on brand.
              {...({ activeThumbColor: "#FBF8F1" } as object)}
            />
          </View>
        ))}
        {prefs.meetingSoon ? (
          <View style={[styles.row, styles.leadRow]}>
            <Ionicons name="time-outline" size={20} color={colors.muted} style={styles.leadIcon} />
            {/* Title above the choices, so neither gets squeezed on a phone. */}
            <View style={[styles.copy, styles.leadCopy]}>
            <Text style={[styles.title, { color: colors.ink }]}>Alert before a meeting</Text>
            <View style={styles.chips}>
              {([2, 5, 10] as const).map((minutes) => {
                const selected = prefs.meetingLeadMin === minutes;
                return (
                  <Pressable key={minutes} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => void update({ meetingLeadMin: minutes })}
                    style={[styles.chip, { borderColor: selected ? colors.accent : colors.line, backgroundColor: selected ? colors.accentSoft : "transparent" }]}>
                    <Text style={[styles.chipText, { color: selected ? colors.ink : colors.muted }]}>{minutes} min</Text>
                  </Pressable>
                );
              })}
            </View>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.xs, marginTop: spacing.lg },
  groupTitle: { fontSize: 11, fontWeight: "600", marginLeft: spacing.xs },
  card: { borderWidth: 1, borderRadius: radii.lg, overflow: "hidden" },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  border: { borderBottomWidth: StyleSheet.hairlineWidth },
  copy: { flex: 1 },
  title: { fontSize: 14, fontWeight: "600" },
  body: { fontSize: 12, marginTop: 2 },
  link: { fontSize: 13, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  leadRow: { alignItems: "flex-start" },
  leadIcon: { marginTop: 1 },
  leadCopy: { gap: spacing.xs },
  chip: { borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 6 },
  chipText: { fontSize: 12 },
});
