-- Phone push tokens (Expo) so the backend can say "memory ready" with the app closed.
-- One row per (user, token); prefs mirrors the phone's notification toggles.
-- Apply after users.sql. Rollback: drop table if exists public.push_tokens;
create table if not exists public.push_tokens (
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null check (char_length(token) between 10 and 200),
  platform text not null check (platform in ('android', 'ios')),
  device_id text check (device_id is null or char_length(device_id) between 8 and 100),
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, token)
);

alter table public.push_tokens enable row level security;

-- No client policies: only the backend (secret key) reads and writes tokens.

create index if not exists push_tokens_user_idx on public.push_tokens (user_id);
