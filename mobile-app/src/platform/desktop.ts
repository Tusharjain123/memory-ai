/**
 * Bridge to the Memory AI desktop shell (Tauri). The same screens run on the
 * phone and inside the desktop app; on desktop, storage and sign-in are owned by
 * the native side and reached through these commands.
 */
type TauriGlobal = { core: { invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T> } };

function tauri(): TauriGlobal | null {
  const scope = globalThis as { __TAURI__?: TauriGlobal };
  return scope.__TAURI__ ?? null;
}

/**
 * Test harness only: a page that sets window.__PHONE_PREVIEW__ renders the
 * phone layout while storage still goes through the (fake) bridge, to check
 * phone screens in a browser. A runtime flag, so no build can ship with it.
 */
function phonePreview(): boolean {
  return (globalThis as { __PHONE_PREVIEW__?: boolean }).__PHONE_PREVIEW__ === true;
}

export function isDesktop(): boolean {
  return tauri() !== null && !phonePreview();
}

export async function desktopInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const bridge = tauri();
  if (!bridge) throw new Error("This feature needs the Memory desktop app");
  try {
    return await bridge.core.invoke<T>(command, args);
  } catch (cause) {
    // Tauri rejects with the command's error string.
    throw cause instanceof Error ? cause : new Error(String(cause));
  }
}

export type DesktopAccount = { accessToken: string; email: string | null; userId: string };

/** Supabase user id from the access token's `sub` claim. */
function subject(token: string): string | null {
  try {
    const part = token.split(".")[1] ?? "";
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    const sub = (JSON.parse(json) as { sub?: unknown }).sub;
    return typeof sub === "string" ? sub : null;
  } catch {
    return null;
  }
}

/** The account the desktop shell is signed in with; null when signed out. */
export async function desktopAccount(): Promise<DesktopAccount | null> {
  const account = await desktopInvoke<{ accessToken: string; email: string | null } | null>("account");
  if (!account) return null;
  const userId = subject(account.accessToken);
  return userId ? { ...account, userId } : null;
}
