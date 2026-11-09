create or replace view public.items_with_market_stats
with (security_invoker = true) as
select
  items.*,
  case
    when items.category in (
      'equipment-armor',
      'equipment-weapon',
      'equipment-accessory'
    ) then market.unid_min_price
    else coalesce(market.unid_min_price, market.lowest_listing_price)
  end as unid_min_price,
  market.unid_listing_count
from public.items
left join (
  select
    item_id,
    (
      min(listing_price) filter (
        where unidentified is true
          and listing_price > 0
      )
    )::integer as unid_min_price,
    (
      min(listing_price) filter (
        where listing_price > 0
      )
    )::integer as lowest_listing_price,
    (
      count(*) filter (
        where unidentified is true
      )
    )::integer as unid_listing_count
  from public.listings
  -- Keep this 10-hour window in sync with LISTINGS_FRESH_WINDOW_MS in src/lib/items-page-data.ts.
  where "timestamp" >= now() - interval '10 hours'
    and item_id is not null
  group by item_id
) market on market.item_id = items.id;

grant select on public.items_with_market_stats to anon, authenticated, service_role;
