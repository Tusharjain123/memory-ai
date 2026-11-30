import { Injectable, Logger } from "@nestjs/common";
import { PushTokenStore } from "./push-token.store.js";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
/** Expo accepts at most 100 messages per request. */
const BATCH = 100;

export type ExpoMessage = {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  sound: "default";
  channelId: string;
};

type ExpoTicket = { status: "ok" | "error"; details?: { error?: string } };

export type PushSender = (messages: ExpoMessage[]) => Promise<ExpoTicket[]>;

/** Sends to Expo's push service; tickets come back in the same order as messages. */
export const expoPushSender: PushSender = async (messages) => {
  const response = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(messages),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Expo push failed (${response.status})`);
  const payload = (await response.json()) as { data?: ExpoTicket[] };
  return payload.data ?? [];
};

export type MemoryReady = { jobId: string; title: string | null | undefined; reviewCount: number };

/** Titles that mean "no title" (the AI says "Unknown" when it can't name a recording). */
const NO_TITLE = new Set(["", "unknown", "untitled", "untitled memory", "untitled conversation", "n/a", "none", "null"]);

/** "Ready: <title>" when the memory has a real title, otherwise just "Memory ready". Same rule as the app. */
export function memoryReadyTitle(title: string | null | undefined): string {
  const clean = (title ?? "").trim();
  return NO_TITLE.has(clean.toLowerCase()) ? "Memory ready" : `Ready: ${clean}`;
}

/**
 * Phone push for account events. Best effort: a failed push is logged and
 * never fails the work that triggered it.
 */
@Injectable()
export class PushNotifier {
  private readonly logger = new Logger(PushNotifier.name);
  private send: PushSender = expoPushSender;

  constructor(private readonly tokens: PushTokenStore) {}

  /** Tests swap in a fake sender. */
  useSender(sender: PushSender): void {
    this.send = sender;
  }

  async memoryReady(userId: string, ready: MemoryReady): Promise<void> {
    try {
      const targets = (await this.tokens.listForUser(userId)).filter((token) => token.prefs.memoryReady);
      if (!targets.length) return;
      const messages = targets.map<ExpoMessage>((target) => {
        const review = target.prefs.reviewItems && ready.reviewCount > 0
          ? ` · ${ready.reviewCount} item${ready.reviewCount === 1 ? "" : "s"} to review`
          : "";
        return {
          to: target.token,
          title: memoryReadyTitle(ready.title),
          body: `Your memory is ready${review}.`,
          // The phone saves the memory when it opens; the job id lets it skip its own duplicate alert.
          data: { kind: "memory_ready", jobId: ready.jobId, route: "/memories" },
          sound: "default",
          channelId: "updates",
        };
      });
      const dead: string[] = [];
      for (let i = 0; i < messages.length; i += BATCH) {
        const batch = messages.slice(i, i + BATCH);
        const tickets = await this.send(batch);
        tickets.forEach((ticket, index) => {
          if (ticket.status === "error" && ticket.details?.error === "DeviceNotRegistered") dead.push(batch[index]!.to);
        });
      }
      if (dead.length) await this.tokens.removeTokens(dead);
    } catch (error) {
      this.logger.warn(`Push for job ${ready.jobId} not sent: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
