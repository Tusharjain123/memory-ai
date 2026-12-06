import { createHash, randomBytes } from "node:crypto";

/** Prefix makes leaked tokens easy to spot (secret scanners, logs). */
export const AGENT_TOKEN_PREFIX = "rwv_agent_";

export function newAgentToken(): { token: string; hash: string; hint: string } {
  const token = `${AGENT_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashAgentToken(token), hint: token.slice(-4) };
}

export function hashAgentToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function looksLikeAgentToken(token: string): boolean {
  return token.startsWith(AGENT_TOKEN_PREFIX) && token.length > AGENT_TOKEN_PREFIX.length + 20 && token.length < 200;
}
