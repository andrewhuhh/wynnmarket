-- The site's server writes trades with the service key, after checking who posts and how many they have.
-- Writing them straight through the data API skipped that, so people could post under another player's name.
revoke insert, update, delete on public.market_listings from anon, authenticated;
