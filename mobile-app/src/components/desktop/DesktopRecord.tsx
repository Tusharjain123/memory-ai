import { BotSessionsPanel } from "../BotSessionsPanel";
import { allowPro } from "../../services/plan";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { APP_NAME } from "../../config/brand";
import { desktopInvoke } from "../../platform/desktop";
import { meetingJoinUrl, parseMeetingLink } from "../../utils/meetLink";
import { BOT_NAME } from "../../services/recordingBot";
import { useAuthStore } from "../../store/useAuthStore";
import { radii, spacing, useAppTheme } from "../../theme";
import { Text, TextInput } from "../Text";
import { track } from "../../services/telemetry";
import { durationBucket } from "../../services/telemetryEvents";

/**
 * Desktop Record: no bot by default. "On this device" listens through this
 * computer (microphone + this computer's audio); a bot is the second choice.
 * The method is always named in words.
 */

type Recording = { title: string; durationMs: number; microphoneLevel: number; meetingLevel: number; droppedChunks: number; paused?: boolean };
type Status = {
  setupError: string | null;
  signedIn: boolean;
  captureSupported: boolean;
  permissions: { microphone: boolean; systemAudio: boolean };
  agent: { recording: Recording | null; online: boolean; lastError: string | null; pendingUploads: number } | null;
};
type Meeting = { eventId: string; title: string; start: string; end: string; meetCode: string | null; meetingUrl?: string | null };
type Session = {
  title: string;
  method: string;
  capture: { state: string; error: string | null };
  processing: { state: string; progress: number | null; error: string | null };
  delivery?: { state: string } | null;
};

/** Plain words for the reasons a bot most often fails; anything else is shown as the code. */
const FAILURE_TEXT: Record<string, string> = {
  guests_not_allowed: "this Teams meeting doesn’t let guests join",
  admission_denied: "nobody let the bot in",
  lobby_timeout: "nobody let the bot in before it gave up",
  removed_by_host: "the host removed the bot",
  meeting_not_found: "the meeting link didn’t open a meeting",
};

