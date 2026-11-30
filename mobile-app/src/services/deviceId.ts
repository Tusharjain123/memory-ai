import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { desktopInvoke, isDesktop } from "../platform/desktop";

const KEY = "memory-ai.device-id";
let cached: Promise<string> | null = null;

/**
 * Stable id for this install, so recordings it makes or asks for are delivered
 * back here. On desktop it is the recorder's own id (one computer, one id).
 */
export function getDeviceId(): Promise<string> {
  cached ??= load().catch((cause: unknown) => {
    cached = null; // retry next time rather than caching a failure
    throw cause;
  });
  return cached;
}

async function load(): Promise<string> {
  if (isDesktop()) {
    const status = await desktopInvoke<{ deviceId: string | null }>("get_status");
    if (status.deviceId) return status.deviceId;
    throw new Error("The desktop recorder isn't set up");
  }
  const existing = await SecureStore.getItemAsync(KEY);
  if (existing && /^[A-Za-z0-9_-]{8,100}$/.test(existing)) return existing;
  const created = `phone-${Crypto.randomUUID().replace(/-/g, "")}`;
  await SecureStore.setItemAsync(KEY, created);
  return created;
}
