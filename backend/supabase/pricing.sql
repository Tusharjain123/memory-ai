-- What Reweave sells (Pro plans, token packs) and what each plan allows.
-- Edit these rows in the Supabase table editor: the backend re-reads them every
-- minute, so price and plan changes need no deploy or app update.
-- Run after users.sql and subscriptions.sql (uses public.set_updated_at from users.sql).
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
