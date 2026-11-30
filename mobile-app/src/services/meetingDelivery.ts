import type { ProcessedConversation } from "../contracts";

/**
 * Meeting recordings (desktop recorder or meeting bot) are processed on the
 * server and held there until the device they belong to saves them (the
 * recording computer, or the device that asked for the bot; older sessions
 * have no target and go to whichever device asks first). This collects
 * finished ones: read → save locally → acknowledge. Saving is idempotent by external
 * id, so a lost acknowledgement just means the next pass re-acks.
 */

export const MEETING_RECORDING_PREFIX = "meeting_recording:";

/** The fields of the backend's RecordingSessionView this flow relies on. */
export type DeliverableSession = {
  id: string;
  title: string;
  startAt: string;
  processing: { state: string; jobId: string | null };
  delivery: { state: string };
  /** Missing on older backends: treated as "any device". */
  deliverToDeviceId?: string | null;
};

export type MeetingDeliveryDeps = {
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
  save: (result: ProcessedConversation, meta: { externalId: string; occurredAt: string }) => Promise<string>;
  /** This install's id; recordings meant for another device are left for it. */
  deviceId: string;
};

export type DeliveryOutcome = { saved: string[]; failed: Array<{ sessionId: string; error: string }> };

export function isDeliverable(session: DeliverableSession, deviceId: string): boolean {
  const target = session.deliverToDeviceId ?? null;
  return (
    session.processing.state === "complete" &&
    session.delivery.state === "pending" &&
    Boolean(session.processing.jobId) &&
    (target === null || target === deviceId)
  );
}

export async function deliverMeetingRecordings(deps: MeetingDeliveryDeps): Promise<DeliveryOutcome> {
  const outcome: DeliveryOutcome = { saved: [], failed: [] };
  const listed = await deps.fetch("/v1/recording/sessions?limit=50");
  // Recording not enabled on this backend, or signed out: nothing to collect.
  if (listed.status === 404 || listed.status === 401 || listed.status === 403 || listed.status === 503) return outcome;
  if (!listed.ok) throw new Error(`Could not list meeting recordings (${listed.status})`);
  const sessions = (await listed.json()) as DeliverableSession[];

  for (const session of sessions.filter((item) => isDeliverable(item, deps.deviceId))) {
    const id = encodeURIComponent(session.id);
    try {
      const response = await deps.fetch(`/v1/recording/sessions/${id}/result`);
      if (!response.ok) throw new Error(`result returned ${response.status}`);
      const { jobId, result } = (await response.json()) as { jobId: string; result: ProcessedConversation };
      const conversationId = await deps.save(result, {
        externalId: `${MEETING_RECORDING_PREFIX}${session.id}:${jobId}`,
        occurredAt: session.startAt,
      });
      const ack = await deps.fetch(`/v1/recording/sessions/${id}/ack`, {
        method: "POST",
        body: JSON.stringify({ jobId }),
      });
      if (!ack.ok) throw new Error(`ack returned ${ack.status}`);
      outcome.saved.push(conversationId);
    } catch (error) {
      outcome.failed.push({ sessionId: session.id, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return outcome;
}
