-- Reweave Pro (₹799/month). One subscription row per user, written only by the
-- backend (secret key) from verified payment-provider webhooks. Run after
-- users.sql, folders.sql and memories.sql. Safe to run more than once.

-- Which payment-provider customer belongs to which user (created before the
-- first checkout, so webhooks and the billing portal can find the user).
create table if not exists public.billing_customers (
  user_id uuid primary key references public.users (id) on delete cascade,
  dodo_customer_id text unique,
  created_at timestamptz not null default now()
);

alter table public.billing_customers enable row level security;
revoke all on table public.billing_customers from anon, authenticated;

create table if not exists public.subscriptions (
  user_id uuid primary key references public.users (id) on delete cascade,
  plan text not null default 'pro' check (plan in ('pro')),
  status text not null check (status in ('active', 'on_hold', 'cancelled', 'expired')),
  provider text not null check (provider in ('dodo', 'google_play')),
  provider_subscription_id text not null unique,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  -- Provider event time of the last applied change, so late webhooks can't roll state back.
  event_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;
revoke all on table public.subscriptions from anon, authenticated;
grant select on table public.subscriptions to authenticated;

drop policy if exists "subscriptions_select_own" on public.subscriptions;
create policy "subscriptions_select_own" on public.subscriptions
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Pro while paid up: active, or cancelled but still inside the paid period.
-- A failed renewal (on_hold) keeps Pro for 3 days past the period end.
-- Keep in sync with planFrom() in backend/src/plan/plan.ts.
create or replace function public.is_pro(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when s.current_period_end is null then false
      when s.status in ('active', 'cancelled') then s.current_period_end > now()
      when s.status = 'on_hold' then s.current_period_end + interval '3 days' > now()
      else false
    end
    from public.subscriptions s
    where s.user_id = uid
  ), false);
$$;

revoke execute on function public.is_pro(uuid) from public, anon, authenticated;

-- Cloud sync is a Pro feature: the opt-in flag alone no longer allows writes.
-- Reading and deleting your own synced rows stays allowed (nothing is lost when Pro ends).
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
  ) and public.is_pro((select auth.uid()));
$$;

revoke execute on function public.cloud_sync_enabled_for_me() from public, anon;
grant execute on function public.cloud_sync_enabled_for_me() to authenticated;
