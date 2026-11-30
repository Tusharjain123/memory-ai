import { BadRequestException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { NotificationsController } from "../src/notifications/notifications.controller.js";
import { memoryReadyTitle, PushNotifier, type ExpoMessage } from "../src/notifications/push-notifier.service.js";
import { MemoryPushTokenStore, type PushToken } from "../src/notifications/push-token.store.js";

const user = { id: "user-1", email: "a@b.c" } as never;
const token = (n: number, prefs = { memoryReady: true, reviewItems: true }): PushToken => ({
  userId: "user-1", token: `ExponentPushToken[token${String(n).padStart(4, "0")}]`, platform: "android", deviceId: null, prefs,
});

describe("PushNotifier.memoryReady", () => {
  it("sends one message per phone with the review count, honouring each phone's toggles", async () => {
    const store = new MemoryPushTokenStore();
    await store.upsert(token(1));
    await store.upsert(token(2, { memoryReady: true, reviewItems: false }));
    await store.upsert(token(3, { memoryReady: false, reviewItems: true }));
    await store.upsert({ ...token(4), userId: "someone-else" });
    const sent: ExpoMessage[] = [];
    const notifier = new PushNotifier(store);
    notifier.useSender(async (messages) => { sent.push(...messages); return messages.map(() => ({ status: "ok" as const })); });

    await notifier.memoryReady("user-1", { jobId: "job-1", title: "Standup", reviewCount: 3 });

    expect(sent.map((message) => [message.to, message.body])).toEqual([
      ["ExponentPushToken[token0001]", "Your memory is ready · 3 items to review."],
      ["ExponentPushToken[token0002]", "Your memory is ready."],
    ]);
    expect(sent[0]).toMatchObject({ title: "Ready: Standup", channelId: "updates", data: { kind: "memory_ready", jobId: "job-1" } });
  });

  it("leaves out a missing or placeholder title", () => {
    expect(memoryReadyTitle("Standup")).toBe("Ready: Standup");
    for (const missing of ["Unknown", " unknown ", "", null, undefined, "Untitled memory"]) {
      expect(memoryReadyTitle(missing)).toBe("Memory ready");
    }
  });

  it("batches 100 per request and drops tokens Expo says are gone", async () => {
    const store = new MemoryPushTokenStore();
    for (let i = 0; i < 150; i += 1) await store.upsert(token(i));
    const batches: number[] = [];
    const notifier = new PushNotifier(store);
    notifier.useSender(async (messages) => {
      batches.push(messages.length);
      return messages.map((message) => message.to === "ExponentPushToken[token0007]"
        ? { status: "error" as const, details: { error: "DeviceNotRegistered" } }
        : { status: "ok" as const });
    });
    await notifier.memoryReady("user-1", { jobId: "job-2", title: "Call", reviewCount: 0 });
    expect(batches).toEqual([100, 50]);
    expect((await store.listForUser("user-1")).map((row) => row.token)).not.toContain("ExponentPushToken[token0007]");
    expect(await store.listForUser("user-1")).toHaveLength(149);
  });

  it("never throws when sending fails", async () => {
    const store = new MemoryPushTokenStore();
    await store.upsert(token(1));
    const notifier = new PushNotifier(store);
    notifier.useSender(vi.fn(async () => { throw new Error("network down"); }));
    await expect(notifier.memoryReady("user-1", { jobId: "job-3", title: "x", reviewCount: 1 })).resolves.toBeUndefined();
  });
});

describe("push token endpoints", () => {
  it("registers and removes this phone's token for the signed-in user", async () => {
    const store = new MemoryPushTokenStore();
    const controller = new NotificationsController(store);
    await controller.register(user, { token: "ExponentPushToken[abcdefgh123]", platform: "android", deviceId: "phone-device-1234", prefs: { memoryReady: true, reviewItems: false } });
    expect(await store.listForUser("user-1")).toEqual([
      { userId: "user-1", token: "ExponentPushToken[abcdefgh123]", platform: "android", deviceId: "phone-device-1234", prefs: { memoryReady: true, reviewItems: false } },
    ]);
    await controller.remove(user, { token: "ExponentPushToken[abcdefgh123]" });
    expect(await store.listForUser("user-1")).toEqual([]);
  });

  it("rejects anything that isn't an Expo push token", async () => {
    const controller = new NotificationsController(new MemoryPushTokenStore());
    await expect(controller.register(user, { token: "https://evil.example", platform: "android" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.register(user, { token: "ExponentPushToken[abcdefgh123]", platform: "windows" })).rejects.toBeInstanceOf(BadRequestException);
  });
});
