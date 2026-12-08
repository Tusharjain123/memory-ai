import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * A failed job's transcript goes back to the app, which keeps it with the
 * recording and sends it again to retry without speech-to-text. The receipt
 * proves the server produced exactly this transcript (byte for byte, as the
 * JSON string it sent) for this user, and what its speech-to-text cost, so a
 * retry can't swap the text or lower the carried charge.
 */

function signingKey(): Buffer | null {
  const dedicated = process.env.PROCESSING_RESUME_SECRET?.trim();
  if (dedicated) return Buffer.from(dedicated, "utf8");
  // Falls back to a key derived from the server-only Supabase secret, so
  // existing deployments work without new configuration.
  const base = process.env.SUPABASE_SECRET_KEY?.trim();
  return base ? createHmac("sha256", base).update("reweave:processing-resume:v1").digest() : null;
}

function message(userId: string, carriedMicros: number, transcriptJson: string): string {
  const digest = createHash("sha256").update(transcriptJson, "utf8").digest("hex");
  return `v1.${userId}.${carriedMicros}.${digest}`;
}

/** Null when no key is configured; the app then just uploads the audio again. */
export function signResumeReceipt(userId: string, carriedMicros: number, transcriptJson: string): string | null {
  const key = signingKey();
  if (!key) return null;
  return createHmac("sha256", key).update(message(userId, carriedMicros, transcriptJson)).digest("base64url");
}

export function verifyResumeReceipt(
  userId: string,
  carriedMicros: number,
  transcriptJson: string,
  receipt: string,
): boolean {
  const expected = signResumeReceipt(userId, carriedMicros, transcriptJson);
  if (!expected) return false;
  const given = Buffer.from(receipt, "utf8");
  const wanted = Buffer.from(expected, "utf8");
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}
