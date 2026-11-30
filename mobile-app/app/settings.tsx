import { isDesktop } from "../src/platform/desktop";
import { appAlert } from "../src/components/ConfirmDialog";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { Text } from "../src/components/Text";
import { useRouter } from "expo-router";
import { useAuthStore } from "../src/store/useAuthStore";
import { deleteAllData, isBiometricLockEnabled, setBiometricLockEnabled } from "../src/services/privacy";
import { setUsageSharing, telemetryAvailable, useUsageSharing } from "../src/services/telemetry";
import { crashReportingAvailable, setCrashReports, useCrashReports } from "../src/services/crashReporting";
import { SectionHeader } from "../src/components/ui";
import { radii, shadows, spacing, typeScale, useAppTheme } from "../src/theme";
import { APP_NAME } from "../src/config/brand";

export default function PrivacyScreen() {
  const { colors, isDark } = useAppTheme();
  const router = useRouter();
  const cloud = useAuthStore();
  const [lockEnabled, setLockEnabled] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const usageSharing = useUsageSharing((state) => state.consent === "granted");
  const crashReports = useCrashReports((state) => state.enabled);
  useEffect(() => { void isBiometricLockEnabled().then(setLockEnabled); }, []);

  async function toggleLock(value: boolean): Promise<void> {
    try {
      await setBiometricLockEnabled(value);
      setLockEnabled(value);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (cause) {
      appAlert("Lock wasn’t changed", cause instanceof Error ? cause.message : "Try again");
    }
  }

  function confirmDeleteAll(): void {
    appAlert("Delete everything from this device?", "Every memory, transcript, task, search index, and recording will be permanently removed.", [
      { text: "Keep my memories", style: "cancel" },
      {
        text: "Delete everything",
        style: "destructive",
        onPress: () => {
          setDeleting(true);
          void deleteAllData()
            .then(() => {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              appAlert("Memory cleared", "All local conversation data has been removed.");
            })
            .catch((cause: unknown) => appAlert("Couldn’t delete everything", cause instanceof Error ? cause.message : "Try again"))
            .finally(() => setDeleting(false));
        },
      },
    ]);
  }

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.hero}>
        <View style={[styles.shield, { backgroundColor: colors.sageSoft }]}>
          <Ionicons name="shield-checkmark-outline" size={34} color={colors.sage} />
        </View>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>Private by design</Text>
        <Text style={[styles.intro, { color: colors.muted }]}>Your conversation history lives on this device. Cloud storage is optional and stays off unless you connect Google and turn it on.</Text>
      </View>

      {isDesktop() ? null : <SectionHeader title="Protection" />}
      {isDesktop() ? null : <View style={[styles.settingCard, { backgroundColor: colors.surface }, !isDark && shadows.card]}>
        <View style={[styles.settingIcon, { backgroundColor: colors.accentSoft }]}>
          <Ionicons name="finger-print-outline" size={23} color={colors.accent} />
        </View>
        <View style={styles.settingCopy}>
          <Text style={[styles.settingTitle, { color: colors.ink }]}>Biometric lock</Text>
          <Text style={[styles.settingBody, { color: colors.muted }]}>Require your fingerprint, face, or device passcode when opening {APP_NAME}.</Text>
        </View>
        <Switch
          accessibilityLabel="Biometric lock"
          value={lockEnabled}
          onValueChange={(value) => void toggleLock(value)}
          trackColor={{ false: colors.surfaceMuted, true: colors.sage }}
          thumbColor={colors.surfaceElevated}
        />
      </View>}

      {cloud.status !== "unavailable" ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/cloud" as never)}
          style={({ pressed }) => [styles.settingCard, styles.cloudCard, { backgroundColor: colors.surface }, !isDark && shadows.card, pressed && { opacity: 0.7 }]}
        >
          <View style={[styles.settingIcon, { backgroundColor: colors.accentSoft }]}>
            <Ionicons name={cloud.status === "signedIn" ? "cloud-done-outline" : "cloud-outline"} size={23} color={colors.accent} />
          </View>
          <View style={styles.settingCopy}>
            <Text style={[styles.settingTitle, { color: colors.ink }]}>Store my data in the cloud</Text>
            <Text style={[styles.settingBody, { color: colors.muted }]}>
              {cloud.status !== "signedIn"
                ? "Off. Connect Google first if you want a cloud backup."
                : cloud.cloudSyncEnabled ? "On: memories, folders and profile details sync across your devices. Audio stays on each device." : "Off: your data stays on this device."}
            </Text>
          </View>
          <Ionicons name="chevron-forward-outline" size={18} color={colors.faint} />
        </Pressable>
      ) : null}

      {telemetryAvailable ? (
        <View style={[styles.settingCard, styles.cloudCard, { backgroundColor: colors.surface }, !isDark && shadows.card]}>
          <View style={[styles.settingIcon, { backgroundColor: colors.accentSoft }]}>
            <Ionicons name="stats-chart-outline" size={23} color={colors.accent} />
          </View>
          <View style={styles.settingCopy}>
            <Text style={[styles.settingTitle, { color: colors.ink }]}>Share usage data</Text>
            <Text style={[styles.settingBody, { color: colors.muted }]}>
              Lets us see which features you use, like “recording finished” or “question answered”. Never your recordings, transcripts, questions, answers or names.
            </Text>
          </View>
          <Switch
            accessibilityLabel="Share usage data"
            value={usageSharing}
            onValueChange={(value) => void setUsageSharing(value)}
            trackColor={{ false: colors.surfaceMuted, true: colors.sage }}
            thumbColor={colors.surfaceElevated}
          />
        </View>
      ) : null}

      {crashReportingAvailable ? (
        <View style={[styles.settingCard, styles.cloudCard, { backgroundColor: colors.surface }, !isDark && shadows.card]}>
          <View style={[styles.settingIcon, { backgroundColor: colors.accentSoft }]}>
            <Ionicons name="bug-outline" size={23} color={colors.accent} />
          </View>
          <View style={styles.settingCopy}>
            <Text style={[styles.settingTitle, { color: colors.ink }]}>Send crash reports</Text>
            <Text style={[styles.settingBody, { color: colors.muted }]}>
              When the app crashes, send technical details so we can fix it. No recordings, transcripts, questions or names.
            </Text>
          </View>
          <Switch
            accessibilityLabel="Send crash reports"
            value={crashReports}
            onValueChange={(value) => void setCrashReports(value)}
            trackColor={{ false: colors.surfaceMuted, true: colors.sage }}
            thumbColor={colors.surfaceElevated}
          />
        </View>
      ) : null}

      <SectionHeader title="How your data moves" />
      <View style={[styles.flowCard, { backgroundColor: colors.surface }, !isDark && shadows.card]}>
        {[
          { icon: "mic-outline" as const, title: "Recorded on your device", body: "Recordings made on your phone keep their audio on your phone.", tone: colors.accentSoft, iconColor: colors.accent },
          { icon: "cloud-upload-outline" as const, title: "Transcribed", body: "Audio is sent for transcription, then deleted from our servers.", tone: colors.surfaceMuted, iconColor: colors.muted },
          { icon: "phone-portrait-outline" as const, title: "Saved on your device", body: "The memory is stored on this device. With cloud sync on, transcripts also sync to your other devices.", tone: colors.sageSoft, iconColor: colors.sage },
        ].map((step, index) => (
          <View key={step.title} style={styles.flowRow}>
            <View style={styles.flowRail}>
              <View style={[styles.flowIcon, { backgroundColor: step.tone }]}><Ionicons name={step.icon} size={20} color={step.iconColor} /></View>
              {index < 2 ? <View style={[styles.flowLine, { backgroundColor: colors.line }]} /> : null}
            </View>
            <View style={styles.flowCopy}>
              <Text style={[styles.flowTitle, { color: colors.ink }]}>{step.title}</Text>
              <Text style={[styles.flowBody, { color: colors.muted }]}>{step.body}</Text>
            </View>
          </View>
        ))}
      </View>

      <SectionHeader title="Your control" />
      <View style={[styles.controlCard, { backgroundColor: colors.surface }, !isDark && shadows.card]}>
        <View style={styles.controlRow}>
          <Ionicons name="share-outline" size={21} color={colors.sage} />
          <View style={styles.controlCopy}><Text style={[styles.controlTitle, { color: colors.ink }]}>Export anytime</Text><Text style={[styles.controlBody, { color: colors.muted }]}>Every memory has a readable export option.</Text></View>
        </View>
        <View style={[styles.controlRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
          <Ionicons name="trash-outline" size={21} color={colors.muted} />
          <View style={styles.controlCopy}><Text style={[styles.controlTitle, { color: colors.ink }]}>Delete anytime</Text><Text style={[styles.controlBody, { color: colors.muted }]}>Remove one recording, one memory, or everything.</Text></View>
        </View>
      </View>

      <Pressable
        accessibilityRole="button"
        disabled={deleting}
        onPress={confirmDeleteAll}
        style={({ pressed }) => [styles.deleteButton, { backgroundColor: colors.dangerSoft }, pressed && { opacity: 0.65 }]}
      >
        <Ionicons name="trash-outline" size={19} color={colors.danger} />
        <Text style={[styles.deleteText, { color: colors.danger }]}>{deleting ? "Deleting…" : "Delete all local data"}</Text>
      </Pressable>
      <Text style={[styles.footer, { color: colors.faint }]}>{APP_NAME} · Cloud sync is off until you turn it on · No bot joins unless you choose one</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xxxl },
  hero: { alignItems: "center", paddingHorizontal: spacing.lg, paddingVertical: spacing.xl },
  shield: { width: 76, height: 76, borderRadius: 27, alignItems: "center", justifyContent: "center" },
  heading: { fontSize: typeScale.title1, fontWeight: "800", letterSpacing: -1, marginTop: spacing.lg },
  intro: { maxWidth: 340, fontSize: typeScale.body, lineHeight: 22, textAlign: "center", marginTop: spacing.xs, marginBottom: spacing.md },
  cloudCard: { marginTop: spacing.sm },
  settingCard: { minHeight: 96, borderRadius: radii.lg, flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md },
  settingIcon: { width: 48, height: 48, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  settingCopy: { flex: 1 },
  settingTitle: { fontSize: typeScale.bodyLarge, fontWeight: "800" },
  settingBody: { fontSize: typeScale.caption, lineHeight: 17, marginTop: 3 },
  flowCard: { borderRadius: radii.lg, paddingHorizontal: spacing.md, paddingTop: spacing.md },
  flowRow: { flexDirection: "row", gap: spacing.sm },
  flowRail: { width: 44, alignItems: "center" },
  flowIcon: { width: 42, height: 42, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  flowLine: { width: 1, flex: 1, minHeight: 32, marginVertical: 4 },
  flowCopy: { flex: 1, paddingTop: 3, paddingBottom: spacing.lg },
  flowTitle: { fontSize: 15, fontWeight: "800" },
  flowBody: { fontSize: 13, lineHeight: 19, marginTop: 3 },
  controlCard: { borderRadius: radii.lg, paddingHorizontal: spacing.md },
  controlRow: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  controlCopy: { flex: 1 },
  controlTitle: { fontSize: 15, fontWeight: "700" },
  controlBody: { fontSize: typeScale.caption, lineHeight: 17, marginTop: 2 },
  deleteButton: { minHeight: 54, borderRadius: radii.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs, marginTop: spacing.xxl },
  deleteText: { fontSize: 14, fontWeight: "800" },
  footer: { fontSize: 11, textAlign: "center", marginTop: spacing.lg },
});
