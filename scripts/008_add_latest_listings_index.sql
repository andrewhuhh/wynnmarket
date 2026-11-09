-- Supports the Newly Listed feed, which reads the freshest listing rows first.
-- Run outside a transaction if your migration runner requires it for CONCURRENTLY.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_listings_timestamp_desc
ON public.listings (timestamp DESC)
INCLUDE (name, tier, listing_price, overall_roll, amount, hash_code);

