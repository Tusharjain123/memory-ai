import { Injectable } from "@nestjs/common";
import { supabaseConfig, supabaseHeaders } from "../supabase/supabase-rest.js";

export type PushPrefs = { memoryReady: boolean; reviewItems: boolean };
export type PushToken = { userId: string; token: string; platform: "android" | "ios"; deviceId: string | null; prefs: PushPrefs };

export abstract class PushTokenStore {
  abstract upsert(token: PushToken): Promise<void>;
  abstract remove(userId: string, token: string): Promise<void>;
  /** Tokens Expo reported as no longer valid, whoever they belong to. */
  abstract removeTokens(tokens: string[]): Promise<void>;
  abstract listForUser(userId: string): Promise<PushToken[]>;
}

const TIMEOUT_MS = 15_000;
const enc = encodeURIComponent;

function prefsOf(value: unknown): PushPrefs {
  const prefs = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return { memoryReady: prefs.memoryReady !== false, reviewItems: prefs.reviewItems !== false };
}

/** push_tokens in Supabase (backend secret key only; see supabase/push_tokens.sql). */
@Injectable()
export class SupabasePushTokenStore extends PushTokenStore {
  private async request(path: string, init: RequestInit & { prefer?: string } = {}): Promise<unknown> {
    const { url, secret } = supabaseConfig("store push tokens");
    const response = await fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: supabaseHeaders(secret, init.prefer ? { Prefer: init.prefer } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`push_tokens ${init.method ?? "GET"} failed (${response.status})`);
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  async upsert(token: PushToken): Promise<void> {
    await this.request("push_tokens?on_conflict=user_id,token", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: JSON.stringify({
        user_id: token.userId,
        token: token.token,
        platform: token.platform,
        device_id: token.deviceId,
        prefs: token.prefs,
        updated_at: new Date().toISOString(),
      }),
    });
  }

  async remove(userId: string, token: string): Promise<void> {
    await this.request(`push_tokens?user_id=eq.${enc(userId)}&token=eq.${enc(token)}`, { method: "DELETE", prefer: "return=minimal" });
  }

  async removeTokens(tokens: string[]): Promise<void> {
    if (!tokens.length) return;
    const list = tokens.map((token) => `"${token.replace(/"/g, "")}"`).join(",");
    await this.request(`push_tokens?token=in.(${enc(list)})`, { method: "DELETE", prefer: "return=minimal" });
  }

  async listForUser(userId: string): Promise<PushToken[]> {
    const rows = (await this.request(`push_tokens?user_id=eq.${enc(userId)}&select=user_id,token,platform,device_id,prefs`)) as Array<Record<string, unknown>> | null;
    return (rows ?? []).map((row) => ({
      userId: String(row.user_id),
      token: String(row.token),
      platform: row.platform === "ios" ? "ios" : "android",
      deviceId: typeof row.device_id === "string" ? row.device_id : null,
      prefs: prefsOf(row.prefs),
    }));
  }
}

/** For tests and local runs without Supabase. */
export class MemoryPushTokenStore extends PushTokenStore {
  readonly rows = new Map<string, PushToken>();
  private key = (userId: string, token: string) => `${userId}\u0000${token}`;
  async upsert(token: PushToken): Promise<void> { this.rows.set(this.key(token.userId, token.token), token); }
  async remove(userId: string, token: string): Promise<void> { this.rows.delete(this.key(userId, token)); }
  async removeTokens(tokens: string[]): Promise<void> {
    for (const [key, row] of this.rows) if (tokens.includes(row.token)) this.rows.delete(key);
  }
  async listForUser(userId: string): Promise<PushToken[]> {
    return [...this.rows.values()].filter((row) => row.userId === userId);
  }
}
