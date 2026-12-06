-- Connected agents (MCP). Each row is one AI agent (Claude, Cursor, …) the
-- user connected to Reweave. The agent reads only synced memories the user
-- shared with that connection, and transcripts only when allowed.
-- Service role only: the backend reads and writes these on the user's behalf.
-- Requires users.sql and memories.sql. Safe to re-run.
-- Rollback: drop table public.agent_connection_meetings, public.agent_connections;
--           drop function public.replace_agent_connection_meetings.

create table if not exists public.agent_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  -- SHA-256 (hex) of the access token. The token itself is shown once and never stored.
  token_hash text not null unique check (char_length(token_hash) = 64),
  -- Last characters of the token, so the user can tell connections apart.
  token_hint text not null check (char_length(token_hint) <= 8),
  -- true: every synced memory. false: only rows in agent_connection_meetings.
  share_all boolean not null default false,
  include_transcripts boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_used_at timestamptz,
  -- Revoked connections are kept (without shares) so "last used" stays visible.
  revoked_at timestamptz
);

create index if not exists agent_connections_user_idx
  on public.agent_connections (user_id, created_at desc);

drop trigger if exists agent_connections_set_updated_at on public.agent_connections;
create trigger agent_connections_set_updated_at
  before update on public.agent_connections
  for each row execute function public.set_updated_at();

-- Memories (by the device conversation id, same as memories.id) shared with a connection.
create table if not exists public.agent_connection_meetings (
  connection_id uuid not null references public.agent_connections (id) on delete cascade,
  memory_id text not null check (char_length(memory_id) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (connection_id, memory_id)
);

alter table public.agent_connections enable row level security;
alter table public.agent_connection_meetings enable row level security;
revoke all on public.agent_connections from anon, authenticated;
revoke all on public.agent_connection_meetings from anon, authenticated;

-- Replaces a connection's shared memories in one transaction, so a failed
-- update never leaves a half-written list.
create or replace function public.replace_agent_connection_meetings(
  p_connection_id uuid,
  p_memory_ids text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.agent_connection_meetings where connection_id = p_connection_id;
  insert into public.agent_connection_meetings (connection_id, memory_id)
  select p_connection_id, m
  from unnest(coalesce(p_memory_ids, '{}'::text[])) as m
  on conflict do nothing;
end;
$$;

revoke all on function public.replace_agent_connection_meetings(uuid, text[]) from public, anon, authenticated;
