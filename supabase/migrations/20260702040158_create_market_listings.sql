create table if not exists public.market_listings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  side text not null check (side in ('sell', 'buy')),
  item_id bigint references public.items(id) on delete set null,
  item_name text not null,
  item_tier int,
  amount int not null default 1 check (amount between 1 and 100000),
  unidentified boolean not null default false,
  shiny_stat text,
  reroll_count int check (reroll_count between 0 and 50),
  stat_rolls jsonb,
  overall_roll real,
  price bigint check (price >= 0),
  price_mode text not null default 'fixed' check (price_mode in ('fixed', 'negotiable', 'offers')),
  contact_ingame boolean not null default true,
  contact_discord text check (char_length(contact_discord) <= 64),
  note text check (char_length(note) <= 300),
  status text not null default 'active' check (status in ('active', 'sold', 'cancelled', 'expired')),
  lister_uuid text not null,
  lister_username text not null,
  lister_rank text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  bumped_at timestamptz,
  expires_at timestamptz not null default now() + interval '14 days',
  constraint market_listings_item_name_not_empty check (length(btrim(item_name)) > 0),
  constraint market_listings_priced check (price_mode = 'offers' or price is not null),
  constraint market_listings_contactable check (contact_ingame or contact_discord is not null)
);

create index if not exists market_listings_status_expires_at_idx
  on public.market_listings (status, expires_at);

create index if not exists market_listings_status_created_at_idx
  on public.market_listings (status, created_at desc);

create index if not exists market_listings_user_status_idx
  on public.market_listings (user_id, status);

create index if not exists market_listings_item_id_idx
  on public.market_listings (item_id);

create index if not exists market_listings_side_status_created_at_idx
  on public.market_listings (side, status, created_at desc);

create index if not exists market_listings_status_price_idx
  on public.market_listings (status, price);

create or replace function public.set_market_listing_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists market_listings_set_updated_at on public.market_listings;
create trigger market_listings_set_updated_at
  before update on public.market_listings
  for each row
  execute function public.set_market_listing_updated_at();

alter table public.market_listings enable row level security;

drop policy if exists "Anyone can read active listings" on public.market_listings;
create policy "Anyone can read active listings"
on public.market_listings
for select
to anon, authenticated
using (status = 'active' or (select auth.uid()) = user_id);

drop policy if exists "Connected users can insert own listings" on public.market_listings;
create policy "Connected users can insert own listings"
on public.market_listings
for insert
to authenticated
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1
    from public.wynncraft_connections wc
    where wc.user_id = (select auth.uid())
  )
);

drop policy if exists "Users can update own listings" on public.market_listings;
create policy "Users can update own listings"
on public.market_listings
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own listings" on public.market_listings;
create policy "Users can delete own listings"
on public.market_listings
for delete
to authenticated
using ((select auth.uid()) = user_id);

grant select on public.market_listings to anon;
grant select, insert, update, delete on public.market_listings to authenticated;
