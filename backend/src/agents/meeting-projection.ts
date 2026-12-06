import { meetingTime, type RawMeeting } from "./memory-source.js";

/**
 * Pure mapping from synced memory bundles to what MCP tools return. Bundles
 * come from devices and may be older/newer versions, so every field is read
 * defensively and unknown values become null rather than guesses.
 */

type Row = Record<string, unknown>;

const PLACEHOLDER_SEPARATOR = " · ";
/** Approval states the app shows; rejected/sensitive items never leave Reweave. */
const VISIBLE_APPROVALS = new Set(["approved", "corrected", "pending"]);

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => !!item && typeof item === "object") : [];
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function num(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

export function truncate(text: string | null, max: number): string | null {
  if (!text || text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/** 83_000 → "1:23", 3_723_000 → "1:02:03". */
export function formatOffset(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

function personName(person: Row): string | null {
  const name = str(person.name);
  if (!name) return null;
  const placeholder = person.is_placeholder === 1 || person.is_placeholder === true;
  const cut = name.indexOf(PLACEHOLDER_SEPARATOR);
  return placeholder && cut > 0 ? name.slice(0, cut) : name;
}

export type Names = {
  person(id: unknown): string | null;
  speaker(label: unknown): string | null;
  participants: string[];
};

/** Who is who in one meeting: person ids and diarized speaker labels → display names. */
export function namesFor(meeting: RawMeeting): Names {
  const people = new Map<string, Row>();
  for (const person of rows(meeting.people)) if (typeof person.id === "string") people.set(person.id, person);
  const speakers = new Map<string, string>();
  for (const link of rows(meeting.links)) {
    const label = str(link.speaker_label);
    const person = typeof link.person_id === "string" ? people.get(link.person_id) : undefined;
    if (!label || !person) continue;
    // Unnamed speakers keep their diarization label ("Speaker 2").
    const placeholder = person.is_placeholder === 1 || person.is_placeholder === true;
    speakers.set(label, placeholder ? label : personName(person) ?? label);
  }
  const participants = [...new Set(speakers.values())];
  return {
    person: (id) => (typeof id === "string" && people.has(id) ? personName(people.get(id)!) : null),
    speaker: (label) => {
      const key = str(label);
      return key ? speakers.get(key) ?? key : null;
    },
    participants,
  };
}

function topics(meeting: RawMeeting): string[] {
  try {
    const parsed: unknown = JSON.parse(meeting.topics_json ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

function source(at: unknown): { at_ms: number; at: string } | null {
  const ms = num(at);
  return ms == null ? null : { at_ms: ms, at: formatOffset(ms) };
}

export function meetingHeader(meeting: RawMeeting, summaryMax = 400) {
  const duration = num(meeting.duration_ms);
  return {
    meeting_id: meeting.id,
    title: str(meeting.title) ?? "Untitled memory",
    date: meetingTime(meeting),
    duration_minutes: duration == null ? null : Math.round(duration / 60_000),
    source: str(meeting.source),
    participants: namesFor(meeting).participants,
    summary: truncate(str(meeting.summary), summaryMax),
  };
}

function visible(row: Row): boolean {
  const approval = str(row.approval_status);
  // Older bundles have no approval column; those items were always shown.
  return approval == null || VISIBLE_APPROVALS.has(approval);
}

export function commitmentView(row: Row, meeting: RawMeeting, names: Names) {
  return {
    commitment_id: str(row.id),
    meeting_id: meeting.id,
    meeting_title: str(meeting.title),
    meeting_date: meetingTime(meeting),
    text: str(row.text),
    // i_owe: the Reweave user owes it; they_owe: someone owes the user.
    direction: str(row.direction) ?? "unclear",
    owner: names.person(row.owner_person_id),
    counterparty: names.person(row.counterparty_person_id),
    due_at: str(row.due_at),
    status: str(row.status),
    needs_review: str(row.approval_status) === "pending",
    confidence: str(row.confidence),
    quote: str(row.quote),
    speaker: names.speaker(row.speaker_label),
    source: source(row.start_ms),
  };
}

export type CommitmentView = ReturnType<typeof commitmentView>;

export function meetingCommitments(meeting: RawMeeting): CommitmentView[] {
  const names = namesFor(meeting);
  return rows(meeting.commitments).filter(visible).map((row) => commitmentView(row, meeting, names));
}

export function meetingDetails(meeting: RawMeeting) {
  const names = namesFor(meeting);
  return {
    ...meetingHeader(meeting, 4000),
    main_goal: str(meeting.main_goal),
    topics: topics(meeting),
    decisions: rows(meeting.decisions).filter(visible).map((row) => ({
      text: str(row.text),
      needs_review: str(row.approval_status) === "pending",
      quote: str(row.quote),
      speaker: names.speaker(row.speaker_label),
      source: source(row.start_ms),
    })),
    commitments: meetingCommitments(meeting),
    action_items: rows(meeting.action_items).map((row) => ({
      task: str(row.task),
      owner: str(row.owner),
      due_at: str(row.due_at),
      completed: row.completed === 1 || row.completed === true,
    })),
  };
}

function terms(query: string | undefined): string[] {
  return (query ?? "").toLowerCase().split(/\s+/).filter((t) => t.length > 0).slice(0, 12);
}

/** Every query term appears somewhere in the meeting's title, summary, goal, topics or participants. */
export function meetingMatches(meeting: RawMeeting, query: string | undefined): boolean {
  const wanted = terms(query);
  if (wanted.length === 0) return true;
  const haystack = [
    meeting.title, meeting.summary, meeting.main_goal, topics(meeting).join(" "), namesFor(meeting).participants.join(" "),
  ].join("\n").toLowerCase();
  return wanted.every((term) => haystack.includes(term));
}

export function hasParticipant(meeting: RawMeeting, participant: string | undefined): boolean {
  const wanted = participant?.trim().toLowerCase();
  if (!wanted) return true;
  return namesFor(meeting).participants.some((name) => name.toLowerCase().includes(wanted));
}

export type TranscriptFilters = {
  query?: string | undefined;
  speaker?: string | undefined;
  fromMs?: number | undefined;
  toMs?: number | undefined;
  offset: number;
  limit: number;
};

/** Segments around each query match, so the agent sees the reasoning, not just one line. */
const CONTEXT_SEGMENTS = 2;
/** Upper bound on transcript characters per page, whatever `limit` says. */
const PAGE_CHAR_BUDGET = 40_000;

export type TranscriptLine = {
  at: string;
  at_ms: number;
  end_ms: number | null;
  speaker: string | null;
  text: string;
  match?: true;
};

export function transcriptPage(meeting: RawMeeting, filters: TranscriptFilters) {
  const names = namesFor(meeting);
  const all: TranscriptLine[] = rows(meeting.segments)
    .map((row) => ({
      at_ms: num(row.start_ms) ?? 0,
      end_ms: num(row.end_ms),
      speaker: names.speaker(row.speaker_label),
      text: str(row.clean_text) ?? str(row.raw_text) ?? "",
    }))
    .filter((line) => line.text)
    .sort((a, b) => a.at_ms - b.at_ms)
    .map((line) => ({ at: formatOffset(line.at_ms), ...line }));

  const inRange = all.filter((line) =>
    (filters.fromMs == null || line.at_ms >= filters.fromMs) && (filters.toMs == null || line.at_ms <= filters.toMs));
  const speaker = filters.speaker?.trim().toLowerCase();
  const wanted = terms(filters.query);

  let selected: TranscriptLine[];
  if (!speaker && wanted.length === 0) {
    selected = inRange;
  } else {
    const isMatch = (line: TranscriptLine) =>
      (!speaker || (line.speaker ?? "").toLowerCase().includes(speaker)) &&
      wanted.every((term) => line.text.toLowerCase().includes(term));
    const keep = new Set<number>();
    const hits = new Set<number>();
    inRange.forEach((line, index) => {
      if (!isMatch(line)) return;
      hits.add(index);
      // A speaker-only filter returns just their lines; a query adds surrounding discussion.
      const context = wanted.length > 0 ? CONTEXT_SEGMENTS : 0;
      for (let i = Math.max(0, index - context); i <= Math.min(inRange.length - 1, index + context); i += 1) keep.add(i);
    });
    selected = [...keep].sort((a, b) => a - b).map((index) => (hits.has(index) ? { ...inRange[index]!, match: true as const } : inRange[index]!));
  }

  const page: TranscriptLine[] = [];
  let chars = 0;
  for (let i = filters.offset; i < selected.length && page.length < filters.limit; i += 1) {
    const line = selected[i]!;
    if (page.length > 0 && chars + line.text.length > PAGE_CHAR_BUDGET) break;
    chars += line.text.length;
    page.push(line);
  }
  const next = filters.offset + page.length;
  return {
    total_segments: all.length,
    matched_segments: selected.length,
    lines: page,
    next_cursor: next < selected.length ? String(next) : null,
  };
}

export function hasTranscript(meeting: RawMeeting): boolean {
  return rows(meeting.segments).length > 0;
}
