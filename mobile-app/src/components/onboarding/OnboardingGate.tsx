import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { EMPTY_PROFILE, getUserProfile, saveUserProfile } from "../../db/profile";
import { isDesktop } from "../../platform/desktop";
import { requestNotificationPermission } from "../../services/notifications";
import { completeOnboarding, isOnboardingComplete, onboardingNeed } from "../../services/onboarding";
import { useAuthStore } from "../../store/useAuthStore";
import { useAppTheme } from "../../theme";
import { BrandLoader } from "../BrandLoader";
import { UsageSharingPrompt } from "../UsageSharingPrompt";
import { StoryGuide, type StoryFinish } from "./StoryGuide";

/**
 * Covers the whole app until onboarding is done and the person is signed in
 * (sign-in is compulsory). It sits over the navigator rather than replacing it,
 * so routes stay mounted and "Record" can navigate the moment it closes.
 */
export function OnboardingGate() {
  const { colors } = useAppTheme();
  const router = useRouter();
  const status = useAuthStore((state) => state.status);
  const [completed, setCompleted] = useState<boolean | null>(null);

  useEffect(() => {
    void isOnboardingComplete().then(setCompleted).catch(() => setCompleted(false));
  }, []);

  const need = onboardingNeed(completed, status);
  // Once onboarding is done, ask (once) about sharing usage data.
  if (need === "none") return <UsageSharingPrompt ready />;

  async function finish({ destination, name }: StoryFinish): Promise<void> {
    if (name) {
      // Merge, so what Google sign-in filled in (email, full name) is kept.
      const existing = await getUserProfile();
      await saveUserProfile({ ...EMPTY_PROFILE, ...existing, name });
    }
    await completeOnboarding();
    // Ask for notifications now, while setting up: reminders and meeting alerts
    // are silently dropped by the system until this is allowed.
    await requestNotificationPermission().catch(() => false);
    setCompleted(true);
    if (destination === "record") router.push("/record");
  }

  return (
    <View style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: colors.background }]}>
      {need === "wait" ? <BrandLoader /> : (
        // Desktop: a centred column instead of a full-width wall of text.
        <View style={[styles.column, isDesktop() && styles.desktopColumn]}>
          <StoryGuide key={need} mode={need} onFinish={finish} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { zIndex: 1000, elevation: 1000 },
  column: { flex: 1, width: "100%" },
  desktopColumn: { maxWidth: 600, alignSelf: "center", paddingVertical: 24 },
});
