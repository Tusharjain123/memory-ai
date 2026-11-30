import { describe, expect, it, vi } from "vitest";

vi.mock("expo-crypto", () => ({ randomUUID: () => "unused" }));
vi.mock("./apiFetch", () => ({ authorizedFetch: async () => new Response("{}"), readApiError: async () => new Error("x") }));
vi.mock("../platform/desktop", () => ({ isDesktop: () => false, desktopInvoke: async () => undefined }));
vi.mock("./deviceId", () => ({ getDeviceId: async () => "unused" }));

const { sendBotToMeeting } = await import("./sendBot");

function deps(response: Response) {
  const calls: Array<{ path: string; init: RequestInit | undefined }> = [];
  return {
    calls,
    deps: {
      fetch: async (path: string, init?: RequestInit) => { calls.push({ path, init }); return response; },
      deviceId: async () => "phone-device-1234",
      key: () => "key-12345678",
      readError: async (res: Response, fallback: string) => new Error(`${fallback} (${res.status}): ${await res.text()}`),
    },
  };
}

describe("sendBotToMeeting", () => {
  it("starts a bot session for this phone", async () => {
    const harness = deps(new Response(JSON.stringify({ id: "session-1" }), { status: 202 }));
    await expect(sendBotToMeeting("https://meet.google.com/abc-defg-hij", harness.deps)).resolves.toEqual({ id: "session-1" });
    expect(harness.calls).toHaveLength(1);
    expect(harness.calls[0]!.path).toBe("/v1/recording/sessions");
    expect(harness.calls[0]!.init?.method).toBe("POST");
    expect(JSON.parse(String(harness.calls[0]!.init?.body))).toEqual({
      meeting: { kind: "manual", meetingUrl: "https://meet.google.com/abc-defg-hij" },
      method: "bot",
      video: false,
      deviceId: null,
      requestingDeviceId: "phone-device-1234",
      idempotencyKey: "key-12345678",
    });
  });

  it("turns a failed response into a readable error", async () => {
    const harness = deps(new Response("Bot recording is not available right now", { status: 503 }));
    await expect(sendBotToMeeting("https://meet.google.com/abc-defg-hij", harness.deps)).rejects.toThrow(
      "Couldn’t send the bot (503): Bot recording is not available right now",
    );
  });
});
