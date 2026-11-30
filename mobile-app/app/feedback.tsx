import { appAlert } from "../src/components/ConfirmDialog";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text, TextInput } from "../src/components/Text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { submitFeedback, type FeedbackCategory } from "../src/services/feedback";
import { radii, spacing, typeScale, useAppTheme } from "../src/theme";
import { APP_NAME } from "../src/config/brand";
import { isDesktop } from "../src/platform/desktop";
import { formatKeys } from "../src/components/desktop/shortcuts";
import { useAuthStore } from "../src/store/useAuthStore";

const MIN_LENGTH = 10;

/** Heading and prompt for each way in (the sidebar's Help menu picks the topic). */
const INTROS: Partial<Record<FeedbackCategory, { title: string; body: string; placeholder: string }>> = {
  bug: {
    title: "Report a problem",
    body: "Tell us what you were doing and what went wrong. Steps to reproduce it help us fix it fast.",
    placeholder: "What were you doing, what did you expect, and what happened instead?",
  },
  suggestion: {
    title: "Suggest an idea",
    body: "What would make this more useful for you? Small ideas are welcome too.",
    placeholder: "What would you like to be able to do?",
  },
  other: {
    title: "Contact the team",
    body: "Questions about your account, billing or anything else. Add your email and we'll reply.",
    placeholder: "How can we help?",
  },
};

function isCategory(value: unknown): value is FeedbackCategory {
  return CATEGORIES.some((item) => item.value === value);
}

const CATEGORIES: Array<{ value: FeedbackCategory; label: string }> = [
  { value: "experience", label: "Experience" },
  { value: "transcription", label: "Transcription" },
  { value: "bug", label: "Bug" },
  { value: "suggestion", label: "Suggestion" },
  { value: "other", label: "Other" },
];

