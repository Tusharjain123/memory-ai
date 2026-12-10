-- What Reweave sells (Pro plans, token packs) and what each plan allows.
-- Edit these rows in the Supabase table editor: the backend re-reads them every
-- minute, so price and plan changes need no deploy or app update.
-- Run after users.sql, folders.sql, memories.sql and subscriptions.sql (uses public.set_updated_at
-- from users.sql). Re-run this file after re-running any of those: it replaces their
-- cloud_sync_enabled_for_me() and folders insert policy with per-plan versions.
-- Safe to run more than once. Add the rows themselves in the table editor (or with an insert).
--
-- How to change things:
--   * New price: create a new Dodo product at that price, add a row for it, and
--     set the old row's active = false. Existing subscribers keep renewing on the
--     old product (retired rows are still recognised), new buyers get the new one.
--   * Yearly plan: create a recurring yearly Dodo product (INR), then add a row with
--     kind = 'subscription', billing_interval = 'year'. The apps show a
--     Monthly/Yearly choice whenever more than one subscription is active.
--   * Free folder limit: edit plan_limits (folder_limit null = unlimited).
--   * Another plan with different features (e.g. "Lite"): create its Dodo product,
--     add a row with its own name, then set on that row (empty = unlimited):
--       features             any of sync, bot, agents
--       folder_limit         most folders
--       mcp_connection_limit most connected AI agents
--       usage_limits         {"bot_meetings": 3} per billing period
--     The apps show each plan by name with what it includes; nothing else to deploy.
--     Monthly and yearly of the same plan share a name.
--   * Free trial (no card): one row with kind = 'trial', price_minor = 0, no Dodo
--     product, duration_days = 7, and its own features / limits as above
--     (usage_limits count over the whole trial). Each account gets it once.
--     active = false stops offering it; anyone mid-trial keeps it until it ends.
--   * Recording is never limited and tokens are separate: no plan includes tokens.
--   * Lowering a cap never deletes anything; people above it just can't add more.
--   * Website prices (web/lib/pricing.ts) are typed in by hand: update them too.
-- The backend checks each row against its Dodo product before taking a payment,
-- and skips (and logs) rows that don't make sense.

create table if not exists public.pricing_items (
  id text primary key check (id ~ '^[a-z0-9_]+$'),
  kind text not null check (kind in ('subscription', 'token_pack')),
  name text not null,
  -- Subscriptions only: how often it renews.
  billing_interval text check (billing_interval in ('month', 'year')),
  -- Smallest currency unit: paise for INR (59900 = ₹599), cents for USD (600 = $6).
  price_minor integer not null check (price_minor > 0),
  -- Token packs must be USD: their token credit is derived from the USD price.
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  dodo_product_id text not null unique,
  google_play_product_id text unique,
  -- false = no longer sold; still recognised for existing subscribers and payments.
  active boolean not null default true,
  sort_order integer not null default 0,
  -- Optional label shown next to the option, e.g. 'Save 17%'.
  badge text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pricing_items_interval_matches_kind check (
    (kind = 'subscription' and billing_interval is not null)
    or (kind = 'token_pack' and billing_interval is null)
  ),
  constraint pricing_items_pack_currency check (kind <> 'token_pack' or currency = 'USD')
);

drop trigger if exists pricing_items_set_updated_at on public.pricing_items;
create trigger pricing_items_set_updated_at
  before update on public.pricing_items
  for each row execute function public.set_updated_at();

create table if not exists public.plan_limits (
  tier text primary key check (tier in ('free', 'pro')),
  -- null = unlimited.
  folder_limit integer check (folder_limit is null or folder_limit >= 0),
  updated_at timestamptz not null default now()
);

drop trigger if exists plan_limits_set_updated_at on public.plan_limits;
create trigger plan_limits_set_updated_at
  before update on public.plan_limits
  for each row execute function public.set_updated_at();

-- Only the backend (secret key) reads these; the apps get them through the API.
alter table public.pricing_items enable row level security;
alter table public.plan_limits enable row level security;
revoke all on table public.pricing_items from anon, authenticated;
revoke all on table public.plan_limits from anon, authenticated;

-- Which plan a subscriber is on (e.g. pro_yearly), so the apps can show it.
alter table public.subscriptions add column if not exists pricing_item_id text;

-- What each plan offers. Edit per row in the table editor:
--   features             which paid features the plan unlocks: any of sync, bot, agents.
--                        Default is all three, so rows from before this column keep full Pro.
--   folder_limit         most folders a subscriber can keep; empty (null) = unlimited.
--                        (plan_limits 'pro' is now only used for subscriptions with no recorded plan;
--                        if you set a number there, copy it onto your plan rows.)
--   mcp_connection_limit most connected AI agents; empty = unlimited (the server also caps at 10).
-- Lowering a cap never deletes anything: people above it keep what they have and can't add more.
alter table public.pricing_items add column if not exists features text[] not null default '{sync,bot,agents}';
alter table public.pricing_items add column if not exists folder_limit integer;
alter table public.pricing_items add column if not exists mcp_connection_limit integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pricing_items_features_known') then
    alter table public.pricing_items add constraint pricing_items_features_known
      check (features <@ array['sync', 'bot', 'agents']::text[]);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'pricing_items_folder_limit_ok') then
    alter table public.pricing_items add constraint pricing_items_folder_limit_ok
      check (folder_limit is null or folder_limit >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'pricing_items_mcp_connection_limit_ok') then
    alter table public.pricing_items add constraint pricing_items_mcp_connection_limit_ok
      check (mcp_connection_limit is null or mcp_connection_limit >= 0);
  end if;
