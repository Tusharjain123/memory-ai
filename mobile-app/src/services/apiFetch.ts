import { API_URL } from "../config/api";
import type { ReachedLimit } from "./wallet";
import { desktopAccount, isDesktop } from "../platform/desktop";
import { getSupabase } from "./supabase";

/** AI work needs an account (it spends wallet credit). */
export class SignInRequiredError extends Error {
  constructor() {
    super("Sign in with Google to turn recordings into memories. New accounts get 5,000 free tokens.");
    this.name = "SignInRequiredError";
  }
}

/** The wallet can't cover this work; the recording stays on the device. */
export class InsufficientBalanceError extends Error {
  constructor(message: string, readonly balanceMicros: number, readonly requiredMicros: number) {
    super(message);
    this.name = "InsufficientBalanceError";
  }
}

/** The server refused because this is part of Reweave Pro. */
export class ProRequiredError extends Error {
  constructor(message: string, readonly feature: string | null) {
    super(message);
    this.name = "ProRequiredError";
  }
}

/** The server refused because the plan's limit is used up (bot meetings, MCP connections). */
export class LimitReachedError extends Error {
  constructor(message: string, readonly limit: ReachedLimit) {
    super(message);
    this.name = "LimitReachedError";
  }
}

export async function accessToken(): Promise<string | null> {
  if (isDesktop()) return (await desktopAccount())?.accessToken ?? null;
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Authorization header for signed-in backend calls; throws when signed out. */
export async function authHeaders(): Promise<Record<string, string>> {
  const token = await accessToken();
  if (!token) throw new SignInRequiredError();
  return { Authorization: `Bearer ${token}` };
}

/**
 * Turns a failed backend response into a readable error: the server's
 * message (not raw JSON), with typed errors for sign-in and low balance.
 */
export async function readApiError(response: Response, fallback: string): Promise<Error> {
  const text = await response.text().catch(() => "");
  let body: { message?: unknown; code?: string; feature?: string; balanceMicros?: number; requiredMicros?: number; metric?: string; used?: number; limit?: number } = {};
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    // plain-text error
  }
  const trimmed = text.trim();
  const message = typeof body.message === "string" && body.message.trim()
    ? body.message
    : trimmed && !trimmed.startsWith("{") ? trimmed : `${fallback} (${response.status})`;
  if (response.status === 401) return new SignInRequiredError();
  if (body.code === "pro_required") return new ProRequiredError(message, typeof body.feature === "string" ? body.feature : null);
  if (body.code === "limit_reached" && (body.metric === "bot_meetings" || body.metric === "mcp_connections")) {
    return new LimitReachedError(message, { metric: body.metric, used: Number(body.used ?? 0), limit: Number(body.limit ?? 0) });
  }
  if (response.status === 402 || body.code === "insufficient_balance") {
    return new InsufficientBalanceError(message, Number(body.balanceMicros ?? 0), Number(body.requiredMicros ?? 0));
  }
  return new Error(message);
}

/** A new access token, after the backend rejected the cached one. */
export async function refreshAccessToken(): Promise<string | null> {
  // The desktop shell refreshes on its own whenever a token is asked for.
  if (isDesktop()) return (await desktopAccount())?.accessToken ?? null;
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.auth.refreshSession();
  return error ? null : data.session?.access_token ?? null;
}

/**
 * fetch with the user's token. Token refresh pauses while the app is in the
 * background, so the first request after reopening can carry an expired
 * token; on a 401 this refreshes once and retries before giving up.
 */
export async function fetchWithAuth(url: string, init: RequestInit = {}): Promise<Response> {
  const send = (token: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    return fetch(url, { ...init, headers });
  };
  const token = await accessToken();
  if (!token) throw new SignInRequiredError();
  const response = await send(token);
  if (response.status !== 401) return response;
  const fresh = await refreshAccessToken().catch(() => null);
  if (!fresh || fresh === token) return response;
  return send(fresh);
}

/** Backend call for signed-in routes. */
export async function authorizedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (typeof init.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetchWithAuth(`${API_URL}${path}`, { ...init, headers });
}

/** Which billing blocker an error is, so screens never guess from its wording. */
export type ProcessingErrorKind = "signin" | "balance";

export function processingErrorKind(cause: unknown): ProcessingErrorKind | null {
  if (cause instanceof SignInRequiredError) return "signin";
  if (cause instanceof InsufficientBalanceError) return "balance";
  return null;
}

export async function getCreditBalance(): Promise<number> {
  const response = await authorizedFetch("/v1/me/balance");
  if (!response.ok) throw await readApiError(response, "Could not load credits");
  const payload = (await response.json()) as { credits: number };
  return payload.credits;
}
