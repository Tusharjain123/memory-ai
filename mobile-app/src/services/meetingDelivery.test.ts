import { describe, expect, it } from "vitest";
import type { ProcessedConversation } from "../contracts";
import { deliverMeetingRecordings, type DeliverableSession } from "./meetingDelivery";

const result = { schemaVersion: 2, title: "Weekly sync" } as ProcessedConversation;

function session(id: string, overrides: Partial<DeliverableSession> = {}): DeliverableSession {
  return {
    id,
    title: "Google Meet",
    startAt: "2026-11-21T19:22:20.000Z",
    processing: { state: "complete", jobId: `job-${id}` },
    delivery: { state: "pending" },
    ...overrides,
  };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function harness(sessions: DeliverableSession[], routes: Record<string, () => Response> = {}) {
  const calls: string[] = [];
  const saved: Array<{ externalId: string; occurredAt: string }> = [];
  const deps = {
    deviceId: "phone-me-123456",
    fetch: async (path: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${path}${init?.body ? ` ${String(init.body)}` : ""}`);
      const route = routes[`${init?.method ?? "GET"} ${path}`];
      if (route) return route();
      if (path.startsWith("/v1/recording/sessions?")) return json(sessions);
      const match = /^\/v1\/recording\/sessions\/([^/]+)\/(result|ack)$/.exec(path);
      if (match?.[2] === "result") return json({ jobId: `job-${match[1]}`, result });
      if (match?.[2] === "ack") return json({});
      return json({}, 404);
    },
    save: async (_result: ProcessedConversation, meta: { externalId: string; occurredAt: string }) => {
      saved.push(meta);
      return `conv-${saved.length}`;
    },
  };
  return { deps, calls, saved };
}

describe("meeting recording delivery", () => {
  it("saves each finished recording once, then acknowledges it", async () => {
    const { deps, calls, saved } = harness([
      session("a"),
      session("b", { processing: { state: "processing", jobId: "job-b" } }),
      session("c", { delivery: { state: "acknowledged" } }),
    ]);
    const outcome = await deliverMeetingRecordings(deps);
    expect(outcome).toEqual({ saved: ["conv-1"], failed: [] });
    expect(saved).toEqual([{ externalId: "meeting_recording:a:job-a", occurredAt: "2026-11-21T19:22:20.000Z" }]);
    expect(calls).toEqual([
      "GET /v1/recording/sessions?limit=50",
      "GET /v1/recording/sessions/a/result",
      'POST /v1/recording/sessions/a/ack {"jobId":"job-a"}',
    ]);
  });

  it("leaves recordings meant for another device to that device", async () => {
    const { deps, saved } = harness([
      session("mine", { deliverToDeviceId: "phone-me-123456" }),
      session("laptop", { deliverToDeviceId: "desktop-other-1" }),
      session("legacy", { deliverToDeviceId: null }),
    ]);
    await deliverMeetingRecordings(deps);
    expect(saved.map((item) => item.externalId)).toEqual([
      "meeting_recording:mine:job-mine",
      "meeting_recording:legacy:job-legacy",
    ]);
  });

  it("does not acknowledge when saving fails, so the next pass retries", async () => {
    const { deps, calls } = harness([session("a")]);
    deps.save = async () => {
      throw new Error("disk full");
    };
    const outcome = await deliverMeetingRecordings(deps);
    expect(outcome.failed).toEqual([{ sessionId: "a", error: "disk full" }]);
    expect(calls.some((call) => call.includes("/ack"))).toBe(false);
  });

  it("keeps going past one broken session and reports it", async () => {
    const { deps } = harness([session("a"), session("b")], {
      "GET /v1/recording/sessions/a/result": () => json({ code: "result_expired" }, 410),
    });
    const outcome = await deliverMeetingRecordings(deps);
    expect(outcome.saved).toEqual(["conv-1"]);
    expect(outcome.failed).toEqual([{ sessionId: "a", error: "result returned 410" }]);
  });

  it("is a no-op when recording isn't enabled or the user is signed out", async () => {
    for (const status of [401, 404, 503]) {
      const { deps, saved } = harness([], { "GET /v1/recording/sessions?limit=50": () => json({}, status) });
      await expect(deliverMeetingRecordings(deps)).resolves.toEqual({ saved: [], failed: [] });
      expect(saved).toEqual([]);
    }
  });

  it("surfaces an unexpected listing failure", async () => {
    const { deps } = harness([], { "GET /v1/recording/sessions?limit=50": () => json({}, 500) });
    await expect(deliverMeetingRecordings(deps)).rejects.toThrow(/500/);
  });
});
