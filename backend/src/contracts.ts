export type TranscriptSegment = {
  id: string;
  speakerLabel: string;
  startMs: number;
  endMs: number;
  rawText: string;
  cleanText: string;
  romanHinglishText: string;
};

export type ParticipantInsight = {
  name: string;
  speakerLabel: string;
};

export type ConfidenceLevel = "low" | "medium" | "high";
export type CommitmentDirection = "i_owe" | "they_owe" | "mutual" | "unclear";
export type CommitmentStatus = "proposed" | "confirmed" | "completed" | "cancelled";
export type MemoryClass = "transcript_fact" | "ai_inference" | "user_confirmed";
export type MemoryCandidateKind = "preference" | "fact" | "follow_up" | "topic";

export type CommitmentInsight = {
  id: string;
  text: string;
  direction: CommitmentDirection;
  ownerName: string | null;
  counterpartyName: string | null;
  dueAt: string | null;
  confidence: ConfidenceLevel;
  status: CommitmentStatus;
  segmentId: string | null;
  quote: string | null;
  startMs: number | null;
  speakerLabel: string | null;
};

export type DecisionInsight = {
  id: string;
  text: string;
  confidence: ConfidenceLevel;
  segmentId: string | null;
  quote: string | null;
  startMs: number | null;
  speakerLabel: string | null;
};

export type MemoryCandidateInsight = {
  id: string;
  personName: string | null;
  kind: MemoryCandidateKind;
  text: string;
  memoryClass: Exclude<MemoryClass, "user_confirmed">;
  confidence: ConfidenceLevel;
  segmentId: string | null;
  quote: string | null;
  startMs: number | null;
  speakerLabel: string | null;
};

/** @deprecated Prefer commitments. Kept for older clients during transition. */
export type ActionItemInsight = {
  id: string;
  task: string;
  owner: string | null;
  dueAt: string | null;
  completed: boolean;
};

export type EmbeddingInsight = {
  model: string;
  sourceType: "conversation" | "segment";
  sourceId: string;
  vector: number[];
  text: string;
};

export type EmbeddingVectorResponse = {
  model: string;
  vector: number[];
};

export type ProcessedConversation = {
  schemaVersion: 2;
  title: string;
  mainGoal: string;
  summary: string;
  topics: string[];
  language: string;
  durationMs: number;
  rawTranscript: string;
  cleanTranscript: string;
  romanHinglishTranscript: string;
  participants: ParticipantInsight[];
  segments: TranscriptSegment[];
  decisions: DecisionInsight[];
  commitments: CommitmentInsight[];
  memoryCandidates: MemoryCandidateInsight[];
  /** Derived from commitments for older mobile builds. */
  actionItems: ActionItemInsight[];
  embeddings: EmbeddingInsight[];
};

/** Early, partial result shown while a job is still processing. */
export type ProcessingPreview = {
  transcript: string;
  title?: string;
  summary?: string;
};

export type ProcessingJobState =
  | { status: "queued"; jobId: string }
  | { status: "processing"; jobId: string; progress: number; preview?: ProcessingPreview }
  | { status: "complete"; jobId: string; result: ProcessedConversation }
  /**
   * `resume`: the transcript was ready when the job failed. The app keeps it
   * (byte for byte) and sends it back to retry without speech-to-text.
   */
  | { status: "failed"; jobId: string; error: string; resume?: ProcessingResume };

export type ProcessingResume = {
  /** The transcript as a JSON string; the receipt signs this exact text. */
  transcript: string;
  carriedMicros: number;
  receipt: string;
};

export type AskHistoryMessage = {
  role: "user" | "assistant";
  content: string;
};

export type AskRequest = {
  question: string;
  context: Array<{ id: string; text: string }>;
  history?: AskHistoryMessage[] | undefined;
};

export type AskResponse = {
  answer: string;
  citations: string[];
};

/**
 * A person's living profile: rewritten by the AI after each new conversation
 * with them, from the previous profile plus that meeting. Lists are short and
 * factual so the knowledge base stays readable as meetings pile up.
 */
export type PersonProfile = {
  /** 2–4 sentences: who they are to you and where things stand. */
  summary: string;
  /** Stable facts: role, team, background, life events they mentioned. */
  about: string[];
  /** How they like to work and communicate. */
  preferences: string[];
  /** Subjects that keep coming up across meetings. */
  topics: string[];
  /** Ongoing threads to follow up on (not yet resolved). */
  openThreads: string[];
};

