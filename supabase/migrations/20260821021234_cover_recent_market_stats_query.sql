create index if not exists listings_recent_market_stats_idx
on public.listings ("timestamp" desc)
include (item_id, listing_price, unidentified)
where item_id is not null;
