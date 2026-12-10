-- Counted plan usage (today: bot meetings sent). One row per counted thing,
-- keyed so a retried request never counts twice. Written and read only by the
-- backend (secret key); limits per plan live in pricing_items.usage_limits.
-- Requires users.sql. Safe to run more than once.
-- Rollback: drop table public.usage_events;

create table if not exists public.usage_events (
  idempotency_key text primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  -- Add a metric here (and in USAGE_METRICS in backend/src/plan/usage.ts) to count something new.
  metric text not null check (metric in ('bot_meetings')),
  amount integer not null check (amount > 0),
  created_at timestamptz not null default now()
);

create index if not exists usage_events_user_metric_idx
  on public.usage_events (user_id, metric, created_at);

alter table public.usage_events enable row level security;
revoke all on table public.usage_events from anon, authenticated;