export default function FeedbackScreen() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const params = useLocalSearchParams<{ category?: string }>();
  const accountEmail = useAuthStore((state) => (state.status === "signedIn" ? state.email : null));
  const [category, setCategory] = useState<FeedbackCategory>(isCategory(params.category) ? params.category : "experience");
  const [rating, setRating] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  // Signed in: reply to the account email unless they change it.
  const [email, setEmail] = useState(accountEmail ?? "");
  const [sending, setSending] = useState(false);
  // Desktop has no native alerts, so the result is shown on the page.
  const [status, setStatus] = useState<{ kind: "sent" } | { kind: "error"; message: string } | null>(null);
  const desktop = isDesktop();

  // Opening the Help menu again with another topic switches the form to it.
  useEffect(() => {
    if (isCategory(params.category)) setCategory(params.category);
  }, [params.category]);
  useEffect(() => {
    if (accountEmail) setEmail((current) => current || accountEmail);
  }, [accountEmail]);

  const valid = message.trim().length >= MIN_LENGTH && !sending;
  const intro = INTROS[category];
  const sendRef = useRef<() => Promise<void>>(async () => undefined);

  // Desktop: ⌘/Ctrl+Enter sends.
  useEffect(() => {
    if (!desktop) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        void sendRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [desktop]);

  async function send(): Promise<void> {
    if (!valid) return;
    setSending(true);
    setStatus(null);
    try {
      await submitFeedback({
        category,
        message: message.trim(),
        rating,
        email: email.trim() || null,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (desktop) {
        setStatus({ kind: "sent" });
      } else {
        appAlert("Thank you", "Your feedback was sent. It will help shape the next version.", [
          { text: "Done", onPress: () => router.back() },
        ]);
      }
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "Please try again.";
      if (desktop) setStatus({ kind: "error", message: text });
      else appAlert("Feedback wasn’t sent", text);
    } finally {
      setSending(false);
    }
  }

  sendRef.current = send;

  if (status?.kind === "sent") {
    return (
      <View style={[styles.page, styles.done, { backgroundColor: colors.background }]}>
        <View style={[styles.icon, { backgroundColor: colors.sageSoft }]}>
          <Ionicons name="checkmark-outline" size={30} color={colors.sage} />
        </View>
        <Text accessibilityRole="header" style={[styles.doneTitle, { color: colors.ink }]}>Thank you, it’s with the team</Text>
        <Text style={[styles.doneBody, { color: colors.muted }]}>
          {email.trim() ? `We’ll reply to ${email.trim()} if we need more detail.` : "We read every message. Add an email next time if you’d like a reply."}
        </Text>
        <View style={styles.doneActions}>
          <Pressable accessibilityRole="button" onPress={() => { setStatus(null); setMessage(""); setRating(null); }} style={[styles.doneButton, { borderColor: colors.line }]}>
            <Text style={[styles.doneButtonText, { color: colors.ink }]}>Send another</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => (router.canGoBack() ? router.back() : router.navigate("/" as never))} style={[styles.doneButton, { backgroundColor: colors.ink, borderColor: colors.ink }]}>
            <Text style={[styles.doneButtonText, { color: colors.background }]}>Done</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={[styles.page, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={[styles.icon, { backgroundColor: colors.accentSoft }]}>
          <Ionicons name="chatbubble-ellipses-outline" size={28} color={colors.accent} />
        </View>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>{intro?.title ?? `Help improve ${APP_NAME}`}</Text>
        <Text style={[styles.intro, { color: colors.muted }]}>
          {intro?.body ?? "Tell us what worked, what felt confusing, or what you need next."} Please don’t include private conversation content.
        </Text>

        <Text style={[styles.label, { color: colors.ink }]}>What is this about?</Text>
        <View style={styles.chips}>
          {CATEGORIES.map((item) => {
            const selected = item.value === category;
            return <Pressable key={item.value} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => setCategory(item.value)} style={[styles.chip, { backgroundColor: selected ? colors.accentSoft : colors.surface, borderColor: selected ? colors.accent : colors.line }]}>
              <Text style={[styles.chipText, { color: selected ? colors.accent : colors.ink }]}>{item.label}</Text>
            </Pressable>;
          })}
        </View>

        <Text style={[styles.label, { color: colors.ink }]}>How was your experience? <Text style={{ color: colors.faint }}>(optional)</Text></Text>
        <View style={styles.rating}>
          {[1, 2, 3, 4, 5].map((value) => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={`${value} out of 5`} accessibilityState={{ selected: rating === value }} onPress={() => setRating(rating === value ? null : value)} hitSlop={5}>
            <Ionicons name={rating != null && value <= rating ? "star" : "star-outline"} size={32} color={rating != null && value <= rating ? colors.accent : colors.faint} />
          </Pressable>)}
        </View>

        <Text style={[styles.label, { color: colors.ink }]}>Your feedback</Text>
        <TextInput accessibilityLabel="Feedback message" value={message} onChangeText={setMessage} placeholder={intro?.placeholder ?? "What happened, and what would have made it better?"} placeholderTextColor={colors.faint} multiline maxLength={4000} textAlignVertical="top" style={[styles.message, { color: colors.ink, backgroundColor: colors.surface, borderColor: colors.line }]} />
        <View style={styles.counterRow}>
          <Text style={[styles.counter, { color: colors.faint }]}>
            {message.trim().length > 0 && message.trim().length < MIN_LENGTH ? `A few more words (${MIN_LENGTH - message.trim().length} characters)` : ""}
          </Text>
          <Text style={[styles.counter, { color: colors.faint }]}>{message.length}/4000</Text>
        </View>

        <Text style={[styles.label, { color: colors.ink }]}>Email <Text style={{ color: colors.faint }}>(optional)</Text></Text>
        <TextInput accessibilityLabel="Feedback contact email" value={email} onChangeText={setEmail} placeholder={accountEmail ? accountEmail : "Only if you want a reply"} placeholderTextColor={colors.faint} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={320} style={[styles.input, { color: colors.ink, backgroundColor: colors.surface, borderColor: colors.line }]} />

        {status?.kind === "error" ? (
          <View accessibilityLiveRegion="polite" style={[styles.errorBox, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
            <Text style={[styles.errorTitle, { color: colors.danger }]}>Your message wasn’t sent</Text>
            <Text style={[styles.errorBody, { color: colors.ink }]}>{status.message.replace(/[.!]?\s*$/, ".")} Your text is still here; try again in a moment.</Text>
          </View>
        ) : null}
        <Pressable accessibilityRole="button" disabled={!valid} onPress={() => void send()} style={[styles.submit, { backgroundColor: valid ? colors.accent : colors.surfaceMuted }]}>
          <Text style={[styles.submitText, { color: valid ? colors.onAccent : colors.faint }]}>{sending ? "Sending…" : "Send feedback"}</Text>
          {desktop && valid ? <Text style={[styles.submitHint, { color: colors.onAccent }]}>{formatKeys({ mod: true, key: "enter" })}</Text> : null}
        </Pressable>
        <Text style={[styles.privacy, { color: colors.faint }]}>Feedback, app version and device platform are sent to {APP_NAME}. Your recordings and transcripts are not attached.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: 48 },
  icon: { width: 58, height: 58, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  heading: { fontSize: typeScale.title1, fontWeight: "800", letterSpacing: -0.8, marginTop: spacing.md },
  intro: { fontSize: typeScale.body, lineHeight: 22, marginTop: spacing.xs, marginBottom: spacing.xl },
  label: { fontSize: 14, fontWeight: "800", marginTop: spacing.md, marginBottom: spacing.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  chip: { minHeight: 42, borderWidth: 1, borderRadius: radii.sm, justifyContent: "center", paddingHorizontal: spacing.md },
  chipText: { fontSize: 13, fontWeight: "700" },
  rating: { flexDirection: "row", gap: spacing.sm, paddingVertical: spacing.xs },
  message: { minHeight: 150, borderWidth: 1, borderRadius: radii.md, padding: spacing.md, fontSize: typeScale.body, lineHeight: 22 },
  counter: { fontSize: 11, textAlign: "right", marginTop: 4 },
  counterRow: { flexDirection: "row", justifyContent: "space-between" },
  submitHint: { fontSize: 10, opacity: 0.7, marginTop: 2 },
  errorBox: { borderWidth: 1, borderRadius: radii.md, padding: spacing.md, marginTop: spacing.lg, gap: 4 },
  errorTitle: { fontSize: 13, fontWeight: "700" },
  errorBody: { fontSize: 12, lineHeight: 18 },
  done: { alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.sm },
  doneTitle: { fontSize: typeScale.title3, fontWeight: "700", marginTop: spacing.sm, textAlign: "center" },
  doneBody: { fontSize: typeScale.body, lineHeight: 22, textAlign: "center", maxWidth: 420 },
  doneActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  doneButton: { minHeight: 42, borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: spacing.lg, alignItems: "center", justifyContent: "center" },
  doneButtonText: { fontSize: 14, fontWeight: "600" },
  input: { minHeight: 54, borderWidth: 1, borderRadius: radii.md, paddingHorizontal: spacing.md, fontSize: typeScale.body },
  submit: { minHeight: 56, borderRadius: radii.lg, alignItems: "center", justifyContent: "center", marginTop: spacing.xl },
  submitText: { fontSize: 16, fontWeight: "800" },
  privacy: { fontSize: 11, lineHeight: 17, textAlign: "center", marginTop: spacing.md, paddingHorizontal: spacing.md },
});
