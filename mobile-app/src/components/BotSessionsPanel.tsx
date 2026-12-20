import { openExternal } from "../utils/openExternal";
import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import {
  botPhase,
  isBotPaused,
  listBotSessions,
  makeBotLeave,
  meetingChip,
  setBotPaused,
  type BotPhase,
  type BotSession,
} from "../services/botSessions";
import { useAuthStore } from "../store/useAuthStore";
import { radii, spacing, useAppTheme } from "../theme";
import { appAlert } from "./ConfirmDialog";
import { Text } from "./Text";

const POLL_MS = 5_000;

const PHASE_TEXT: Record<BotPhase, string> = {
  joining: "Joining the meeting…",
  waiting: "Waiting to be admitted. Let it in from Meet.",
  recording: "In the meeting · recording",
  paused: "In the meeting · paused, nothing is recorded",
  leaving: "Leaving · saving what it recorded",
  processing: "Making the memory…",
  done: "Memory ready",
  failed: "Didn't record",
};

/**
 * Record screen: the bots you sent, live. Shows where each one is and lets you
 * pause, resume or make it leave, so a bot never sits in a call you can't
 * control. Hidden when there's nothing to show.
 */
export function BotSessionsPanel() {
  const { colors } = useAppTheme();
  const signedIn = useAuthStore((state) => state.status === "signedIn");
  const [sessions, setSessions] = useState<BotSession[]>([]);
  const [paused, setPaused] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const list = await listBotSessions();
      setSessions(list);
      const recording = list.filter((session) => session.capture.state === "recording");
      const states = await Promise.all(recording.map(async (session) => [session.id, await isBotPaused(session.id)] as const));
      setPaused(Object.fromEntries(states));
    } catch {
      // Offline or signed out: keep what we last showed.
    }
  }, []);

  useEffect(() => {
    if (!signedIn) return undefined;
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [refresh, signedIn]);

  async function act(key: string, work: () => Promise<void>): Promise<void> {
    setBusy(key);
    setError(null);
    try {
      await work();
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong");
    } finally {
      setBusy(null);
    }
  }

  function confirmLeave(session: BotSession): void {
    appAlert("Make the bot leave?", "It leaves the meeting now. What it recorded so far still becomes a memory.", [
      { text: "Keep it", style: "cancel" },
      { text: "Leave meeting", style: "destructive", onPress: () => void act(`leave:${session.id}`, () => makeBotLeave(session.id)) },
    ]);
  }

  if (!sessions.length) return null;

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <Text style={[styles.heading, { color: colors.muted }]}>Reweave in your meetings</Text>
      {sessions.map((session, index) => {
        const phase = botPhase(session, Boolean(paused[session.id]));
        const live = phase === "recording" || phase === "paused";
        const canLeave = phase === "joining" || phase === "waiting" || live;
        const tone = phase === "failed" ? colors.danger : phase === "recording" ? colors.danger : phase === "done" ? colors.sage : phase === "paused" ? colors.accent : colors.muted;
        return (
          <View key={session.id} style={[styles.row, index > 0 && { borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth }]}>
            <View style={[styles.dot, { backgroundColor: tone }, phase === "recording" && styles.dotLive]} />
            <View style={styles.copy}>
              <Text numberOfLines={1} style={[styles.title, { color: colors.ink }]}>
                {session.title || "Meeting"}
              </Text>
              {meetingChip(session.meetingUrl) ? (
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={`Open meeting ${meetingChip(session.meetingUrl)}`}
                  onPress={() => { if (session.meetingUrl) void openExternal(session.meetingUrl).catch(() => undefined); }}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.code, { backgroundColor: colors.surfaceMuted }, hovered && { opacity: 0.8 }]}
                >
                  <Ionicons name="videocam-outline" size={11} color={colors.muted} />
                  <Text style={[styles.codeText, { color: colors.muted }]}>{meetingChip(session.meetingUrl)}</Text>
                </Pressable>
              ) : null}
              <Text numberOfLines={2} style={[styles.status, { color: phase === "failed" ? colors.danger : colors.muted }]}>
                {PHASE_TEXT[phase]}
              </Text>
            </View>
            {live ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={phase === "paused" ? "Resume the bot's recording" : "Pause the bot's recording"}
                disabled={busy !== null}
                onPress={() => void act(`pause:${session.id}`, () => setBotPaused(session.id, phase !== "paused"))}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.button,
                  { borderColor: colors.line },
                  phase === "paused" && { backgroundColor: colors.accent, borderColor: colors.accent },
                  hovered && phase !== "paused" && { backgroundColor: colors.surfaceMuted },
                ]}
              >
                {busy === `pause:${session.id}` ? <ActivityIndicator size="small" color={colors.accent} /> : (
                  <>
                    <Ionicons name={phase === "paused" ? "play" : "pause"} size={12} color={phase === "paused" ? colors.onAccent : colors.ink} />
                    <Text style={[styles.buttonText, { color: phase === "paused" ? colors.onAccent : colors.ink }]}>{phase === "paused" ? "Resume" : "Pause"}</Text>
                  </>
                )}
              </Pressable>
            ) : null}
            {canLeave ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Make the bot leave the meeting"
                disabled={busy !== null}
                onPress={() => confirmLeave(session)}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.button,
                  { borderColor: colors.danger },
                  hovered && { backgroundColor: colors.dangerSoft },
                ]}
              >
                {busy === `leave:${session.id}` ? <ActivityIndicator size="small" color={colors.danger} /> : (
                  <>
                    <Ionicons name="exit-outline" size={13} color={colors.danger} />
                    <Text style={[styles.buttonText, { color: colors.danger }]}>Leave</Text>
                  </>
                )}
              </Pressable>
            ) : null}
          </View>
        );
      })}
      {error ? <Text style={[styles.status, { color: colors.danger }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radii.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, marginBottom: spacing.md },
  heading: { fontSize: 12, fontWeight: "500", paddingTop: spacing.xs, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotLive: { shadowColor: "#F0705F", shadowOpacity: 0.6, shadowRadius: 4 },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 14, fontWeight: "600" },
  status: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  code: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", borderRadius: radii.pill, paddingHorizontal: 7, paddingVertical: 1, marginTop: 3 },
  codeText: { fontSize: 11, fontWeight: "500", letterSpacing: 0.3 },
  button: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32, borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: 12 },
  buttonText: { fontSize: 12, fontWeight: "600" },
});