function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${mm}:${ss}`;
}

function when(meeting: Meeting): string {
  const t = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (Date.parse(meeting.start) <= Date.now()) return `Now · until ${t(meeting.end)}`;
  const start = new Date(meeting.start);
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const day = start.toDateString() === today.toDateString() ? "Today"
    : start.toDateString() === tomorrow.toDateString() ? "Tomorrow"
    : start.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  return `${day} · ${t(meeting.start)} – ${t(meeting.end)}`;
}

function describe(s: Session, botName: string): string {
  if (s.capture.state === "failed") return `Recording failed${s.capture.error ? `: ${FAILURE_TEXT[s.capture.error] ?? s.capture.error}` : ""}.`;
  if (s.capture.state === "cancelled") return "Cancelled.";
  if (s.method === "bot") {
    const bot: Record<string, string> = {
      scheduled: "Bot scheduled.",
      dispatching: "Sending the bot.",
      connecting: "The bot is joining.",
      waiting_admission: `The bot is in the lobby. Admit “${botName}”.`,
      recording: "The bot is recording.",
      stopping: "The bot is leaving.",
    };
    if (bot[s.capture.state]) return bot[s.capture.state]!;
  }
  if (s.capture.state !== "captured") return "Uploading.";
  if (s.processing.state === "complete") return s.delivery?.state === "acknowledged" ? "Saved to Memories." : "Ready. Saving to Memories.";
  if (s.processing.state === "failed") return "Couldn't process this recording. Try again. The audio is not lost.";
  if (s.processing.state === "processing") return s.processing.progress ? `Processing · ${Math.round(s.processing.progress)}%` : "Processing.";
  return "Uploaded. Waiting to process.";
}

function Meter({ label, level }: { label: string; level: number }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.meter}>
      <Text style={[styles.meterLabel, { color: colors.muted }]}>{label}</Text>
      <View style={[styles.meterTrack, { backgroundColor: colors.line }]}>
        <View style={[styles.meterFill, { backgroundColor: colors.accent, width: `${Math.min(100, Math.round(level * 140))}%` }]} />
      </View>
    </View>
  );
}

/** "Recording · 2:15 PM": a placeholder until processing names the memory from what was said. */
function recordNowTitle(now = new Date()): string {
  return `Recording · ${now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export function DesktopRecordScreen() {
  const { colors } = useAppTheme();
  const signedIn = useAuthStore((state) => state.status === "signedIn");
  const botName = BOT_NAME;
  const [status, setStatus] = useState<Status | null>(null);
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [meetingsError, setMeetingsError] = useState<string | null>(null);
  const [last, setLast] = useState<Session | null>(null);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const silentSince = useRef<number | null>(null);
  const [silent, setSilent] = useState(false);
  // Last recording length seen (undefined until the first poll, which is only a baseline),
  // to report when a desktop recording starts and ends.
  const recordingMs = useRef<number | null | undefined>(undefined);

  // Recorder status every second; meetings and the last recording less often.
  useEffect(() => {
    let alive = true;
    const poll = () => void desktopInvoke<Status>("get_status").then((next) => {
      if (!alive) return;
      setStatus(next);
      const rec = next.agent?.recording;
      // Started or stopped since the last poll (covers the menu bar and scheduled recordings too).
      if (rec && recordingMs.current === null) track("recording_started", { source: "desktop" });
      if (!rec && typeof recordingMs.current === "number") track("recording_finished", { source: "desktop", duration: durationBucket(recordingMs.current) });
      recordingMs.current = rec ? rec.durationMs : null;
      // No call audio for 10 seconds: say so (the far side may not be heard).
      if (rec && !rec.paused && rec.meetingLevel < 0.005) {
        silentSince.current ??= Date.now();
        setSilent(Date.now() - silentSince.current > 10_000);
      } else {
        silentSince.current = null;
        setSilent(false);
      }
    }).catch(() => undefined);
    poll();
    const timer = setInterval(poll, 1000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const ready = Boolean(status && !status.setupError && status.signedIn && status.captureSupported);
  const permsOk = Boolean(status?.permissions.microphone && status.permissions.systemAudio);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const load = () => {
      void desktopInvoke<Meeting[]>("upcoming_meetings")
        .then((list) => { if (alive) { setMeetings(list.filter((m) => Date.parse(m.end) > Date.now())); setMeetingsError(null); } })
        .catch((cause: unknown) => {
          if (!alive) return;
          const text = String(cause instanceof Error ? cause.message : cause);
          setMeetings([]);
          setMeetingsError(/reconnect|expired/i.test(text) ? "Reconnect Google Calendar in Settings to see meetings here."
            : /not_connected|Connect Google/i.test(text) ? "Connect Google Calendar in Settings to see meetings here."
            : "Couldn't load meetings. Try again in a moment.");
        });
      void desktopInvoke<Session | null>("last_recording").then((s) => { if (alive) setLast(s); }).catch(() => undefined);
    };
    load();
    const timer = setInterval(load, 15_000);
    return () => { alive = false; clearInterval(timer); };
  }, [ready]);

  async function run(key: string, work: () => Promise<unknown>): Promise<void> {
    if (busy) return;
    setBusy(key);
    setError(null);
    const bot = key.startsWith("bot:") || key === "link-bot";
    try {
      await work();
      if (bot) track("bot_sent", { ok: true });
      void desktopInvoke<Session | null>("last_recording").then(setLast).catch(() => undefined);
    } catch (cause) {
      if (bot) track("bot_sent", { ok: false });
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  }

  const rec = status?.agent?.recording ?? null;
  const parsedLink = parseMeetingLink(link);
  const linkValid = Boolean(parsedLink);

  const body = (() => {
    if (!status) return <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.xl }} />;
    if (status.setupError) return <Text style={[styles.body, { color: colors.danger }]}>{status.setupError}</Text>;
    if (!status.signedIn || !signedIn) {
      return (
        <View style={styles.block}>
          <Text style={[styles.body, { color: colors.ink }]}>Sign in with Google to record meetings on this computer.</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void run("signin", () => desktopInvoke("sign_in"))}
            style={({ pressed }) => [styles.primary, { backgroundColor: pressed ? colors.accentPressed : colors.accent }]}
          >
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>{busy === "signin" ? "Waiting for the browser…" : "Sign in with Google"}</Text>
          </Pressable>
        </View>
      );
    }
    if (!status.captureSupported) {
      return <Text style={[styles.body, { color: colors.muted }]}>Recording on this computer needs macOS 13 or newer, or Linux. You can still send a bot.</Text>;
    }
    if (rec) {
      return (
        <View style={styles.block}>
          <View style={styles.liveRow}>
            <View style={[styles.liveDot, { backgroundColor: rec.paused ? colors.faint : colors.danger }]} />
            <Text style={[styles.liveText, { color: rec.paused ? colors.muted : colors.danger }]}>{rec.paused ? "Paused" : "Recording"}</Text>
            <Text style={[styles.method, { color: colors.muted }]}>On this device · no bot</Text>
          </View>
          <Text style={[styles.recTitle, { color: colors.ink }]} numberOfLines={2}>{rec.title}</Text>
          <Text style={[styles.timer, { color: colors.ink }]}>{clock(rec.durationMs)}</Text>
          <Meter label="Microphone" level={rec.microphoneLevel} />
          <Meter label="Call audio" level={rec.meetingLevel} />
          {silent ? <Text style={[styles.note, { color: colors.danger }]}>Can't hear the call. Check this computer's audio output.</Text> : null}
          {rec.droppedChunks > 0 ? <Text style={[styles.note, { color: colors.muted }]}>This computer fell behind; a little audio was skipped.</Text> : null}
          <Text style={[styles.note, { color: colors.muted }]}>
            {rec.paused ? "Paused · nothing is being recorded until you resume." : "Tell the others you're recording."}
          </Text>
          <View style={styles.recActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={rec.paused ? "Resume recording" : "Pause recording"}
              onPress={() => void run("pause", () => desktopInvoke(rec.paused ? "resume_recording" : "pause_recording"))}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.stop,
                rec.paused
                  ? { backgroundColor: colors.accent }
                  : { borderWidth: 1, borderColor: colors.line, backgroundColor: hovered ? colors.surfaceMuted : "transparent" },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name={rec.paused ? "play" : "pause"} size={14} color={rec.paused ? colors.onAccent : colors.ink} />
              <Text style={[styles.primaryText, { color: rec.paused ? colors.onAccent : colors.ink }]}>{rec.paused ? "Resume" : "Pause"}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void run("stop", () => desktopInvoke("stop_recording"))}
              style={({ pressed }) => [styles.stop, { backgroundColor: colors.danger, opacity: pressed ? 0.85 : 1 }]}
            >
              <View style={[styles.stopIcon, { backgroundColor: colors.onAccent }]} />
              <Text style={[styles.primaryText, { color: colors.onAccent }]}>Stop</Text>
            </Pressable>
          </View>
        </View>
      );
    }
    if (!permsOk) {
      return (
        <View style={styles.block}>
          <Text style={[styles.body, { color: colors.ink }]}>{APP_NAME} needs your microphone and this computer's audio to hear both sides.</Text>
          {[
            { ok: status.permissions.microphone, label: "Microphone", kind: "microphone" },
            { ok: status.permissions.systemAudio, label: "Screen & System Audio Recording", kind: "screen" },
          ].map((perm) => (
            <View key={perm.kind} style={[styles.row, { borderBottomColor: colors.line }]}>
              <Ionicons name={perm.ok ? "checkmark-circle-outline" : "ellipse-outline"} size={20} color={perm.ok ? colors.accent : colors.faint} />
              <Text style={[styles.rowTitle, { color: colors.ink }]}>{perm.label}</Text>
              {perm.ok ? null : (
                <Pressable accessibilityRole="button" onPress={() => void desktopInvoke("open_privacy_settings", { kind: perm.kind })}>
                  <Text style={[styles.textButton, { color: colors.accent }]}>Open settings</Text>
                </Pressable>
              )}
            </View>
          ))}
          <Pressable
            accessibilityRole="button"
            onPress={() => void run("perm", () => desktopInvoke("request_permissions"))}
            style={({ pressed }) => [styles.primary, { backgroundColor: pressed ? colors.accentPressed : colors.accent }]}
          >
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>Allow</Text>
          </Pressable>
          <Text style={[styles.note, { color: colors.muted }]}>After allowing screen and system audio, macOS may ask you to reopen the app.</Text>
        </View>
      );
    }
    return (
      <View style={styles.block}>
        <View style={[styles.nowCard, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <View style={styles.flex}>
            <Text style={[styles.rowTitle, { color: colors.ink }]}>Record now</Text>
            <Text style={[styles.rowMeta, { color: colors.muted }]}>No meeting needed: a conversation in the room, a call in any app, a voice note.</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Record now on this computer"
            disabled={busy !== null}
            onPress={() => void run("now", () => desktopInvoke("record_now", { title: recordNowTitle() }))}
            style={({ pressed }) => [styles.nowButton, { backgroundColor: pressed ? colors.accentPressed : colors.accent }]}
          >
            <View style={[styles.nowDot, { backgroundColor: colors.onAccent }]} />
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>{busy === "now" ? "Starting…" : "Record"}</Text>
          </Pressable>
        </View>

        <Text style={[styles.section, { color: colors.muted }]}>Meetings</Text>
        {meetings === null ? (
          <Text style={[styles.note, { color: colors.muted }]}>Loading meetings…</Text>
        ) : meetingsError ? (
          <Text style={[styles.note, { color: colors.muted }]}>{meetingsError}</Text>
        ) : meetings.length === 0 ? (
          <Text style={[styles.note, { color: colors.muted }]}>No meetings in the next 24 hours.</Text>
        ) : (
          meetings.slice(0, 6).map((meeting, index) => (
            <View key={meeting.eventId} style={[styles.meetingRow, { borderBottomColor: colors.line }]}>
              <View style={styles.flex}>
                <Text numberOfLines={1} style={[styles.rowTitle, { color: colors.ink }]}>{meeting.title}</Text>
                <Text style={[styles.rowMeta, { color: colors.muted }]}>{when(meeting)}</Text>
              </View>
              {meetingJoinUrl(meeting) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Send a bot to ${meeting.title}`}
                  onPress={() => allowPro("bot") && void run(`bot:${meeting.eventId}`, () => desktopInvoke("send_bot", { meetingUrl: meetingJoinUrl(meeting)! }))}
                  style={({ pressed }) => [styles.secondary, { borderColor: colors.line }, pressed && { backgroundColor: colors.surfaceMuted }]}
                >
                  <Text style={[styles.secondaryText, { color: colors.ink }]}>{busy === `bot:${meeting.eventId}` ? "Sending…" : "Send a bot"}</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Record ${meeting.title} on this computer`}
                onPress={() => void run(`rec:${meeting.eventId}`, () => desktopInvoke("record_meeting", { eventId: meeting.eventId }))}
                style={({ pressed }) => [
                  index === 0 ? styles.small : styles.secondary,
                  index === 0 ? { backgroundColor: pressed ? colors.accentPressed : colors.accent } : { borderColor: colors.line },
                ]}
              >
                <Text style={[styles.secondaryText, { color: index === 0 ? colors.onAccent : colors.ink }]}>
                  {busy === `rec:${meeting.eventId}` ? "Starting…" : "Record"}
                </Text>
              </Pressable>
            </View>
          ))
        )}

        <Text style={[styles.section, { color: colors.muted }]}>A meeting link</Text>
        <View style={styles.linkRow}>
          <TextInput
            value={link}
            onChangeText={setLink}
            placeholder="Google Meet or Teams link"
            placeholderTextColor={colors.faint}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, { backgroundColor: colors.surfaceMuted, color: colors.ink }]}
          />
          <Pressable
            accessibilityRole="button"
            disabled={!linkValid}
            onPress={() => allowPro("bot") && void run("link-bot", async () => { if (!parsedLink) return; await desktopInvoke("send_bot", { meetingUrl: parsedLink.url }); setLink(""); })}
            style={({ pressed }) => [styles.secondary, { borderColor: colors.line, opacity: linkValid ? 1 : 0.5 }, pressed && { backgroundColor: colors.surfaceMuted }]}
          >
            <Text style={[styles.secondaryText, { color: colors.ink }]}>Send a bot</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={!linkValid}
            onPress={() => void run("link-rec", async () => { if (!parsedLink) return; await desktopInvoke("record_link", { meetingUrl: parsedLink.url }); setLink(""); })}
            style={({ pressed }) => [styles.small, { backgroundColor: pressed ? colors.accentPressed : colors.accent, opacity: linkValid ? 1 : 0.5 }]}
          >
            <Text style={[styles.secondaryText, { color: colors.onAccent }]}>Record</Text>
          </Pressable>
        </View>

        <View style={[styles.methods, { borderColor: colors.line }]}>
          <View style={styles.methodRow}>
            <Ionicons name="laptop-outline" size={20} color={colors.ink} />
            <Text style={[styles.rowMeta, styles.flex, { color: colors.muted }]}>
              <Text style={{ color: colors.ink, fontWeight: "500" }}>On this device: </Text>
              no one joins the call. {APP_NAME} listens through this computer.
            </Text>
          </View>
          <View style={styles.methodRow}>
            <Ionicons name="people-outline" size={20} color={colors.ink} />
            <Text style={[styles.rowMeta, styles.flex, { color: colors.muted }]}>
              <Text style={{ color: colors.ink, fontWeight: "500" }}>Send a bot: </Text>
              a bot joins the call as a participant everyone can see.
            </Text>
          </View>
        </View>
      </View>
    );
  })();

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>Record</Text>
      {/* Bots you sent: live status with Pause / Resume / Leave. */}
      <BotSessionsPanel />
      {body}
      {error ? <Text style={[styles.note, { color: colors.danger }]}>{error}</Text> : null}
      {last && !rec ? (
        <View style={[styles.last, { borderTopColor: colors.line }]}>
          <Text style={[styles.section, { color: colors.muted }]}>Last recording</Text>
          <Text numberOfLines={1} style={[styles.rowTitle, { color: colors.ink }]}>{last.title}{last.method === "bot" ? " · Bot in meeting" : " · On this device"}</Text>
          <Text style={[styles.rowMeta, { color: colors.muted }]}>{describe(last, botName)}</Text>
        </View>
      ) : null}
      {status?.agent && !status.agent.online && status.signedIn ? (
        <Text style={[styles.note, { color: colors.muted }]}>Offline. Recordings continue and upload when you're back online.</Text>
      ) : null}
      {status?.agent?.pendingUploads ? (
        <Text style={[styles.note, { color: colors.muted }]}>{status.agent.pendingUploads} recording(s) waiting to upload.</Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  nowCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, borderWidth: 1, borderRadius: radii.lg, padding: spacing.md, marginBottom: spacing.md },
  nowButton: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40, borderRadius: radii.pill, paddingHorizontal: 18 },
  nowDot: { width: 9, height: 9, borderRadius: 5 },
  content: { padding: 24, paddingTop: 32, gap: spacing.sm, maxWidth: 680 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: "600", marginBottom: spacing.sm },
  flex: { flex: 1 },
  block: { gap: spacing.sm },
  body: { fontSize: 14, lineHeight: 20 },
  note: { fontSize: 13, lineHeight: 18 },
  section: { fontSize: 12, lineHeight: 16, fontWeight: "500", marginTop: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 40, borderBottomWidth: StyleSheet.hairlineWidth },
  rowTitle: { flex: 1, fontSize: 15, lineHeight: 22, fontWeight: "500" },
  rowMeta: { fontSize: 13, lineHeight: 18 },
  meetingRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs, minHeight: 56, paddingVertical: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  primary: { height: 36, borderRadius: radii.sm, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.md, alignSelf: "flex-start" },
  primaryText: { fontSize: 14, fontWeight: "500" },
  small: { height: 32, borderRadius: radii.sm, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.sm },
  secondary: { height: 32, borderRadius: radii.sm, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.sm },
  secondaryText: { fontSize: 14, fontWeight: "500" },
  textButton: { fontSize: 14, fontWeight: "500" },
  linkRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  input: { flex: 1, height: 32, borderRadius: radii.sm, paddingHorizontal: spacing.sm, fontSize: 14 },
  methods: { marginTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.sm, gap: spacing.sm },
  methodRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  liveRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  liveDot: { width: 10, height: 10, borderRadius: 5 },
  liveText: { fontSize: 14, fontWeight: "600" },
  method: { fontSize: 13, marginLeft: spacing.xs },
  recTitle: { fontSize: 20, lineHeight: 26, fontWeight: "600" },
  timer: { fontSize: 32, lineHeight: 40, fontWeight: "500" },
  meter: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  meterLabel: { width: 84, fontSize: 13 },
  meterTrack: { flex: 1, height: 6, borderRadius: 3, overflow: "hidden" },
  meterFill: { height: "100%" },
  stop: { height: 40, borderRadius: radii.sm, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs, alignSelf: "flex-start", paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  stopIcon: { width: 12, height: 12, borderRadius: 2 },
  recActions: { flexDirection: "row", gap: spacing.sm },
  last: { marginTop: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.xs, gap: 2 },
});