end $$;

-- True when the user's current plan includes a paid feature. A Pro subscription
-- with no recorded plan (older rows) or an unknown plan counts as full Pro.
-- Keep in sync with entitlementsFor() in backend/src/plan/entitlements.ts.
create or replace function public.has_feature(uid uuid, feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_pro(uid) and coalesce((
    select feature = any (p.features)
    from public.subscriptions s
    join public.pricing_items p on p.id = s.pricing_item_id
    where s.user_id = uid
  ), true);
$$;

revoke execute on function public.has_feature(uuid, text) from public, anon, authenticated;

-- Most folders the user may keep in the cloud now; null = unlimited.
create or replace function public.folder_limit_for(uid uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not public.is_pro(uid) then
      coalesce((select l.folder_limit from public.plan_limits l where l.tier = 'free'), 3)
    when exists (
      select 1 from public.subscriptions s join public.pricing_items p on p.id = s.pricing_item_id where s.user_id = uid
    ) then
      (select p.folder_limit from public.subscriptions s join public.pricing_items p on p.id = s.pricing_item_id where s.user_id = uid)
    else
      (select l.folder_limit from public.plan_limits l where l.tier = 'pro')
  end;
$$;

revoke execute on function public.folder_limit_for(uuid) from public, anon, authenticated;

-- True when the calling user may write this folder: it already exists in their
-- cloud (edits and re-pushes always pass, even above a lowered cap), or they are
-- under their plan's folder cap. Upserts check the insert policy even for
-- existing rows, so the existing-row case matters.
-- volatile, not stable: a stable function sees the table as it was when the statement
-- started, so a multi-row upsert would let every row through on the same old count.
create or replace function public.can_write_folder_for_me(folder_id uuid)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select exists (select 1 from public.folders f where f.id = folder_id and f.user_id = (select auth.uid()))
    or coalesce(
      (select count(*) from public.folders f where f.user_id = (select auth.uid()) and f.deleted_at is null)
        < public.folder_limit_for((select auth.uid())),
      true
    );
$$;

revoke execute on function public.can_write_folder_for_me(uuid) from public, anon;
grant execute on function public.can_write_folder_for_me(uuid) to authenticated;

-- Cloud sync writes need the plan's sync feature (not just any Pro plan).
create or replace function public.cloud_sync_enabled_for_me()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select u.cloud_sync_enabled from public.users u where u.id = (select auth.uid())),
    false
  ) and public.has_feature((select auth.uid()), 'sync');
$$;

revoke execute on function public.cloud_sync_enabled_for_me() from public, anon;
grant execute on function public.cloud_sync_enabled_for_me() to authenticated;

-- New cloud folders stop at the plan's folder cap (existing ones keep syncing).
drop policy if exists folders_insert_own on public.folders;
create policy folders_insert_own on public.folders
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select public.cloud_sync_enabled_for_me())
    and public.can_write_folder_for_me(id)
  );

-- No-card trial. Add one row with kind = 'trial', price_minor = 0, no Dodo product,
-- duration_days (e.g. 7) and the features / caps the trial should have. Each
-- account can start it once, from Free, in the app. To stop offering it, set
-- active = false (people already on it keep it until it ends).
alter table public.pricing_items add column if not exists duration_days integer;
alter table public.pricing_items alter column dodo_product_id drop not null;

alter table public.pricing_items drop constraint if exists pricing_items_kind_check;
alter table public.pricing_items add constraint pricing_items_kind_check
  check (kind in ('subscription', 'token_pack', 'trial'));

alter table public.pricing_items drop constraint if exists pricing_items_price_minor_check;
alter table public.pricing_items add constraint pricing_items_price_minor_check
  check ((kind = 'trial' and price_minor = 0) or (kind <> 'trial' and price_minor > 0));

alter table public.pricing_items drop constraint if exists pricing_items_interval_matches_kind;
alter table public.pricing_items add constraint pricing_items_interval_matches_kind check (
  (kind = 'subscription' and billing_interval is not null)
  or (kind in ('token_pack', 'trial') and billing_interval is null)
);

alter table public.pricing_items drop constraint if exists pricing_items_trial_shape;
alter table public.pricing_items add constraint pricing_items_trial_shape check (
  (kind = 'trial' and duration_days is not null and duration_days >= 1)
  or (kind <> 'trial' and duration_days is null and dodo_product_id is not null)
);

-- A trial is stored as a subscription row that never renews.
alter table public.subscriptions drop constraint if exists subscriptions_provider_check;
alter table public.subscriptions add constraint subscriptions_provider_check
  check (provider in ('dodo', 'google_play', 'trial'));

-- Who has used their trial (kept after it ends, so it is once per account).
create table if not exists public.trial_claims (
  user_id uuid primary key references public.users (id) on delete cascade,
  pricing_item_id text not null,
  claimed_at timestamptz not null default now()
);

alter table public.trial_claims enable row level security;
revoke all on table public.trial_claims from anon, authenticated;

-- Counted limits per plan, per trial / billing period / calendar month (Free):
--   usage_limits  e.g. {"bot_meetings": 3}. Leave a metric out for unlimited.
-- Recording is never limited; transcription is paid with tokens.
-- Needs usage.sql for the counts.
alter table public.pricing_items add column if not exists usage_limits jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pricing_items_usage_limits_object') then
    alter table public.pricing_items add constraint pricing_items_usage_limits_object
      check (jsonb_typeof(usage_limits) = 'object');
  end if;
end $$;
