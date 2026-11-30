import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from "expo-audio";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { getUserProfile } from "../../db/profile";
import { desktopInvoke, isDesktop } from "../../platform/desktop";
import { connectGoogle } from "../../services/cloudAuth";
import { connectCalendar } from "../../services/googleWorkspace";
import { useAuthStore } from "../../store/useAuthStore";
import { radii, spacing, useAppTheme } from "../../theme";
import { openSystemSettings } from "../../utils/openExternal";
import { Text, TextInput } from "../Text";
import { FinaleScene, LeavesScene, LoomScene, NameLeaf, SignInScene, WeaveScene, WovenAnswer } from "./art";
import { MicScene } from "../illustrations/scenes";
import { OnboardingFrame } from "./OnboardingFrame";
import { PromiseRow, StatusLine } from "./parts";
import { CHAPTERS, SIGN_IN_AGAIN, WOVEN_ANSWER, type ChapterId } from "./story";

export type StoryFinish = { destination: "home" | "record"; name: string };

type DesktopStatus = { permissions: { microphone: boolean; systemAudio: boolean } };

/**
 * The woven onboarding story. Sign-in is compulsory: the sign-in chapter has
 * no skip, and "Skip" on the story chapters jumps straight to it.
 * `mode="signin"` is for people who finished before but are signed out now.
 */
