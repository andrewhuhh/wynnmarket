create index if not exists idx_listings_unid_recent
on public.listings ("timestamp" desc)
include (item_id, listing_price)
where unidentified is true;

create or replace view public.items_with_market_stats
with (security_invoker = true) as
select
  items.*,
  unid.unid_min_price,
  unid.unid_listing_count
from public.items
left join (
  select
    item_id,
    (min(listing_price) filter (where listing_price > 0))::integer as unid_min_price,
    count(*)::integer as unid_listing_count
  from public.listings
  where unidentified is true
    -- Keep this 10-hour window in sync with LISTINGS_FRESH_WINDOW_MS in src/lib/items-page-data.ts.
    and "timestamp" >= now() - interval '10 hours'
    and item_id is not null
  group by item_id
) unid on unid.item_id = items.id;

grant select on public.items_with_market_stats to anon, authenticated, service_role;
