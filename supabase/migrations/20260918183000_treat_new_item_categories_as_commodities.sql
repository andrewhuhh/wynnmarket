create or replace view public.items_with_market_stats
with (security_invoker = true) as
select
  items.*,
  case
    when items.category is null or items.category in (
      'crafting-material',
      'crafting-ingredient',
      'ward',
      'charm',
      'gathering-tool',
      'mount',
      'enhancer',
      'key',
      'other'
    ) then coalesce(market.unid_min_price, market.lowest_listing_price)
    else market.unid_min_price
  end as unid_min_price,
  market.unid_listing_count
from public.items
left join public.item_recent_market_stats market
  on market.item_id = items.id;

grant select on public.items_with_market_stats to anon, authenticated, service_role;
