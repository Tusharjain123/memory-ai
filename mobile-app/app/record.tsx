import { appAlert } from "../src/components/ConfirmDialog";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState } from "react";
import { Animated, AppState, Easing, PermissionsAndroid, Platform, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../src/components/Text";
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from "expo-audio";
import { useNavigation, useRouter } from "expo-router";
import { useSafeAudioRecorderState } from "../src/hooks/useSafeAudioRecorderState";
import { createPendingRecording, setPendingRecordingError } from "../src/db/pendingRecordings";
import type { ConversationCalendarEvent } from "../src/db/conversations";
import { currentCalendarEvent } from "../src/services/googleWorkspace";
import { startProcessing } from "../src/services/processing";
import { InsufficientBalanceError, processingErrorKind, SignInRequiredError } from "../src/services/apiFetch";
import { connectGoogle } from "../src/services/cloudAuth";
import { BalanceGateSheet, type GateReason } from "../src/components/BalanceGateSheet";
import { useAuthStore } from "../src/store/useAuthStore";
import { useWalletStore } from "../src/store/useWalletStore";
import { ensureProcessing } from "../src/services/processingOrchestrator";
import { MAX_RECORDING_MS } from "../src/utils/processingTimeouts";
import { persistRecording } from "../src/services/recordings";
import { useRecordingStore } from "../src/store/useRecordingStore";
import { nextMeterLevels, normalizeMetering } from "../src/utils/audioMeter";
import {
  createDistantMicDetectorState,
  nextDistantMicDetectorState,
} from "../src/utils/distantMicDetector";
import {
  createMuffledDetectorState,
  nextMuffledDetectorState,
} from "../src/utils/muffledDetector";
import { SPEECH_CAPTURE } from "../src/utils/speechRecordingOptions";
import { createSilenceDetectorState, nextSilenceDetectorState } from "../src/utils/silenceDetector";
import { dismissNotification, showNotification } from "../src/services/notifications";
import { useNotificationPrefs } from "../src/store/useNotificationPrefs";
import { radii, shadows, spacing, typeScale, useAppTheme } from "../src/theme";
import { DesktopRecordScreen } from "../src/components/desktop/DesktopRecord";
import { isDesktop } from "../src/platform/desktop";
import { track } from "../src/services/telemetry";
import { durationBucket } from "../src/services/telemetryEvents";

function time(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

const EMPTY_LEVELS = Array.from({ length: 28 }, () => 0);
const START_TIMEOUT_MS = 8_000;
/** One "is the meeting over?" notification at a time; replaced or cleared, never stacked. */
const QUIET_NOTIFICATION_ID = "recording-quiet";

/** Mono speech preset — better for ASR/diarization than stereo HIGH_QUALITY. */
const recordingOptions: RecordingOptions = {
  extension: SPEECH_CAPTURE.extension,
  sampleRate: SPEECH_CAPTURE.sampleRate,
  numberOfChannels: SPEECH_CAPTURE.numberOfChannels,
  bitRate: SPEECH_CAPTURE.bitRate,
  isMeteringEnabled: true,
  android: {
    outputFormat: "mpeg4",
    audioEncoder: "aac",
    audioSource: SPEECH_CAPTURE.androidAudioSource,
  },
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.MAX,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: "audio/webm",
    bitsPerSecond: SPEECH_CAPTURE.bitRate,
  },
};

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new Error(
              `${label} timed out. On an Android emulator, open Extended controls → Microphone and enable “Virtual microphone uses host audio input”, or try a physical phone.`,
            ),
          );
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function Waveform({ levels, active, color, faint }: { levels: number[]; active: boolean; color: string; faint: string }) {
  return (
    <View style={styles.waveform} accessibilityLabel={active ? "Live audio waveform" : "Audio waveform inactive"}>
      {levels.map((level, index) => (
        <View key={index} style={[styles.waveBar, { height: 8 + level * 48, backgroundColor: active ? color : faint, opacity: active ? 0.95 : 0.38 }]} />
      ))}
    </View>
  );
}

