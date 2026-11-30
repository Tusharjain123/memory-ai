import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { CommitmentStatus } from "../contracts";
import { setCommitmentStatus } from "../db/commitments";
import { useAppTheme } from "../theme";
import { formatReminder } from "../utils/reminderTime";
import { Text } from "./Text";

/** How long a just-completed promise stays in the list with an Undo. */
export const UNDO_MS = 5_000;

/**
 * Tick a promise done in place: it shows as done with an Undo for a few
 * seconds, then the list reloads without it. Undo restores the previous
 * status (and with it any reminder).
 */
export function useCompleteWithUndo(reload: () => void) {
  const [done, setDone] = useState<Record<string, CommitmentStatus>>({});
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => () => { for (const timer of timers.current.values()) clearTimeout(timer); }, []);

  const complete = useCallback(async (id: string, previous: CommitmentStatus) => {
    await setCommitmentStatus(id, "completed");
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setDone((current) => ({ ...current, [id]: previous }));
    clearTimeout(timers.current.get(id));
    timers.current.set(id, setTimeout(() => {
      timers.current.delete(id);
      setDone((current) => {
        const { [id]: _gone, ...rest } = current;
        return rest;
      });
      reload();
    }, UNDO_MS));
  }, [reload]);

  const undo = useCallback(async (id: string) => {
    const previous = done[id];
    if (!previous) return;
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    await setCommitmentStatus(id, previous);
    setDone((current) => {
      const { [id]: _gone, ...rest } = current;
      return rest;
    });
    reload();
  }, [done, reload]);

  return { isDone: (id: string) => id in done, complete, undo };
}

/** The round checkbox in front of a promise. */
export function PromiseCheck({ done, label, onPress }: { done: boolean; label: string; onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      aria-checked={done}
      accessibilityLabel={done ? `Done: ${label}` : `Mark done: ${label}`}
      hitSlop={10}
      onPress={onPress}
      style={styles.check}
    >
      <Ionicons name={done ? "checkmark-circle" : "ellipse-outline"} size={22} color={done ? colors.sage : colors.danger} />
    </Pressable>
  );
}

/** Bell after a promise: opens "Remind me"; shows the time when one is set. */
export function ReminderBell({ remindAt, onPress }: { remindAt: string | null; onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={remindAt ? `Reminder ${formatReminder(remindAt)}. Change reminder` : "Remind me"}
      hitSlop={10}
      onPress={onPress}
      style={styles.bell}
    >
      <Ionicons name={remindAt ? "notifications" : "notifications-outline"} size={18} color={remindAt ? colors.accent : colors.faint} />
    </Pressable>
  );
}

/** "Undo" shown in place of the bell while a promise is freshly done. */
export function UndoButton({ onPress }: { onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Undo" hitSlop={10} onPress={onPress} style={styles.undo}>
      <Text style={[styles.undoText, { color: colors.accent }]}>Undo</Text>
    </Pressable>
  );
}

/** Small "🔔 Tomorrow 9:00" line under a promise. */
export function ReminderLabel({ remindAt }: { remindAt: string | null }) {
  const { colors } = useAppTheme();
  if (!remindAt) return null;
  const overdue = Date.parse(remindAt) < Date.now();
  return (
    <View style={styles.label}>
      <Ionicons name="notifications-outline" size={12} color={overdue ? colors.faint : colors.accent} />
      <Text style={[styles.labelText, { color: overdue ? colors.faint : colors.accent }]}>{formatReminder(remindAt)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  check: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  bell: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  undo: { minWidth: 44, height: 32, alignItems: "center", justifyContent: "center" },
  undoText: { fontSize: 13, fontWeight: "600" },
  label: { flexDirection: "row", alignItems: "center", gap: 4 },
  labelText: { fontSize: 12 },
});
