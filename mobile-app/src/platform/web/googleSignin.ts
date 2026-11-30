/**
 * Web build of @react-native-google-signin. Desktop signs in through the
 * desktop shell's browser flow instead (see cloudAuth), so these are inert.
 */
export const statusCodes = { IN_PROGRESS: "IN_PROGRESS", SIGN_IN_CANCELLED: "SIGN_IN_CANCELLED" } as const;

export function isErrorWithCode(_error: unknown): _error is { code: string; message: string } {
  return false;
}
export function isSuccessResponse(_response: unknown): boolean {
  return false;
}
export const GoogleSignin = {
  configure(_options?: unknown): void {},
  async hasPlayServices(_options?: unknown): Promise<boolean> {
    return false;
  },
  async signIn(): Promise<never> {
    throw new Error("Use the desktop sign-in");
  },
  async signOut(): Promise<void> {},
};