export type PersonProfileMeeting = {
  title: string;
  date: string;
  summary: string;
  facts: string[];
  promises: string[];
  decisions: string[];
};

export type PersonProfileRequest = {
  personName: string;
  relationship?: string | null | undefined;
  previous: PersonProfile | null;
  meeting: PersonProfileMeeting;
};

export type GoogleConnectionStatus = {
  connected: boolean;
  email: string | null;
  /** "expired" means Google revoked the refresh token; reconnect to continue. */
  status: "active" | "expired" | "revoked" | "disconnected";
};

export type GoogleTranscriptStatus =
  | "upcoming"
  | "available"
  | "processing"
  | "expired"
  | "none";

export type GoogleAttendeeResponse = "accepted" | "declined" | "tentative" | "needsAction";

export type GoogleMeetingAttendee = {
  name: string | null;
  email: string | null;
  self: boolean;
  organizer: boolean;
  response: GoogleAttendeeResponse;
};

/** Video call platforms the meeting bot can join. */
export type MeetingPlatform = "google_meet" | "teams";

export type GoogleMeeting = {
  eventId: string;
  title: string;
  start: string;
  end: string;
  /** Google Meet code, when the event is a Meet call. */
  meetCode: string | null;
  /** Join link for the event's video call (Google Meet or Microsoft Teams). */
  meetingUrl: string | null;
  meetingPlatform: MeetingPlatform | null;
  htmlLink: string | null;
  /** Plain-text event description (HTML stripped, trimmed). */
  description: string | null;
  location: string | null;
  organizer: { name: string | null; email: string | null; self: boolean } | null;
  attendees: GoogleMeetingAttendee[];
  transcriptStatus: GoogleTranscriptStatus;
  /** Google Docs copy of the transcript, when Meet saved one. */
  docUrl: string | null;
};

// --- Meeting recording (bot / this computer / skip) ---

/** How a meeting gets recorded. "skip" means no automatic capture; joining is unaffected. */
export type RecordingMethod = "bot" | "desktop" | "skip";

/**
 * Capture, processing and delivery progress independently: a recording can be
 * captured while transcription fails, and a result can be ready but not yet
 * saved on the device.
 */
export type RecordingCaptureState =
  | "scheduled"
  | "dispatching"
  | "connecting"
  | "waiting_admission"
  | "recording"
  | "stopping"
  | "captured"
  | "failed"
  | "cancelled";

export type RecordingProcessingState = "not_started" | "queued" | "processing" | "complete" | "failed";
export type RecordingDeliveryState = "pending" | "acknowledged";

export type RecordingMeetingRef =
  | { kind: "calendar"; eventId: string }
  | { kind: "manual"; meetingUrl: string; title?: string | undefined; startAt?: string | undefined; endAt?: string | undefined }
  /** "Record now" with no meeting (an in-person chat, a call in another app): computer recording only. */
  | { kind: "adhoc"; title?: string | undefined };

export type RecordingPreferenceView = {
  occurrenceKey: string;
  method: RecordingMethod;
  video: boolean;
  deviceId: string | null;
  /** True when no per-meeting choice was made and the account default applies. */
  inherited: boolean;
};

export type RecordingSessionView = {
  id: string;
  occurrenceKey: string;
  method: Exclude<RecordingMethod, "skip">;
  title: string;
  meetingUrl: string | null;
  startAt: string;
  endAt: string | null;
  video: boolean;
  deviceId: string | null;
  /** Desktop sessions only: whether the recording computer has checked in recently. */
  deviceOnline: boolean | null;
  /** Only this device should save the result; null means any of the user's devices. */
  deliverToDeviceId: string | null;
  capture: { state: RecordingCaptureState; error: string | null; attempt: number; dispatchAt: string };
  processing: {
    state: RecordingProcessingState;
    jobId: string | null;
    progress: number | null;
    error: string | null;
    preview?: ProcessingPreview;
  };
  delivery: { state: RecordingDeliveryState };
  createdAt: string;
  updatedAt: string;
};

export type RecordingDeviceView = {
  deviceId: string;
  name: string;
  platform: string;
  appVersion: string | null;
  permissions: { microphone: boolean; systemAudio: boolean; screen: boolean };
  lastSeenAt: string;
  online: boolean;
};

/** What a desktop recorder should do for one assigned session. */
export type DesktopAssignment = {
  session: RecordingSessionView;
  command: "start_at" | "record" | "stop" | "upload";
};
