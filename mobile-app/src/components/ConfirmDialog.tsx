import { useEffect, type ReactNode } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { create } from "zustand";
import { isDesktop } from "../platform/desktop";
import { radii, spacing, useAppTheme } from "../theme";
import { BottomSheet } from "./BottomSheet";
import { Text } from "./Text";

export type ConfirmButton = { text: string; style?: "cancel" | "destructive" | "default"; onPress?: () => void };
type Pending = { title: string; body: string; buttons: ConfirmButton[] };

/** Dialogs waiting to be shown on desktop (one at a time, in order). */
const useAlertQueue = create<{ queue: Pending[]; push: (item: Pending) => void; shift: () => void }>((set) => ({
  queue: [],
  push: (item) => set((state) => ({ queue: [...state.queue, item] })),
  shift: () => set((state) => ({ queue: state.queue.slice(1) })),
}));

/**
 * Drop-in for Alert.alert that works everywhere. The phone shows the native
 * alert; the desktop app has no native alerts (Alert.alert silently does
 * nothing there), so it shows a Reweave dialog with the same title, text and
 * buttons via <AlertHost /> (mounted once in the root layout). Callable from
 * anywhere, including stores.
 */
export function appAlert(title: string, message?: string, buttons?: ConfirmButton[]): void {
  if (!isDesktop()) {
    Alert.alert(title, message, buttons);
    return;
  }
  useAlertQueue.getState().push({
    title,
    body: message ?? "",
    buttons: buttons?.length ? buttons : [{ text: "OK", style: "default" }],
  });
}

/** Hook form kept for screens that want it; same behaviour as appAlert. */
export function useConfirm(): { confirm: (title: string, body: string, buttons: ConfirmButton[]) => void; dialog: ReactNode } {
  return { confirm: appAlert, dialog: null };
}

/** Desktop: renders queued dialogs. Mount once near the root. */
export function AlertHost() {
  const pending = useAlertQueue((state) => state.queue[0] ?? null);
  const shift = useAlertQueue((state) => state.shift);
  if (!isDesktop()) return null;
  return <ConfirmSheet pending={pending} onClose={shift} />;
}

function ConfirmSheet({ pending, onClose }: { pending: Pending | null; onClose: () => void }) {
  const { colors } = useAppTheme();
  const cancel = pending?.buttons.find((button) => button.style === "cancel");
  const actions = pending?.buttons.filter((button) => button.style !== "cancel") ?? [];

  // Enter runs the main action, Escape cancels (BottomSheet handles Escape → onClose).
  useEffect(() => {
    if (!pending || typeof window === "undefined") return;
    const main = actions[actions.length - 1];
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" && main) {
        event.preventDefault();
        onClose();
        main.onPress?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, actions, onClose]);

  return (
    <BottomSheet
      visible={pending !== null}
      onClose={() => { cancel?.onPress?.(); onClose(); }}
      header={pending ? <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{pending.title}</Text> : null}
    >
      {pending ? (
        <View style={styles.body}>
          {pending.body ? <Text style={[styles.text, { color: colors.muted }]}>{pending.body}</Text> : null}
          <View style={styles.buttons}>
            {cancel ? (
              <Pressable accessibilityRole="button" onPress={() => { onClose(); cancel.onPress?.(); }}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.button, { borderColor: colors.line }, hovered && { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[styles.buttonText, { color: colors.ink }]}>{cancel.text}</Text>
              </Pressable>
            ) : null}
            {actions.map((action, index) => {
              const destructive = action.style === "destructive";
              const primary = index === actions.length - 1;
              return (
                <Pressable key={`${action.text}-${index}`} accessibilityRole="button" onPress={() => { onClose(); action.onPress?.(); }}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                    styles.button,
                    primary
                      ? { backgroundColor: destructive ? colors.danger : colors.accent, borderColor: "transparent" }
                      : { borderColor: destructive ? colors.danger : colors.line },
                    hovered && { opacity: 0.88 },
                  ]}>
                  <Text style={[styles.buttonText, { color: primary ? colors.onAccent : destructive ? colors.danger : colors.ink }]}>{action.text}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 17, fontWeight: "600", paddingRight: 36 },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs, gap: spacing.md },
  text: { fontSize: 13, lineHeight: 20 },
  buttons: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: spacing.xs },
  button: { minHeight: 38, borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: spacing.md, alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 13, fontWeight: "600" },
});
