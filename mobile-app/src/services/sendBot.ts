import * as Crypto from "expo-crypto";
import { desktopInvoke, isDesktop } from "../platform/desktop";
import { authorizedFetch, readApiError } from "./apiFetch";
import { getDeviceId } from "./deviceId";

export type BotSessionDeps = {
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
  deviceId: () => Promise<string>;
  key: () => string;
  readError: (response: Response, fallback: string) => Promise<Error>;
};

const defaults: BotSessionDeps = {
  fetch: authorizedFetch,
  deviceId: getDeviceId,
  key: () => Crypto.randomUUID(),
  readError: readApiError,
};

/**
 * Sends the Reweave bot to a Google Meet or Teams link from the phone (the desktop goes
 * through its recorder instead). Same request as the desktop's start_bot_link:
 * the finished recording is delivered back to this device by
 * syncMeetingRecordings. Throws a readable error (sign-in, low balance, …).
 */
export async function sendBotToMeeting(meetingUrl: string, deps: BotSessionDeps = defaults): Promise<{ id: string }> {
  const response = await deps.fetch("/v1/recording/sessions", {
    method: "POST",
    body: JSON.stringify({
      meeting: { kind: "manual", meetingUrl },
      method: "bot",
      video: false,
      deviceId: null,
      requestingDeviceId: await deps.deviceId(),
      idempotencyKey: deps.key(),
    }),
  });
  if (!response.ok) throw await deps.readError(response, "Couldn’t send the bot");
  return (await response.json()) as { id: string };
}

/** Sends the bot from whichever device this is: the desktop recorder or the backend directly. */
export async function sendBotFromThisDevice(meetingUrl: string): Promise<void> {
  if (isDesktop()) await desktopInvoke("send_bot", { meetingUrl });
  else await sendBotToMeeting(meetingUrl);
}
