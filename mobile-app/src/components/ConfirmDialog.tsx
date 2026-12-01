import { useEffect, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { create } from "zustand";
import { isDesktop } from "../platform/desktop";
import { radii, spacing, useAppTheme } from "../theme";
import { BottomSheet } from "./BottomSheet";
import { Text } from "./Text";

export type ConfirmButton = { text: string; style?: "cancel" | "destructive" | "default"; onPress?: () => void };
type Pending = { title: string; body: string; buttons: ConfirmButton[] };

/** Dialogs waiting to be shown (one at a time, in order). */
const useAlertQueue = create<{ queue: Pending[]; push: (item: Pending) => void; shift: () => void }>((set) => ({
  queue: [],
  push: (item) => set((state) => ({ queue: [...state.queue, item] })),
  shift: () => set((state) => ({ queue: state.queue.slice(1) })),
}));

/**
 * Drop-in for Alert.alert that works everywhere and looks like Reweave: a
 * bottom sheet on the phone, a small dialog on desktop (which has no native
 * alerts), with the same title, text and buttons. Rendered by <AlertHost />
 * (mounted once in the root layout). Callable from anywhere, including stores.
 */
export function appAlert(title: string, message?: string, buttons?: ConfirmButton[]): void {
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

/** Renders queued dialogs. Mount once near the root. */
export function AlertHost() {
  const pending = useAlertQueue((state) => state.queue[0] ?? null);
  const shift = useAlertQueue((state) => state.shift);
  return <ConfirmSheet pending={pending} onClose={shift} />;
}

function ConfirmSheet({ pending, onClose }: { pending: Pending | null; onClose: () => void }) {
  const { colors } = useAppTheme();
  const cancel = pending?.buttons.find((button) => button.style === "cancel");
  const actions = pending?.buttons.filter((button) => button.style !== "cancel") ?? [];

  // Enter runs the main action, Escape cancels (BottomSheet handles Escape → onClose).
  useEffect(() => {
    // Keyboard shortcuts are desktop-only (React Native's window has no addEventListener).
    if (!pending || !isDesktop() || typeof window === "undefined" || typeof window.addEventListener !== "function") return;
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
          {isDesktop() ? (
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
          ) : (
            // Phone: big full-width buttons, the main action first and Cancel last (thumb reach).
            <View style={styles.stack}>
              {/* A confirmation (has a message) leads with its main action, filled; a menu of
                  choices (no message) keeps its order and fills nothing. */}
              {(pending.body ? [...actions].reverse() : actions).map((action, index) => {
                const destructive = action.style === "destructive";
                const primary = index === 0 && (actions.length === 1 || !!pending.body);
                return (
                  <Pressable key={`${action.text}-${index}`} accessibilityRole="button" onPress={() => { onClose(); action.onPress?.(); }}
                    style={({ pressed }) => [
                      styles.stackButton,
                      primary
                        ? { backgroundColor: destructive ? colors.danger : colors.accent, borderColor: "transparent" }
                        : { backgroundColor: colors.background, borderColor: destructive ? colors.danger : colors.line },
                      pressed && { opacity: 0.8 },
                    ]}>
                    <Text style={[styles.stackText, { color: primary ? colors.onAccent : destructive ? colors.danger : colors.ink }]}>{action.text}</Text>
                  </Pressable>
                );
              })}
              {cancel ? (
                <Pressable accessibilityRole="button" onPress={() => { onClose(); cancel.onPress?.(); }} style={({ pressed }) => [styles.cancelButton, pressed && { opacity: 0.6 }]}>
                  <Text style={[styles.stackText, { color: colors.muted }]}>{cancel.text}</Text>
                </Pressable>
              ) : null}
            </View>
          )}
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: isDesktop() ? 17 : 20, fontWeight: "700", paddingRight: isDesktop() ? 36 : 0, marginBottom: isDesktop() ? 0 : spacing.xs },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs, paddingBottom: isDesktop() ? 0 : spacing.sm, gap: spacing.md },
  text: { fontSize: isDesktop() ? 13 : 15, lineHeight: isDesktop() ? 20 : 22 },
  stack: { gap: spacing.xs },
  stackButton: { minHeight: 52, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.md },
  stackText: { fontSize: 16, fontWeight: "700" },
  cancelButton: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  buttons: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: spacing.xs },
  button: { minHeight: 38, borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: spacing.md, alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 13, fontWeight: "600" },
});
