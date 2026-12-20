import { HttpException, HttpStatus } from "@nestjs/common";

/** Stable `code` lets clients show the right next step (choose another method, reconnect, …). */
export class RecordingException extends HttpException {
  constructor(status: HttpStatus, readonly code: string, message: string) {
    super({ statusCode: status, code, message }, status);
  }
}

export const recordingErrors = {
  notFound: () => new RecordingException(HttpStatus.NOT_FOUND, "recording_not_found", "Recording not found"),
  botUnavailable: () =>
    new RecordingException(HttpStatus.SERVICE_UNAVAILABLE, "bot_unavailable", "Bot recording is not available right now"),
  desktopUnavailable: () =>
    new RecordingException(HttpStatus.SERVICE_UNAVAILABLE, "desktop_unavailable", "Recording on a computer is not available right now"),
  recordNowOnly: () =>
    new RecordingException(HttpStatus.BAD_REQUEST, "record_now_only", "A recording without a meeting can only be started now, on this computer"),
  unsupportedMeeting: () =>
    new RecordingException(HttpStatus.BAD_REQUEST, "unsupported_meeting", "Only Google Meet and Microsoft Teams links can be recorded for now"),
  meetingEnded: () =>
    new RecordingException(HttpStatus.CONFLICT, "meeting_ended", "This meeting has already ended"),
  inProgress: (method: string) =>
    new RecordingException(
      HttpStatus.CONFLICT,
      "recording_in_progress",
      `A ${method === "bot" ? "bot" : "computer"} recording is already running for this meeting. Stop it first.`,
    ),
  deviceRequired: () =>
    new RecordingException(HttpStatus.BAD_REQUEST, "device_required", "Choose which computer should record"),
  deviceUnknown: () =>
    new RecordingException(HttpStatus.NOT_FOUND, "device_unknown", "That computer is not registered to your account"),
  deviceOffline: () =>
    new RecordingException(HttpStatus.CONFLICT, "desktop_offline", "The recording computer is offline. Open Reweave on it or choose another method."),
  devicePermission: (missing: string) =>
    new RecordingException(HttpStatus.CONFLICT, "desktop_permission_missing", `The recording computer needs ${missing} permission`),
  staleAttempt: () =>
    new RecordingException(HttpStatus.CONFLICT, "stale_attempt", "This recording attempt was replaced or stopped"),
  invalidState: (message: string) => new RecordingException(HttpStatus.CONFLICT, "invalid_state", message),
  resultNotReady: () => new RecordingException(HttpStatus.CONFLICT, "result_not_ready", "The memory is not ready yet"),
  resultExpired: () => new RecordingException(HttpStatus.GONE, "result_expired", "This result expired before it was saved"),
  conflict: () => new RecordingException(HttpStatus.CONFLICT, "concurrent_update", "The recording changed; try again"),
};
