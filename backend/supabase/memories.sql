-- Cloud copy of on-device memories (one row per conversation, the whole memory
-- as a JSON bundle). Written only while users.cloud_sync_enabled is true, so
-- every signed-in device of that user gets the same memories. Audio files are
-- not stored here. Requires users.sql and folders.sql (shared helpers).
-- Rollback: drop table public.memories.

create table if not exists public.memories (
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  -- The device-generated conversation id, same on every device.
  id text not null check (char_length(id) between 1 and 200),
  -- Null for a deleted memory (tombstone, so other devices delete it too).
  payload jsonb,
  schema_version integer not null default 1,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id),
  check ((deleted_at is null) = (payload is not null))
);

create index if not exists memories_user_server_updated_idx
  on public.memories (user_id, server_updated_at);

drop trigger if exists memories_set_server_updated_at on public.memories;
create trigger memories_set_server_updated_at
  before insert or update on public.memories
  for each row execute function public.set_server_updated_at();

alter table public.memories enable row level security;

-- Same rules as folders: read/delete own rows any time; writes need the opt-in.
drop policy if exists memories_select_own on public.memories;
create policy memories_select_own on public.memories
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists memories_insert_own on public.memories;
create policy memories_insert_own on public.memories
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.cloud_sync_enabled_for_me()));

drop policy if exists memories_update_own on public.memories;
create policy memories_update_own on public.memories
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (select public.cloud_sync_enabled_for_me()));

drop policy if exists memories_delete_own on public.memories;
create policy memories_delete_own on public.memories
  for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.memories from anon;
grant select, insert, update, delete on public.memories to authenticated;
