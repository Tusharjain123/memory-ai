import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { setCommitmentReminder } from "../db/commitments";
import { isDesktop } from "../platform/desktop";
import { requestNotificationPermission } from "../services/notifications";
import { radii, spacing, useAppTheme } from "../theme";
import { formatReminder, parseClock, reminderAt, reminderDays, reminderPresets } from "../utils/reminderTime";
import { BottomSheet } from "./BottomSheet";
import { Text, TextInput } from "./Text";

export type ReminderTarget = { id: string; text: string; remindAt: string | null };

const TIMES = ["9:00", "12:00", "15:00", "18:00", "20:00"];

/**
 * "Remind me" for one promise: quick choices, or pick a day and time. The
 * reminder syncs to every device; the first one asks for notification
 * permission (saving still works if it's refused, and says so).
 */
export function ReminderSheet({ target, onClose, onSaved }: { target: ReminderTarget | null; onClose: () => void; onSaved: () => void }) {
  return (
    <BottomSheet visible={target !== null} onClose={onClose} header={target ? <Header target={target} /> : null}>
      {target ? <Body target={target} onClose={onClose} onSaved={onSaved} /> : null}
    </BottomSheet>
  );
}

function Header({ target }: { target: ReminderTarget }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>Remind me</Text>
      <Text numberOfLines={2} style={[styles.subtitle, { color: colors.muted }]}>{target.text}</Text>
    </View>
  );
}

function Body({ target, onClose, onSaved }: { target: ReminderTarget; onClose: () => void; onSaved: () => void }) {
  const { colors } = useAppTheme();
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState(1);
  const [time, setTime] = useState("9:00");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [now] = useState(() => new Date());

  useEffect(() => { setNote(null); }, [target.id]);

  async function save(when: Date | null): Promise<void> {
    if (busy) return;
    if (when && when.getTime() <= Date.now()) {
      setNote("Pick a time in the future.");
      return;
    }
    setBusy(true);
    try {
      await setCommitmentReminder(target.id, when ? when.toISOString() : null);
      onSaved();
      if (when && !(await requestNotificationPermission())) {
        setNote(isDesktop()
          ? "Saved. Notifications are off for Reweave; allow them in System Settings → Notifications to get this reminder here."
          : "Saved. Notifications are off for Reweave; allow them in your phone's settings to get this reminder here.");
        return;
      }
      onClose();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "Couldn’t save the reminder.");
    } finally {
      setBusy(false);
    }
  }

  const clock = parseClock(time);
  const custom = clock ? reminderAt(day, clock.hours, clock.minutes, now) : null;

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      {target.remindAt ? (
        <View style={[styles.current, { backgroundColor: colors.accentSoft }]}>
          <Ionicons name="notifications-outline" size={16} color={colors.accent} />
          <Text style={[styles.currentText, { color: colors.ink }]}>Reminder set for {formatReminder(target.remindAt, now)}</Text>
        </View>
      ) : null}

      {!picking ? (
        <>
          {reminderPresets(now).map((preset) => (
            <Pressable key={preset.key} accessibilityRole="button" disabled={busy} onPress={() => void save(preset.at)}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.option, { borderColor: colors.line }, (pressed || hovered) && { backgroundColor: colors.surfaceMuted }]}>
              <Ionicons name="time-outline" size={18} color={colors.muted} />
              <Text style={[styles.optionText, { color: colors.ink }]}>{preset.label}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" onPress={() => setPicking(true)}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.option, { borderColor: colors.line }, (pressed || hovered) && { backgroundColor: colors.surfaceMuted }]}>
            <Ionicons name="calendar-outline" size={18} color={colors.muted} />
            <Text style={[styles.optionText, { color: colors.ink }]}>Pick a date & time</Text>
          </Pressable>
        </>
      ) : (
        <View style={styles.picker}>
          <Text style={[styles.label, { color: colors.muted }]}>Day</Text>
          <View style={styles.chips}>
            {reminderDays(now).map((option) => (
              <Chip key={option.key} label={option.label} selected={day === option.offset} onPress={() => setDay(option.offset)} />
            ))}
          </View>
          <Text style={[styles.label, { color: colors.muted }]}>Time</Text>
          <View style={styles.chips}>
            {TIMES.map((value) => <Chip key={value} label={value} selected={time === value} onPress={() => setTime(value)} />)}
          </View>
          <TextInput
            accessibilityLabel="Time"
            value={time}
            onChangeText={setTime}
            placeholder="e.g. 9:30 or 6 pm"
            placeholderTextColor={colors.faint}
            style={[styles.input, { color: colors.ink, borderColor: clock ? colors.line : colors.danger, backgroundColor: colors.background }]}
          />
          <Pressable accessibilityRole="button" disabled={!custom || busy} onPress={() => custom && void save(custom)}
            style={[styles.primary, { backgroundColor: colors.accent }, (!custom || busy) && { opacity: 0.45 }]}>
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>
              {custom ? `Remind me ${formatReminder(custom.toISOString(), now)}` : "Enter a time like 9:30"}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setPicking(false)} hitSlop={8}>
            <Text style={[styles.link, { color: colors.muted }]}>Back to quick choices</Text>
          </Pressable>
        </View>
      )}

      {target.remindAt ? (
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void save(null)} hitSlop={8} style={styles.remove}>
          <Ionicons name="notifications-off-outline" size={16} color={colors.danger} />
          <Text style={[styles.link, { color: colors.danger }]}>Remove reminder</Text>
        </Pressable>
      ) : null}
      {note ? <Text accessibilityLiveRegion="polite" style={[styles.note, { color: colors.muted }]}>{note}</Text> : null}
    </ScrollView>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
      style={[styles.chip, { borderColor: selected ? colors.accent : colors.line, backgroundColor: selected ? colors.accentSoft : "transparent" }]}>
      <Text style={[styles.chipText, { color: selected ? colors.ink : colors.muted }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingRight: spacing.lg + 36, gap: 4 },
  title: { fontSize: 17, fontWeight: "600" },
  subtitle: { fontSize: 13, lineHeight: 18 },
  body: { padding: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs },
  current: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: radii.md, padding: spacing.sm, marginBottom: spacing.xs },
  currentText: { flex: 1, fontSize: 13 },
  option: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing.sm, borderWidth: 1, borderRadius: radii.md, paddingHorizontal: spacing.md },
  optionText: { fontSize: 14 },
  picker: { gap: spacing.sm },
  label: { fontSize: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { fontSize: 12 },
  input: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: spacing.md, height: 44, fontSize: 14 },
  primary: { minHeight: 46, borderRadius: radii.md, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.md },
  primaryText: { fontSize: 14, fontWeight: "600" },
  link: { fontSize: 13, fontWeight: "500" },
  remove: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm, alignSelf: "flex-start" },
  note: { fontSize: 12, lineHeight: 18, marginTop: spacing.xs },
});
