/**
 * Web build of expo-secure-store. The desktop shell keeps these small settings
 * (theme, onboarding flags, lock preference) in its own SQLite file; secrets
 * such as the sign-in session never pass through here on desktop.
 */
import { desktopInvoke, isDesktop } from "../desktop";

const prefix = "memory-ai.secure.";

export async function getItemAsync(key: string): Promise<string | null> {
  if (isDesktop()) return desktopInvoke<string | null>("kv_get", { key });
  try {
    return globalThis.localStorage?.getItem(prefix + key) ?? null;
  } catch {
    return null;
  }
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  if (isDesktop()) return desktopInvoke("kv_set", { key, value });
  try {
    globalThis.localStorage?.setItem(prefix + key, value);
  } catch {
    // Storage blocked: the setting just won't persist.
  }
}

export async function deleteItemAsync(key: string): Promise<void> {
  if (isDesktop()) return desktopInvoke("kv_delete", { key });
  try {
    globalThis.localStorage?.removeItem(prefix + key);
  } catch {
    // ignore
  }
}
