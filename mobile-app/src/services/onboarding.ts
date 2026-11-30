import * as SecureStore from "expo-secure-store";

// v2: the woven story onboarding (with compulsory Google sign-in and a name).
const ONBOARDING_KEY = "memory-ai.onboarding-complete.v2";

export type AuthStatus = "unavailable" | "loading" | "signedOut" | "signedIn";
export type OnboardingNeed = "none" | "story" | "signin" | "wait";

/**
 * What the app must show before anything else. Sign-in is compulsory, so a
 * signed-out person always lands in onboarding: the whole story the first
 * time, or just the sign-in chapter after that. Builds without cloud config
 * ("unavailable", local development) skip the sign-in requirement.
 */
export function onboardingNeed(completed: boolean | null, status: AuthStatus): OnboardingNeed {
  if (completed === null || status === "loading") return "wait";
  if (!completed) return "story";
  if (status === "signedOut") return "signin";
  return "none";
}

export async function isOnboardingComplete(): Promise<boolean> {
  return (await SecureStore.getItemAsync(ONBOARDING_KEY)) === "true";
}

export async function completeOnboarding(): Promise<void> {
  await SecureStore.setItemAsync(ONBOARDING_KEY, "true");
}

const CHECKLIST_DISMISSED_KEY = "memory-ai.getting-started-dismissed.v1";
const FIRST_MEMORY_CELEBRATED_KEY = "memory-ai.first-memory-celebrated.v1";

export async function isChecklistDismissed(): Promise<boolean> {
  return (await SecureStore.getItemAsync(CHECKLIST_DISMISSED_KEY)) === "true";
}

export async function dismissChecklist(): Promise<void> {
  await SecureStore.setItemAsync(CHECKLIST_DISMISSED_KEY, "true");
}

/** True exactly once: the first time it's asked after a first memory exists. */
export async function claimFirstMemoryCelebration(): Promise<boolean> {
  if (await SecureStore.getItemAsync(FIRST_MEMORY_CELEBRATED_KEY)) return false;
  await SecureStore.setItemAsync(FIRST_MEMORY_CELEBRATED_KEY, "true");
  return true;
}
