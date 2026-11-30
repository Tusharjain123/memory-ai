-- Meeting recording: per-meeting choice (bot / this computer / skip), recording
-- sessions, desktop recorders and provider callbacks. Requires users.sql.
-- Additive only; dropping these four tables rolls it back. All writes are
-- backend-only (service role); clients go through the API.

create table if not exists public.meeting_recording_preferences (
  user_id uuid not null references public.users (id) on delete cascade,
  -- "default" is the account-wide choice; otherwise one meeting occurrence.
  occurrence_key text not null check (char_length(occurrence_key) between 1 and 300),
  method text not null check (method in ('bot', 'desktop', 'skip')),
  video boolean not null default false,
  device_id text,
  updated_at timestamptz not null default now(),
  primary key (user_id, occurrence_key)
);

create table if not exists public.meeting_recording_devices (
  user_id uuid not null references public.users (id) on delete cascade,
  device_id text not null check (char_length(device_id) between 8 and 100),
  name text not null,
  platform text not null,
  app_version text,
  permissions jsonb not null default '{}'::jsonb,
  last_seen_at timestamptz not null default now(),
  primary key (user_id, device_id)
);

create table if not exists public.meeting_recording_sessions (
  id uuid primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  occurrence_key text not null,
  idempotency_key text,
  method text not null check (method in ('bot', 'desktop')),
  title text not null,
  meeting_url text,
  start_at timestamptz not null,
  end_at timestamptz,
  video boolean not null default false,
  device_id text,

  capture_state text not null check (capture_state in (
    'scheduled', 'dispatching', 'connecting', 'waiting_admission',
    'recording', 'stopping', 'captured', 'failed', 'cancelled')),
  capture_error text,
  dispatch_at timestamptz not null,
  attempt integer not null default 0,
  dispatch_tries integer not null default 0,
  bot_id text unique,
  lease_owner text,
  lease_until timestamptz,

  processing_state text not null default 'not_started' check (processing_state in (
    'not_started', 'queued', 'processing', 'complete', 'failed')),
  processing_attempt integer not null default 0,
  processing_job_id uuid,
  processing_error text,

  delivery_state text not null default 'pending' check (delivery_state in ('pending', 'acknowledged')),

  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Duplicate start requests resolve to the same session.
create unique index if not exists meeting_recording_sessions_idempotency_idx
  on public.meeting_recording_sessions (user_id, idempotency_key)
  where idempotency_key is not null;

-- At most one live recording per meeting occurrence, so simultaneous starts
-- (or a bot and this computer at once) cannot both win.
create unique index if not exists meeting_recording_sessions_active_occurrence_idx
  on public.meeting_recording_sessions (user_id, occurrence_key)
  where deleted_at is null and capture_state not in ('captured', 'failed', 'cancelled');

create index if not exists meeting_recording_sessions_dispatch_idx
  on public.meeting_recording_sessions (dispatch_at)
  where deleted_at is null and method = 'bot' and capture_state in ('scheduled', 'dispatching');

create index if not exists meeting_recording_sessions_user_created_idx
  on public.meeting_recording_sessions (user_id, created_at desc);

create table if not exists public.meeting_recording_provider_events (
  provider text not null,
  event_id text not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);

create index if not exists meeting_recording_provider_events_received_idx
  on public.meeting_recording_provider_events (received_at);

alter table public.meeting_recording_preferences enable row level security;
alter table public.meeting_recording_devices enable row level security;
alter table public.meeting_recording_sessions enable row level security;
alter table public.meeting_recording_provider_events enable row level security;

-- No policies: these tables are reached only through the backend's secret key.
revoke all on public.meeting_recording_preferences from anon, authenticated;
revoke all on public.meeting_recording_devices from anon, authenticated;
revoke all on public.meeting_recording_sessions from anon, authenticated;
revoke all on public.meeting_recording_provider_events from anon, authenticated;
