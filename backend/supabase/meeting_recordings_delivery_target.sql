-- Deliver each finished recording to the device that made or asked for it
-- (with cloud sync off it should exist only there). Requires
-- meeting_recordings.sql. Additive; rollback drops the two columns.

alter table public.meeting_recording_sessions
  add column if not exists deliver_to_device_id text
    check (deliver_to_device_id is null or char_length(deliver_to_device_id) between 8 and 100);

alter table public.meeting_recording_preferences
  add column if not exists requested_by_device_id text
    check (requested_by_device_id is null or char_length(requested_by_device_id) between 8 and 100);
