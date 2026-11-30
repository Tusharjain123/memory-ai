/** Web build of expo-local-authentication: no biometric unlock on desktop yet. */
export async function hasHardwareAsync(): Promise<boolean> {
  return false;
}
export async function isEnrolledAsync(): Promise<boolean> {
  return false;
}
export async function authenticateAsync(_options?: unknown): Promise<{ success: boolean; error?: string }> {
  // The lock can't be turned on here (no hardware), so an existing app is never locked out.
  return { success: true };
}
