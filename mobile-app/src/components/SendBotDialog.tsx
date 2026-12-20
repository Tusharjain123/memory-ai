import { LimitReachedError, ProRequiredError } from "../services/apiFetch";
import { allowPro, useHasFeature, useUpgrade } from "../services/plan";
import { useWalletStore } from "../store/useWalletStore";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { desktopInvoke, isDesktop } from "../platform/desktop";
import { BOT_NAME } from "../services/recordingBot";
import { sendBotFromThisDevice } from "../services/sendBot";
import { useAuthStore } from "../store/useAuthStore";
import { radii, spacing, useAppTheme } from "../theme";
import { parseMeetingLink } from "../utils/meetLink";
import { BottomSheet } from "./BottomSheet";
import { useDesktopUi } from "./desktop/desktopUi";
import { DesktopIcon } from "./desktop/icons";
import { Text, TextInput } from "./Text";
import { track } from "../services/telemetry";

type Result = { kind: "bot" | "computer"; url: string } | null;

/**
 * Quick action: send the Reweave bot to a meeting that isn't in your calendar,
 * from its Google Meet or Teams link, or record it on this device instead.
 * Desktop: sidebar, ⌘⇧B, search; the recorder sends the bot. Phone: Today,
 * meeting details and Settings; the backend is called directly.
 * Open it anywhere with useDesktopUi.getState().setBot(true) (the store is shared).
 */
export function SendBotDialog() {
  const open = useDesktopUi((state) => state.bot);
  const setBot = useDesktopUi((state) => state.setBot);
  const [done, setDone] = useState<Result>(null);
  useEffect(() => { if (!open) setDone(null); }, [open]);
  return (
    <BottomSheet
      visible={open}
      onClose={() => setBot(false)}
      // The title lives in the dialog header so it lines up with the close button.
      header={open ? <Title done={done} /> : null}
    >
      {open ? <Body onClose={() => setBot(false)} done={done} setDone={setDone} /> : null}
    </BottomSheet>
  );
}

function Title({ done }: { done: Result }) {
  const { colors } = useAppTheme();
  const botName = BOT_NAME;
  const title = !done ? "Send Reweave to a meeting" : done.kind === "bot" ? `${botName} is on its way` : `Recording on this ${isDesktop() ? "computer" : "phone"}`;
  return <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{title}</Text>;
}

