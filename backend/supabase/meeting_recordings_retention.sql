-- Keep a meeting's result and bot media for a while after a device acknowledges
-- it (RECORDING_ACK_RETENTION_HOURS), and find bot sessions whose provider
-- callbacks were lost. Requires meeting_recordings.sql. Additive; rollback drops
-- the column and the two indexes.

alter table public.meeting_recording_sessions
  add column if not exists media_purged_at timestamptz;

-- Retention sweep: acknowledged sessions not yet purged.
create index if not exists meeting_recording_sessions_retention_idx
  on public.meeting_recording_sessions (updated_at)
  where delivery_state = 'acknowledged' and media_purged_at is null;

-- Reconciliation: bot sessions mid-capture that went quiet.
create index if not exists meeting_recording_sessions_bot_in_flight_idx
  on public.meeting_recording_sessions (updated_at)
  where method = 'bot' and deleted_at is null and bot_id is not null
    and capture_state in ('connecting', 'waiting_admission', 'recording', 'stopping');
