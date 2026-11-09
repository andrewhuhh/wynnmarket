create materialized view public.item_recent_market_stats
as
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
where "timestamp" >= now() - interval '10 hours'
  and item_id is not null
group by item_id;

create unique index item_recent_market_stats_item_id_idx
on public.item_recent_market_stats (item_id);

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
left join public.item_recent_market_stats market
  on market.item_id = items.id;

grant select on public.item_recent_market_stats to anon, authenticated, service_role;
grant select on public.items_with_market_stats to anon, authenticated, service_role;

select cron.schedule(
  'refresh-item-recent-market-stats',
  '1-59/5 * * * *',
  'refresh materialized view concurrently public.item_recent_market_stats'
);