function Body({ onClose, done, setDone }: { onClose: () => void; done: Result; setDone: (result: Result) => void }) {
  const router = useRouter();
  const { colors } = useAppTheme();
  const signedIn = useAuthStore((state) => state.status === "signedIn");
  const botName = BOT_NAME;
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState<"bot" | "computer" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const device = isDesktop() ? "computer" : "phone";
  // Free accounts see up front that the bot is Pro; recording here stays free.
  const free = useHasFeature("bot") === false;
  const price = useWalletStore((state) => state.wallet?.plan?.priceLabel ?? null);
  const upgrade = () => { onClose(); useUpgrade.getState().open("bot"); };


  const parsed = parseMeetingLink(link);
  const problem = link.trim() && !parsed ? "That isn’t a Google Meet or Teams link. Copy the join link from the invite." : null;
  const canSend = Boolean(parsed) && !busy && signedIn;
  // The computer records the pasted meeting; the phone just opens its recorder.
  const canRecord = (!isDesktop() || Boolean(parsed)) && !busy;

  async function send(kind: "bot" | "computer"): Promise<void> {
    if (!isDesktop() && kind === "computer") {
      // The phone records with its own microphone: no link needed, open the recorder.
      onClose();
      router.push("/record");
      return;
    }
    if (!parsed || busy) return;
    if (kind === "bot" && !allowPro("bot")) { onClose(); return; }
    setBusy(kind);
    setError(null);
    try {
      if (kind === "bot") await sendBotFromThisDevice(parsed.url);
      else await desktopInvoke("record_link", { meetingUrl: parsed.url });
      if (kind === "bot") track("bot_sent", { ok: true });
      setDone({ kind, url: parsed.url });
    } catch (cause) {
      if (kind === "bot") track("bot_sent", { ok: false });
      if (cause instanceof ProRequiredError) { onClose(); useUpgrade.getState().open("bot"); return; }
      if (cause instanceof LimitReachedError) { onClose(); useUpgrade.getState().open("bot", cause.limit); return; }
      setError(cause instanceof Error ? cause.message : "Couldn’t start. Try again.");
    } finally {
      setBusy(null);
    }
  }

  if (done) {
    const where = done.url.replace("https://", "");
    return (
      <View style={styles.body}>
        <View style={[styles.success, { backgroundColor: colors.sageSoft }]}>
          <DesktopIcon name={done.kind === "bot" ? "people" : "record"} size={16} color={colors.sage} />
          <Text style={[styles.successText, { color: colors.ink }]}>{where}</Text>
        </View>
        <Text style={[styles.text, { color: colors.muted }]}>
          {done.kind === "bot"
            ? `It joins in a moment. Admit “${botName}” when it asks to join. The memory appears here after the call.`
            : "Stop it from the recording strip or the menu bar. The memory appears here when it’s processed."}
        </Text>
        <View style={[styles.footer, { borderTopColor: colors.line }, !isDesktop() && styles.footerEnd]}>
          {/* Desktop: the recorder screen shows the bot's status. */}
          {isDesktop() ? <Pressable accessibilityRole="button" onPress={() => { onClose(); router.navigate("/record"); }} style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.ghost, hovered && { backgroundColor: colors.surfaceMuted }]}>
            <Text style={[styles.ghostText, { color: colors.ink }]}>See status</Text>
          </Pressable> : null}
          <Pressable accessibilityRole="button" onPress={onClose} style={[styles.primary, { backgroundColor: colors.accent }]}>
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>Done</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.body}>
      <Text style={[styles.text, { color: colors.muted }]}>
        For a meeting that isn’t in your calendar. Paste its Google Meet or Microsoft Teams link and “{botName}” joins to take notes.
      </Text>
      {free ? (
        <View style={[styles.proNote, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}>
          <View style={[styles.proTag, { backgroundColor: colors.accent }]}>
            <Text style={[styles.proTagText, { color: colors.onAccent }]}>PRO</Text>
          </View>
          <Text style={[styles.proText, { color: colors.ink }]}>
            The meeting bot is part of Reweave Pro{price ? ` (${price})` : ""}. Recording on this {device} stays free.
          </Text>
        </View>
      ) : null}

      <View
        style={[
          styles.field,
          {
            backgroundColor: colors.background,
            borderColor: problem ? colors.danger : parsed ? colors.sage : focused ? colors.accent : colors.line,
          },
        ]}
      >
        <DesktopIcon name="link" size={16} color={parsed ? colors.sage : colors.faint} />
        <TextInput
          accessibilityLabel="Google Meet or Teams link"
          value={link}
          onChangeText={(value) => { setLink(value); setError(null); }}
          placeholder="Google Meet or Teams link"
          placeholderTextColor={colors.faint}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="send"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          // Enter sends the bot (the main action).
          onSubmitEditing={() => { if (free) upgrade(); else if (signedIn) void send("bot"); }}
          style={[styles.input, { color: colors.ink }]}
        />
        {parsed ? <Text style={[styles.ok, { color: colors.sage }]}>✓ {parsed.platform === "teams" ? "Teams" : parsed.url.slice("https://meet.google.com/".length)}</Text> : null}
      </View>
      <Text style={[styles.hint, { color: problem || error || !signedIn ? colors.danger : colors.faint }]}>
        {problem ?? error ?? (!signedIn ? `Sign in to send the bot. Recording on this ${device} works without it.` : "Paste the full join link, or just a Meet code.")}
      </Text>

      <View style={[styles.footer, { borderTopColor: colors.line }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Record on this ${device} instead`}
          disabled={!canRecord}
          onPress={() => void send("computer")}
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.ghost, hovered && canRecord ? { backgroundColor: colors.surfaceMuted } : null, !canRecord && styles.dim]}
        >
          {busy === "computer"
            ? <ActivityIndicator size="small" color={colors.ink} />
            : <>
                <DesktopIcon name="record" size={15} color={colors.muted} />
                <Text style={[styles.ghostText, { color: colors.muted }]}>Record on this {device}</Text>
              </>}
        </Pressable>
        {free ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Upgrade to Pro to send the bot"
            onPress={upgrade}
            style={[styles.primary, { backgroundColor: colors.accent }]}
          >
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>Upgrade to send</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Send ${botName}`}
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            onPress={() => void send("bot")}
            style={[styles.primary, { backgroundColor: colors.accent }, !canSend && styles.dim]}
          >
            {busy === "bot"
              ? <ActivityIndicator size="small" color={colors.onAccent} />
              : <Text style={[styles.primaryText, { color: colors.onAccent }]}>Send {botName}  ↩</Text>}
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 17, fontWeight: "700", lineHeight: 24, paddingRight: 36 },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs, gap: spacing.sm },
  text: { fontSize: 13, lineHeight: 20 },
  field: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 14, height: 48, marginTop: spacing.xs },
  input: { flex: 1, height: 46, fontSize: 14, outlineStyle: "none" } as never,
  ok: { fontSize: 11, fontWeight: "600" },
  hint: { fontSize: 11, lineHeight: 16, marginTop: -2 },
  footerEnd: { justifyContent: "flex-end" },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: StyleSheet.hairlineWidth, marginTop: spacing.sm, paddingTop: spacing.md },
  ghost: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, borderRadius: 999, paddingHorizontal: 10, marginLeft: -10 },
  ghostText: { fontSize: 13, fontWeight: "500" },
  primary: { minHeight: 38, borderRadius: 999, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  primaryText: { fontSize: 13, fontWeight: "600" },
  dim: { opacity: 0.45 },
  proNote: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 10 },
  proTag: { borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  proTagText: { fontSize: 10, fontWeight: "700", letterSpacing: 0.6 },
  proText: { flex: 1, fontSize: 12, lineHeight: 18 },
  success: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 10 },
  successText: { fontSize: 13, fontWeight: "600" },
});