export default function RecordScreen() {
  // Desktop records meetings through this computer (or a bot): a different screen.
  return isDesktop() ? <DesktopRecordScreen /> : <PhoneRecordScreen />;
}

function PhoneRecordScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { colors, isDark } = useAppTheme();
  const recorder = useAudioRecorder(recordingOptions);
  const { status, error, setStatus, setElapsedMs, setError, reset } = useRecordingStore();
  const recorderState = useSafeAudioRecorderState(recorder, {
    enabled: status === "recording" || status === "paused",
    intervalMs: 80,
    pollWhilePaused: status === "paused",
  });
  const pulse = useRef(new Animated.Value(0)).current;
  const allowExitRef = useRef(false);
  const startingRef = useRef(false);
  const gateBypassRef = useRef(false);
  const [gate, setGate] = useState<GateReason | null>(null);
  const [gateBusy, setGateBusy] = useState(false);
  const wallet = useWalletStore((state) => state.wallet);
  const [levels, setLevels] = useState(EMPTY_LEVELS);
  // Calendar event happening now (when Google Calendar is connected); the user can unlink it.
  const [calendarEvent, setCalendarEvent] = useState<ConversationCalendarEvent | null>(null);
  useEffect(() => {
    let cancelled = false;
    void currentCalendarEvent()
      .then((event) => { if (!cancelled) setCalendarEvent(event); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  const [starting, setStarting] = useState(false);
  const [muffledHint, setMuffledHint] = useState(false);
  const [distantHint, setDistantHint] = useState(false);
  const [processingProgress, setProcessingProgress] = useState(0);
  const recordedDurationMsRef = useRef(0);
  const muffledRef = useRef(createMuffledDetectorState());
  const distantRef = useRef(createDistantMicDetectorState());
  const silenceRef = useRef(createSilenceDetectorState());
  const [quietPrompt, setQuietPrompt] = useState(false);
  const quietReminders = useNotificationPrefs((state) => state.prefs.quietRecording);

  function clearQuietPrompt(): void {
    setQuietPrompt(false);
    void dismissNotification(QUIET_NOTIFICATION_ID);
  }

  useEffect(() => {
    void (async () => {
      try {
        await requestRecordingPermissionsAsync();
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
          interruptionMode: "doNotMix",
          interruptionModeAndroid: "doNotMix",
          shouldPlayInBackground: true,
          allowsBackgroundRecording: true,
          shouldRouteThroughEarpiece: false,
        });
      } catch {
        // Permission / audio mode will be retried when the user starts recording.
      }
    })();
  }, []);

  useEffect(() => {
    setElapsedMs(recorderState.durationMillis);
    if (recorderState.durationMillis > 0) {
      recordedDurationMsRef.current = recorderState.durationMillis;
    }
  }, [recorderState.durationMillis, setElapsedMs]);

  useEffect(() => {
    if (
      status === "recording"
      && recorderState.durationMillis >= MAX_RECORDING_MS
    ) {
      appAlert(
        "Maximum length reached",
        "Recordings are limited to 3 hours. Saving what you captured.",
      );
      void stop();
    }
  }, [recorderState.durationMillis, status]);
  useEffect(() => {
    // Pausing keeps the count of reminders; a new recording starts fresh.
    if (status !== "recording" && status !== "paused") silenceRef.current = createSilenceDetectorState();
    if (status !== "recording") {
      if (quietPrompt) clearQuietPrompt();
      muffledRef.current = createMuffledDetectorState();
      distantRef.current = createDistantMicDetectorState();
      setMuffledHint(false);
      setDistantHint(false);
      return;
    }
    if (recorderState.metering === undefined) return;
    const level = normalizeMetering(recorderState.metering);
    setLevels((current) => nextMeterLevels(current, level));
    const muffled = nextMuffledDetectorState(muffledRef.current, level);
    muffledRef.current = muffled;
    setMuffledHint(muffled.muffled);
    const distant = nextDistantMicDetectorState(distantRef.current, level);
    distantRef.current = distant;
    setDistantHint(!muffled.muffled && distant.distant);
    // Only ever a question: the recording keeps going until the person stops it.
    const silence = nextSilenceDetectorState(silenceRef.current, level, recorderState.durationMillis);
    silenceRef.current = silence.state;
    if (silence.remind && quietReminders) {
      setQuietPrompt(true);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      if (AppState.currentState !== "active") {
        void showNotification({
          id: QUIET_NOTIFICATION_ID,
          channel: "recording",
          title: "Is the meeting over?",
          body: "No one has spoken for a few minutes. Reweave is still recording; open it to stop.",
        });
      }
    } else if (quietPrompt && !silence.state.quiet) {
      clearQuietPrompt();
    }
  }, [recorderState, status]);
  useEffect(() => () => void dismissNotification(QUIET_NOTIFICATION_ID), []);
  useEffect(() => () => reset(), [reset]);
  useEffect(() => {
    if (status !== "recording" && status !== "processing") {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1100, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1100, easing: Easing.in(Easing.ease), useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse, status]);

  /**
   * Before a conversation: AI processing needs an account and enough credit.
   * Returns false (and opens the sheet) when the person should act first.
   */
  async function passesGate(): Promise<boolean> {
    if (gateBypassRef.current) return true;
    const cloud = useAuthStore.getState().status;
    if (cloud === "unavailable" || cloud === "loading") return true;
    if (cloud !== "signedIn") {
      setGate("signin");
      return false;
    }
    const wallet = await Promise.race([
      useWalletStore.getState().refresh(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2_500)),
    ]);
    // If the wallet can't be checked (offline), don't block recording.
    if (wallet?.lowBalance) {
      setGate("low");
      track("tokens_low");
      return false;
    }
    return true;
  }

  async function onGatePrimary(): Promise<void> {
    if (gate === "low") {
      setGate(null);
      router.push("/wallet" as never);
      return;
    }
    setGateBusy(true);
    try {
      if (await connectGoogle()) {
        setGate(null);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } catch (cause) {
      appAlert("Couldn't sign in", cause instanceof Error ? cause.message : "Please try again.");
    } finally {
      setGateBusy(false);
    }
  }

  function recordAnyway(): void {
    gateBypassRef.current = true;
    setGate(null);
    void start();
  }

  async function start(): Promise<void> {
    if (startingRef.current || status === "recording" || status === "paused" || status === "processing") {
      return;
    }
    if (!(await passesGate())) return;
    startingRef.current = true;
    setStarting(true);
    try {
      const permission = await withTimeout(
        requestRecordingPermissionsAsync(),
        START_TIMEOUT_MS,
        "Microphone permission",
      );
      if (!permission.granted) {
        appAlert("Microphone access needed", "Allow microphone access to capture a private memory.");
        return;
      }

      if (Platform.OS === "android" && Platform.Version >= 33) {
        await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      }

      await withTimeout(
        setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
          interruptionMode: "doNotMix",
          interruptionModeAndroid: "doNotMix",
          shouldPlayInBackground: true,
          allowsBackgroundRecording: true,
          shouldRouteThroughEarpiece: false,
        }),
        START_TIMEOUT_MS,
        "Audio mode setup",
      );

      // If a previous attempt left an active recording, stop it first.
      if (recorder.isRecording) {
        await withTimeout(recorder.stop(), 3_000, "Microphone reset");
      }

      await withTimeout(recorder.prepareToRecordAsync(), START_TIMEOUT_MS, "Microphone prepare");
      recorder.record();

      // Give Android a brief moment; then proceed even if isRecording lags behind.
      await new Promise((resolve) => setTimeout(resolve, 250));
      const next = recorder.getStatus();
      if (!next.isRecording && !next.canRecord) {
        throw new Error("Microphone could not start. Check emulator mic settings or try a physical phone.");
      }

      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setStatus("recording");
      track("recording_started", { source: "phone" });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not start recording";
      if (recorder.isRecording) {
        try {
          await withTimeout(recorder.stop(), 3_000, "Microphone reset");
        } catch {
          // Best-effort reset so the next attempt can prepare again.
        }
      }
      appAlert("Recording failed", message);
      setError(message);
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }

  async function togglePause(): Promise<void> {
    void Haptics.selectionAsync();
    if (status === "recording") {
      recorder.pause();
      setStatus("paused");
    } else {
      recorder.record();
      setStatus("recording");
    }
  }

  async function stop(): Promise<void> {
    let pendingId: string | undefined;
    clearQuietPrompt();
    try {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStatus("processing");
      setProcessingProgress(0);
      setLevels(EMPTY_LEVELS);
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error("The recording file was not created");
      const savedUri = await persistRecording(uri);
      const pending = await createPendingRecording(
        savedUri,
        recordedDurationMsRef.current || undefined,
        calendarEvent,
      );
      pendingId = pending.id;
      track("recording_finished", { source: "phone", duration: durationBucket(recordedDurationMsRef.current) });
      await startProcessing(savedUri, {
        durationMs: recordedDurationMsRef.current,
        pendingId: pending.id,
        ...(calendarEvent?.attendees.length ? { attendees: calendarEvent.attendees } : {}),
        onProgress: setProcessingProgress,
      });
      void ensureProcessing(pending.id).catch(() => {
        // Pending screen / AppState resume will surface failures.
      });
      allowExitRef.current = true;
      reset();
      router.replace("/pending" as never);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not process recording";
      if (pendingId) await setPendingRecordingError(pendingId, message, { errorKind: processingErrorKind(cause) });
      if (pendingId && (cause instanceof InsufficientBalanceError || cause instanceof SignInRequiredError)) {
        // The recording is saved; the Pending screen offers top-up / sign-in and a retry.
        allowExitRef.current = true;
        reset();
        router.replace("/pending" as never);
        return;
      }
      setError(`${message}. Your recording is safe on this device.`);
    }
  }

  const active = status === "recording" || status === "paused";
  const processing = status === "processing";

  useEffect(() => navigation.addListener("beforeRemove", (event) => {
    if (allowExitRef.current || !active) return;
    event.preventDefault();
    appAlert(
      "Discard this recording?",
      "This recording has not been finished or saved yet.",
      [
        { text: status === "paused" ? "Keep editing" : "Keep recording", style: "cancel" },
        {
          text: "Discard recording",
          style: "destructive",
          onPress: () => {
            void (async () => {
              allowExitRef.current = true;
              setStatus("idle");
              setLevels(EMPTY_LEVELS);
              try { await recorder.stop(); } catch { /* Recorder may already be stopped by the OS. */ }
              reset();
              navigation.dispatch(event.data.action);
            })();
          },
        },
      ],
    );
  }), [active, navigation, recorder, reset, setStatus, status]);

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}> 
      <View style={styles.topCopy}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}> 
          {processing ? "Processing" : active ? (status === "paused" ? "Paused" : "Recording") : "Record"}
        </Text>
        <Text style={[styles.subtitle, { color: colors.muted }]}>
          {processing
            ? "Finding the summary, people, decisions, and next steps."
            : active
              ? "Speak naturally. You can pause whenever you need."
              : "Capture a conversation without taking notes. Keep the phone nearby for clearer Hindi."}
        </Text>
        {calendarEvent && !processing ? (
          <View style={[styles.eventChip, { backgroundColor: colors.accentSoft }]}>
            <Ionicons name="calendar-outline" size={14} color={colors.accent} />
            <Text numberOfLines={1} style={[styles.eventChipText, { color: colors.accent }]}>Linked to: {calendarEvent.title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Unlink calendar event" hitSlop={10} onPress={() => setCalendarEvent(null)}>
              <Ionicons name="close-outline" size={15} color={colors.accent} />
            </Pressable>
          </View>
        ) : null}
        {!active && !processing ? (
          <Text style={[styles.coachTip, { color: colors.faint }]}>
            If several people talk at once, speaker labels may need a quick fix after.
          </Text>
        ) : null}
      </View>
      <View style={styles.visualArea} accessibilityLiveRegion="polite">
        <View style={styles.orbStage}>
          <Animated.View
            style={[
              styles.pulseOuter,
              { borderColor: colors.accentSoft },
              {
                opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.65] }),
                transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.2] }) }],
              },
            ]}
            pointerEvents="none"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              status === "recording"
                ? "Pause recording"
                : status === "paused"
                  ? "Resume recording"
                  : status === "idle" || status === "error"
                    ? "Begin recording"
                    : undefined
            }
            disabled={starting || processing}
            onPress={() => {
              if (status === "idle" || status === "error") void start();
              else if (active) void togglePause();
            }}
            style={({ pressed }) => [
              styles.recordOrb,
              { backgroundColor: processing ? colors.sageSoft : colors.accentSoft, borderColor: colors.surface },
              pressed && !starting && !processing && { opacity: 0.85, transform: [{ scale: 0.97 }] },
            ]}
          >
            <Ionicons
              name={
                processing
                  ? "document-text-outline"
                  : starting
                    ? "hourglass-outline"
                    : status === "paused"
                      ? "play-outline"
                      : status === "recording"
                        ? "pause-outline"
                        : "mic-outline"
              }
              size={38}
              color={processing ? colors.sage : colors.accent}
            />
          </Pressable>
        </View>
        <Text accessibilityLabel={`Recording time ${time(recorderState.durationMillis)}`} style={[styles.timer, { color: colors.ink }]}>
          {time(recorderState.durationMillis)}
        </Text>
        <Text style={[styles.status, { color: colors.muted }]}> 
          {processing
            ? "Processing securely…"
            : starting
              ? "Starting microphone…"
              : status === "paused"
                ? "Paused"
                : status === "recording"
                  ? "Recording · On this device"
                  : "Nothing is sent until you stop"}
        </Text>
        <Waveform levels={levels} active={status === "recording"} color={colors.accent} faint={colors.faint} />
        {muffledHint && !quietPrompt && status === "recording" ? (
          <Text style={[styles.muffledHint, { color: colors.muted }]}>
            Hard to hear — is the phone covered or in a pocket?
          </Text>
        ) : null}
        {distantHint && !quietPrompt && status === "recording" ? (
          <Text style={[styles.muffledHint, { color: colors.muted }]}>
            Hard to hear — move the phone closer for clearer Hindi.
          </Text>
        ) : null}
        {quietPrompt && status === "recording" ? (
          <View accessibilityRole="alert" style={[styles.quietCard, { backgroundColor: colors.surface, borderColor: colors.line }, !isDark && shadows.card]}>
            <View style={styles.quietHeader}>
              <Ionicons name="mic-off-outline" size={20} color={colors.accent} />
              <View style={styles.quietCopy}>
                <Text style={[styles.quietTitle, { color: colors.ink }]}>Is the meeting over?</Text>
                <Text style={[styles.quietBody, { color: colors.muted }]}>No one has spoken for a few minutes.</Text>
              </View>
            </View>
            <View style={styles.quietActions}>
              <Pressable accessibilityRole="button" onPress={clearQuietPrompt}
                style={({ pressed }) => [styles.quietButton, { borderColor: colors.line }, pressed && { opacity: 0.7 }]}>
                <Text style={[styles.quietButtonText, { color: colors.ink }]}>Keep recording</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => void stop()}
                style={({ pressed }) => [styles.quietButton, { backgroundColor: colors.danger, borderColor: colors.danger }, pressed && { opacity: 0.85 }]}>
                <Text style={[styles.quietButtonText, { color: colors.onAccent }]}>Stop recording</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>

      {processing ? (
        <View style={[styles.processingCard, { backgroundColor: colors.surface }, !isDark && shadows.card]}>
          {([
            { icon: "checkmark-circle-outline", label: "Recording saved", done: true },
            {
              icon: processingProgress >= 55 ? "checkmark-circle-outline" : "radio-button-on-outline",
              label: processingProgress >= 55
                ? "Transcript ready"
                : processingProgress >= 10
                  ? "Transcribing audio…"
                  : "Understanding the conversation",
              done: processingProgress >= 55,
            },
            {
              icon: processingProgress >= 100 ? "checkmark-circle-outline" : "ellipse-outline",
              label: processingProgress >= 100 ? "Saved on this device" : "Saving privately on this device",
              done: processingProgress >= 100,
            },
          ] as const).map((step, index) => (
            <View key={step.label} style={styles.processingRow}>
              <Ionicons name={step.icon} size={20} color={step.done ? colors.sage : index === 1 ? colors.accent : colors.faint} />
              <Text style={[styles.processingText, { color: step.done ? colors.muted : colors.ink }]}>{step.label}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {status === "error" && error ? (
        <View style={[styles.errorCard, { backgroundColor: colors.sageSoft }]}>
          <Ionicons name="shield-checkmark-outline" size={23} color={colors.sage} />
          <View style={styles.errorCopy}>
            <Text style={[styles.errorTitle, { color: colors.ink }]}>Your recording is safe</Text>
            <Text style={[styles.errorBody, { color: colors.muted }]}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => router.replace("/pending")} style={styles.savedLink}>
              <Text style={[styles.savedLinkText, { color: colors.sage }]}>View saved recording</Text>
              <Ionicons name="arrow-forward-outline" size={16} color={colors.sage} />
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={styles.controls}>
        {status === "idle" || status === "error" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Begin recording"
            disabled={starting}
            onPress={() => void start()}
            style={({ pressed }) => [
              styles.start,
              { backgroundColor: colors.accent },
              (pressed || starting) && { opacity: 0.8, transform: [{ scale: 0.98 }] },
            ]}
          >
            <View style={[styles.startDot, { backgroundColor: colors.onAccent }]} />
            <Text style={[styles.startText, { color: colors.onAccent }, { color: colors.onAccent }]}>
              {starting ? "Starting…" : status === "error" ? "Record another" : "Start recording"}
            </Text>
          </Pressable>
        ) : active ? (
          <View style={styles.activeControls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={status === "paused" ? "Resume recording" : "Pause recording"}
              onPress={() => void togglePause()}
              style={({ pressed }) => [styles.controlButton, { backgroundColor: colors.surface }, pressed && { opacity: 0.65 }]}
            >
              <Ionicons name={status === "paused" ? "play-outline" : "pause-outline"} size={23} color={colors.ink} />
              <Text style={[styles.controlText, { color: colors.ink }]}>{status === "paused" ? "Resume" : "Pause"}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Stop recording"
              onPress={() => void stop()}
              style={({ pressed }) => [styles.stopButton, { backgroundColor: colors.danger }, pressed && { opacity: 0.85 }]}
            >
              <View style={[styles.stopIcon, { backgroundColor: colors.onAccent }]} />
              <Text style={[styles.stopText, { color: colors.onAccent }]}>Stop</Text>
            </Pressable>
          </View>
        ) : null}
        {!processing ? (
          <View style={styles.reassurance}>
            <Ionicons name={active ? "people-outline" : "lock-closed-outline"} size={15} color={colors.muted} />
            <Text style={[styles.reassuranceText, { color: colors.muted }]}>
              {active ? "Tell the others you're recording." : "Recordings made on your phone stay on your phone."}
            </Text>
          </View>
        ) : null}
      </View>
      <BalanceGateSheet
        reason={gate}
        wallet={wallet}
        busy={gateBusy}
        onClose={() => setGate(null)}
        onPrimary={() => void onGatePrimary()}
        onRecordAnyway={recordAnyway}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  eventChip: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "center", maxWidth: "100%", borderRadius: radii.sm, paddingHorizontal: 12, paddingVertical: 6, marginTop: spacing.sm },
  eventChipText: { flexShrink: 1, fontSize: 12, fontWeight: "800" },
  page: { flex: 1, paddingHorizontal: spacing.xl, paddingBottom: spacing.xl },
  topCopy: { alignItems: "center", paddingTop: spacing.xxl },
  title: { fontSize: typeScale.title1, lineHeight: 40, fontWeight: "800", letterSpacing: -1, textAlign: "center", marginTop: spacing.lg },
  subtitle: { maxWidth: 320, fontSize: typeScale.body, lineHeight: 22, textAlign: "center", marginTop: spacing.xs },
  coachTip: { maxWidth: 300, fontSize: typeScale.caption, lineHeight: 18, textAlign: "center", marginTop: spacing.sm },
  visualArea: { flex: 1, minHeight: 300, alignItems: "center", justifyContent: "center" },
  orbStage: { width: 160, height: 160, alignItems: "center", justifyContent: "center" },
  pulseOuter: { position: "absolute", width: 132, height: 132, borderRadius: 66, borderWidth: 22 },
  recordOrb: { width: 112, height: 112, borderRadius: 56, borderWidth: 10, alignItems: "center", justifyContent: "center", ...shadows.floating },
  timer: { fontSize: 44, fontWeight: "400", letterSpacing: -1.2, fontVariant: ["tabular-nums"], marginTop: spacing.lg },
  status: { fontSize: 13, marginTop: spacing.xs },
  waveform: { width: "100%", height: 70, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3, marginTop: spacing.xl },
  waveBar: { width: 4, borderRadius: 3 },
  muffledHint: {
    maxWidth: 280,
    fontSize: typeScale.caption,
    lineHeight: 18,
    textAlign: "center",
    marginTop: spacing.sm,
  },
  quietCard: { width: "100%", borderWidth: 1, borderRadius: radii.lg, padding: spacing.md, gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.md },
  quietHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  quietCopy: { flex: 1 },
  quietTitle: { fontSize: 15, fontWeight: "800" },
  quietBody: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  quietActions: { flexDirection: "row", gap: spacing.sm },
  quietButton: { flex: 1, minHeight: 44, borderRadius: radii.md, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.sm },
  quietButtonText: { fontSize: 14, fontWeight: "700" },
  processingCard: { borderRadius: radii.lg, padding: spacing.lg, gap: spacing.md, marginBottom: spacing.lg },
  processingRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  processingText: { fontSize: 14, fontWeight: "600" },
  errorCard: { flexDirection: "row", gap: spacing.sm, borderRadius: radii.lg, padding: spacing.md, marginBottom: spacing.md },
  errorCopy: { flex: 1 },
  errorTitle: { fontSize: 15, fontWeight: "800" },
  errorBody: { fontSize: 13, lineHeight: 19, marginTop: 3 },
  savedLink: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start" },
  savedLinkText: { fontSize: 13, fontWeight: "800" },
  controls: { marginTop: "auto" },
  start: { height: 60, borderRadius: radii.lg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  startDot: { width: 14, height: 14, borderRadius: 7 },
  startText: { fontSize: typeScale.bodyLarge, fontWeight: "800" },
  activeControls: { flexDirection: "row", gap: spacing.sm },
  controlButton: { flex: 0.75, height: 60, borderRadius: radii.lg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  controlText: { fontSize: typeScale.body, fontWeight: "700" },
  stopButton: { flex: 1.25, height: 60, borderRadius: radii.lg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  stopIcon: { width: 13, height: 13, borderRadius: 3, },
  stopText: { fontSize: typeScale.bodyLarge, fontWeight: "800" },
  reassurance: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  reassuranceText: { fontSize: typeScale.caption },
});
