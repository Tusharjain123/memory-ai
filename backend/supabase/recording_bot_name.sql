-- The name the user's meeting bot joins with (other attendees see it).
-- Null = the server default (RECORDING_BOT_NAME, "Reweave").
-- Apply after users.sql and meeting_recordings.sql. Rollback:
--   alter table public.users drop column if exists recording_bot_name;
alter table public.users
  add column if not exists recording_bot_name text
  check (recording_bot_name is null or char_length(recording_bot_name) between 1 and 40);

-- Written only by the backend (PUT /v1/recording/bot-name validates it), so
-- there is deliberately no column grant for authenticated clients.