export function StoryGuide({ mode, onFinish }: { mode: "story" | "signin"; onFinish: (result: StoryFinish) => Promise<void> }) {
  const { colors } = useAppTheme();
  const authStatus = useAuthStore((state) => state.status);
  const email = useAuthStore((state) => state.email);
  const calendarStatus = useAuthStore((state) => state.calendarStatus);
  const signedIn = authStatus === "signedIn";
  const cloudAvailable = authStatus !== "unavailable";

  const chapters = useMemo<ChapterId[]>(() => {
    if (mode === "signin") return ["signin"];
    return ["leaves", "weave", "loom", ...(cloudAvailable ? (["signin"] as const) : []), "name", "ear", "finale"];
  }, [cloudAvailable, mode]);

  const [index, setIndex] = useState(0);
  const chapter = chapters[Math.min(index, chapters.length - 1)]!;
  const [woven, setWoven] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<null | "google" | "mic" | "calendar" | "finish">(null);
  const [error, setError] = useState<string | null>(null);
  const [mic, setMic] = useState<"unknown" | "granted" | "denied">("unknown");
  const [systemAudio, setSystemAudio] = useState(!isDesktop());

  const go = useCallback((to: number) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setError(null);
    setIndex(Math.max(0, Math.min(to, chapters.length - 1)));
  }, [chapters.length]);
  const next = () => go(index + 1);
  const back = index > 0 ? () => go(index - 1) : undefined;

  // Prefill the name once from the profile (Google sign-in fills it on the
  // phone). Only once, so clearing the field doesn't bring it back.
  const prefilled = useRef(false);
  useEffect(() => {
    if (chapter !== "name" || prefilled.current) return;
    prefilled.current = true;
    void getUserProfile()
      .then((profile) => { if (profile?.name) setName((current) => current || profile.name); })
      .catch(() => undefined);
  }, [chapter]);

  // Permissions already granted earlier count as done.
  const refreshPermissions = useCallback(async () => {
    if (isDesktop()) {
      const status = await desktopInvoke<DesktopStatus>("get_status").catch(() => null);
      if (status) {
        setMic(status.permissions.microphone ? "granted" : "unknown");
        setSystemAudio(status.permissions.systemAudio);
      }
      return;
    }
    const permission = await getRecordingPermissionsAsync().catch(() => null);
    if (permission?.granted) setMic("granted");
  }, []);
  useEffect(() => {
    if (chapter !== "ear") return undefined;
    void refreshPermissions();
    // Desktop permissions are granted in System Settings; notice when they change.
    const timer = isDesktop() ? setInterval(() => void refreshPermissions(), 1500) : null;
    return () => { if (timer) clearInterval(timer); };
  }, [chapter, refreshPermissions]);

  function weave(): void {
    setWoven(true);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  }

  async function signIn(): Promise<void> {
    setBusy("google");
    setError(null);
    try {
      const ok = await connectGoogle();
      if (!ok) {
        setError("Sign-in was cancelled. Reweave needs a Google account to weave your memories.");
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      if (mode === "signin") await finish("home");
      else setTimeout(() => go(index + 1), 500);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't sign in. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function askMic(): Promise<void> {
    setBusy("mic");
    try {
      if (isDesktop()) {
        await desktopInvoke("request_permissions");
        await refreshPermissions();
        return;
      }
      const permission = await requestRecordingPermissionsAsync();
      setMic(permission.granted ? "granted" : "denied");
      if (permission.granted) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch {
      setMic("denied");
    } finally {
      setBusy(null);
    }
  }

  async function weaveMeetings(): Promise<void> {
    setBusy("calendar");
    setError(null);
    try {
      await connectCalendar();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't connect Google Calendar.");
    } finally {
      setBusy(null);
    }
  }

  async function finish(destination: "home" | "record"): Promise<void> {
    if (busy === "finish") return;
    setBusy("finish");
    try {
      await onFinish({ destination, name: name.trim() });
    } finally {
      setBusy(null);
    }
  }

  const signinIndex = chapters.indexOf("signin");
  const progress = (Math.min(index, chapters.length - 1) + 1) / chapters.length;
  // Story chapters can skip ahead, but never past sign-in.
  const skipTarget = signinIndex >= 0 ? signinIndex : chapters.indexOf("name");
  const skipToSignin = skipTarget > index ? () => go(skipTarget) : undefined;
  const common = { stepKey: chapter, progress, onBack: mode === "signin" ? undefined : back };
  const copy = CHAPTERS[chapter];
  const first = name.trim().split(/\s+/)[0] ?? "";

  switch (chapter) {
    case "leaves":
      return (
        <OnboardingFrame {...common} onSkip={skipToSignin} title={copy.title} body={copy.body} art={<LeavesScene />}
          primary={{ label: "Follow the thread", onPress: next }} />
      );

    case "weave":
      return (
        <OnboardingFrame
          {...common}
          onSkip={skipToSignin}
          title={copy.title}
          body={copy.body}
          art={<WeaveScene woven={woven} />}
          primary={woven
            ? { label: "Continue", onPress: next }
            : { label: "Weave them together", icon: "git-merge-outline", onPress: weave }}
        >
          {woven ? <WovenAnswer answer={WOVEN_ANSWER.answer} sources={WOVEN_ANSWER.sources} /> : null}
        </OnboardingFrame>
      );

    case "loom":
      return (
        <OnboardingFrame {...common} onSkip={skipToSignin} title={copy.title} body={copy.body} art={<LoomScene />}
          primary={{ label: "Sounds right", onPress: next }}>
          <View style={styles.stack}>
            <PromiseRow icon="phone-portrait-outline" title="Woven on this device" body="Memories live here. Cloud sync stays off until you turn it on." />
            <PromiseRow icon="cloud-upload-outline" title="Audio is transcribed, then removed" body="Recordings are sent for transcription and deleted from our servers afterwards." />
            <PromiseRow icon="people-outline" title="No bot joins unless you send one" body="Nothing listens in on a meeting you didn't choose." />
            <PromiseRow icon="checkmark-circle-outline" title="You choose which threads to keep" body="Promises and facts wait for your OK." />
          </View>
        </OnboardingFrame>
      );

    case "signin": {
      const again = mode === "signin" ? SIGN_IN_AGAIN : null;
      return (
        <OnboardingFrame
          {...common}
          eyebrow={again?.eyebrow}
          title={signedIn && !again ? "You're in. Let's weave." : again?.title ?? copy.title}
          body={signedIn && !again ? undefined : again?.body ?? copy.body}
          art={<SignInScene signedIn={signedIn} />}
          primary={signedIn
            ? { label: "Continue", onPress: mode === "signin" ? () => void finish("home") : next, busy: busy === "finish" }
            : { label: "Continue with Google", icon: "logo-google", onPress: () => void signIn(), busy: busy === "google" }}
        >
          {signedIn ? <StatusLine tone="success" text={email ? `Signed in as ${email}` : "Signed in with Google"} /> : null}
          {busy === "google" && isDesktop() ? <StatusLine tone="info" text="Finish signing in in your browser. This updates on its own." /> : null}
          {error ? <StatusLine tone="error" text={error} /> : null}
        </OnboardingFrame>
      );
    }

    case "name":
      return (
        <OnboardingFrame
          {...common}
         
          title={copy.title}
          body={copy.body}
          art={<NameLeaf name={name} />}
          primary={{ label: "Stitch it in", icon: "checkmark-outline", onPress: next, disabled: !name.trim() }}
        >
          <TextInput
            accessibilityLabel="Your name"
            value={name}
            onChangeText={setName}
            onSubmitEditing={() => { if (name.trim()) next(); }}
            autoFocus
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            returnKeyType="next"
            maxLength={60}
            placeholder="Your name"
            placeholderTextColor={colors.faint}
            style={[styles.input, { color: colors.ink, backgroundColor: colors.surface, borderColor: name.trim() ? colors.accent : colors.line }, NO_WEB_OUTLINE]}
          />
        </OnboardingFrame>
      );

    case "ear": {
      const ready = mic === "granted" && systemAudio;
      const calendarOn = calendarStatus === "connected";
      return (
        <OnboardingFrame
          {...common}
          onSkip={() => go(chapters.indexOf("finale"))}
         
          title={copy.title}
          body={isDesktop()
            ? `${copy.body} Allow the microphone for your voice, and Screen & System Audio Recording to hear the other side of calls.`
            : `${copy.body} Allow the microphone so it can hear.`}
          art={<MicScene size={220} />}
          primary={ready
            ? { label: "Continue", onPress: next }
            : { label: isDesktop() ? "Allow access" : "Allow microphone", icon: "mic-outline", onPress: () => void askMic(), busy: busy === "mic" }}
          secondary={ready ? undefined : { label: "Later", onPress: next }}
        >
          <View style={styles.stack}>
            {isDesktop() ? (
              <>
                <PermissionRow ok={mic === "granted"} label="Microphone" onOpen={() => void openSystemSettings("microphone")} />
                <PermissionRow ok={systemAudio} label="Screen & System Audio Recording" onOpen={() => void openSystemSettings("screen")} />
              </>
            ) : mic === "granted" ? <StatusLine tone="success" text="Microphone ready" /> : mic === "denied" ? (
              <Pressable accessibilityRole="button" onPress={() => void openSystemSettings()}>
                <StatusLine tone="info" text="Microphone is off. Tap to open Settings." />
              </Pressable>
            ) : null}
            {signedIn ? (
              <Pressable
                accessibilityRole="button"
                disabled={calendarOn || busy === "calendar"}
                onPress={() => void weaveMeetings()}
                style={({ pressed }) => [styles.option, { borderColor: calendarOn ? colors.sage : colors.line, backgroundColor: colors.surface }, pressed && { opacity: 0.8 }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optionTitle, { color: colors.ink }]}>{calendarOn ? "Meetings woven in" : "Weave in your meetings"}</Text>
                  <Text style={[styles.optionBody, { color: colors.muted }]}>
                    {calendarOn ? "Your Google Calendar shows up on Today." : busy === "calendar" ? (isDesktop() ? "Finish in your browser…" : "Connecting…") : "Optional: see upcoming meetings and import Meet transcripts."}
                  </Text>
                </View>
                <Text style={[styles.optionTag, { color: calendarOn ? colors.sage : colors.accent }]}>{calendarOn ? "On" : "Connect"}</Text>
              </Pressable>
            ) : null}
            {error ? <StatusLine tone="error" text={error} /> : null}
          </View>
        </OnboardingFrame>
      );
    }

    case "finale":
      return (
        <OnboardingFrame
          {...common}
         
          title={first ? `Your first thread is waiting, ${first}.` : copy.title}
          body={copy.body}
          art={<FinaleScene />}
          primary={{ label: "Record a conversation", icon: "mic-outline", onPress: () => void finish("record"), busy: busy === "finish" }}
          secondary={{ label: "Explore Reweave", onPress: () => void finish("home"), disabled: busy === "finish" }}
        />
      );
  }
}

function PermissionRow({ ok, label, onOpen }: { ok: boolean; label: string; onOpen: () => void }) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.option, { borderColor: ok ? colors.sage : colors.line, backgroundColor: colors.surface }]}>
      <Text style={[styles.optionTitle, { color: colors.ink, flex: 1 }]}>{label}</Text>
      {ok ? (
        <Text style={[styles.optionTag, { color: colors.sage }]}>Allowed</Text>
      ) : (
        <Pressable accessibilityRole="button" onPress={onOpen} hitSlop={8}>
          <Text style={[styles.optionTag, { color: colors.accent }]}>Open settings</Text>
        </Pressable>
      )}
    </View>
  );
}

// The border already shows focus; drop the browser's blue focus ring on desktop.
const NO_WEB_OUTLINE = { outlineStyle: "none" } as object;

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  input: { minHeight: 54, borderWidth: 1.5, borderRadius: radii.md, paddingHorizontal: spacing.md, fontSize: 18 },
  option: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderWidth: 1, borderRadius: radii.md, padding: spacing.sm },
  optionTitle: { fontSize: 14, fontWeight: "600" },
  optionBody: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  optionTag: { fontSize: 13, fontWeight: "600" },
});
