create or replace function public.upsert_listings_from_sync(entries jsonb)
returns table (
  inserted_count integer,
  updated_count integer,
  skipped_count integer
)
language sql
set search_path to 'public', 'pg_catalog'
as $$
with incoming as (
  select distinct on (name, hash_code)
    name::text as name,
    hash_code::bigint as hash_code,
    last_seen::timestamptz as last_seen,
    amount::integer as amount,
    listing_price::integer as listing_price,
    "timestamp"::timestamptz as "timestamp",
    tier::integer as tier,
    mod_version::text as mod_version,
    overall_roll::real as overall_roll,
    reroll_count::integer as reroll_count,
    shiny_stat::text as shiny_stat,
    unidentified::boolean as unidentified,
    stat_rolls::jsonb as stat_rolls
  from jsonb_to_recordset(entries) as x(
    name text,
    hash_code bigint,
    last_seen timestamptz,
    amount integer,
    listing_price integer,
    "timestamp" timestamptz,
    tier integer,
    mod_version text,
    overall_roll real,
    reroll_count integer,
    shiny_stat text,
    unidentified boolean,
    stat_rolls jsonb
  )
  where name is not null
    and hash_code is not null
    and "timestamp" is not null
  order by name, hash_code, last_seen desc nulls last
),
resolved as (
  select
    incoming.*,
    items.id as item_id
  from incoming
  left join public.items
    on items.name = incoming.name
   and items.tier_key = coalesce(incoming.tier, -1)
),
changed as (
  insert into public.listings (
    item_id,
    name,
    hash_code,
    last_seen,
    amount,
    listing_price,
    "timestamp",
    tier,
    mod_version,
    overall_roll,
    reroll_count,
    shiny_stat,
    unidentified,
    stat_rolls
  )
  select
    item_id,
    name,
    hash_code,
    coalesce(last_seen, now()),
    coalesce(amount, 0),
    coalesce(listing_price, 0),
    "timestamp",
    tier,
    mod_version,
    overall_roll,
    reroll_count,
    shiny_stat,
    unidentified,
    stat_rolls
  from resolved
  on conflict (name, hash_code) do update
  set
    item_id = coalesce(public.listings.item_id, excluded.item_id),
    last_seen = greatest(public.listings.last_seen, excluded.last_seen),
    amount = excluded.amount,
    listing_price = excluded.listing_price,
    "timestamp" = excluded."timestamp",
    tier = excluded.tier,
    mod_version = excluded.mod_version,
    overall_roll = excluded.overall_roll,
    reroll_count = excluded.reroll_count,
    shiny_stat = excluded.shiny_stat,
    unidentified = excluded.unidentified,
    stat_rolls = excluded.stat_rolls
  where
    public.listings.item_id is distinct from coalesce(public.listings.item_id, excluded.item_id)
    or public.listings.amount is distinct from excluded.amount
    or public.listings.listing_price is distinct from excluded.listing_price
    or public.listings."timestamp" is distinct from excluded."timestamp"
    or public.listings.tier is distinct from excluded.tier
    or public.listings.mod_version is distinct from excluded.mod_version
    or public.listings.overall_roll is distinct from excluded.overall_roll
    or public.listings.reroll_count is distinct from excluded.reroll_count
    or public.listings.shiny_stat is distinct from excluded.shiny_stat
    or public.listings.unidentified is distinct from excluded.unidentified
    or public.listings.stat_rolls is distinct from excluded.stat_rolls
    or public.listings.last_seen < excluded.last_seen - interval '15 minutes'
  returning (xmax = '0'::xid) as inserted
),
totals as (
  select count(*)::integer as incoming_count from incoming
),
changed_totals as (
  select
    count(*) filter (where inserted)::integer as inserted_count,
    count(*) filter (where not inserted)::integer as updated_count,
    count(*)::integer as changed_count
  from changed
)
select
  changed_totals.inserted_count,
  changed_totals.updated_count,
  greatest(0, totals.incoming_count - changed_totals.changed_count)::integer as skipped_count
from totals
cross join changed_totals;
$$;

revoke all on function public.upsert_listings_from_sync(jsonb) from public;
grant execute on function public.upsert_listings_from_sync(jsonb) to service_role;

create or replace function public.get_listing_stats_for_items(entries jsonb)
returns table (
  name text,
  tier integer,
  min_price integer,
  max_price integer,
  quantity bigint,
  listing_count bigint,
  last_listed_at timestamptz
)
language sql
stable
as $$
with requested as (
  select x.name::text, x.tier::integer
  from jsonb_to_recordset(entries) as x(name text, tier integer)
),
requested_items as (
  select
    requested.name,
    requested.tier,
    items.id as item_id,
    items.last_listed_at
  from requested
  join public.items
    on items.name = requested.name
   and items.tier_key = coalesce(requested.tier, -1)
),
summary as (
  select
    requested_items.name,
    requested_items.tier,
    min(listings.listing_price)::integer as min_price,
    max(listings.listing_price)::integer as max_price,
    sum(listings.amount)::bigint as quantity,
    count(*)::bigint as listing_count,
    max(listings.timestamp) as last_listed_at
  from requested_items
  join public.listings
    on listings.item_id = requested_items.item_id
  where listings.timestamp >= now() - interval '7 days'
  group by requested_items.name, requested_items.tier
)
select
  summary.name,
  summary.tier,
  summary.min_price,
  summary.max_price,
  coalesce(summary.quantity, 0)::bigint,
  coalesce(summary.listing_count, 0)::bigint,
  coalesce(summary.last_listed_at, requested_items.last_listed_at)
from summary
join requested_items
  on requested_items.name = summary.name
 and requested_items.tier is not distinct from summary.tier
where summary.min_price is not null;
$$;

drop trigger if exists maintain_listing_stats on public.listings;
drop trigger if exists maintain_listing_stats_insert_delete on public.listings;
drop trigger if exists maintain_listing_stats_update on public.listings;

create trigger maintain_listing_stats_insert_delete
after insert or delete
on public.listings
for each row
execute function public.maintain_item_listing_stats();

create trigger maintain_listing_stats_update
after update of item_id, "timestamp"
on public.listings
for each row
when (
  old.item_id is distinct from new.item_id
  or old."timestamp" is distinct from new."timestamp"
)
execute function public.maintain_item_listing_stats();
