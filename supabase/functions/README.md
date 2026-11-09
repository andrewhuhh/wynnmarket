# Supabase Edge Functions

These folders mirror the Edge Functions deployed in Supabase.

- `sync-prices`: scheduled by Supabase cron every 5 minutes to pull recent Wynnventory trade listings, upsert `items` and `listings`, and let database triggers maintain derived listing stats.
- `refresh-avg30d`: scheduled daily in paged batches to refresh `items.avg_30d` from Wynnventory item price data.

Required function secrets:

- `WYNNVENTORY_API_KEY`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

## V2 rollout

Both jobs use `https://wynnventory.com/api/v2` with an API key carrying `read:market`.
Deploy the Next.js changes that use database listing IDs, then apply
`20260923080000_support_v2_listing_identity.sql`, then deploy both Edge Functions
(including `_shared/wynnventory.ts`). Pause the sync cron during the Edge Function
cutover so V1 and V2 ingestion do not overlap.

V2 does not expose `hash_code` or `mod_version`. The new RPC deduplicates using a
SHA-256 fingerprint of `(name, tier, listing_price, amount, timestamp, overall_roll,
reroll_count, unidentified, shiny_stat, stat_rolls)`. The upstream recommended
name/price/amount/timestamp tuple alone collides for different gear rolls in live
responses, so variant data is also included. JSON object key ordering and timestamp
timezones are normalized. Matching legacy rows are adopted without changing their
IDs, hashes, or mod versions; new V2 rows leave the removed fields null. The UI's
existing `hash_code` response field now carries the database row ID.

Identical snapshots cannot be distinguished without an upstream listing ID. A changed
timestamp represents a new snapshot, not a confirmed new seller or completed sale.
The migration preserves legacy rows rather than deleting potentially distinct listings.
Rollbacks may redeploy the old functions because the legacy RPC remains available,
but the database-ID UI changes must remain while V2 rows exist.

## Verification

`npm test` includes the shared V2 client and item-proxy regressions. Check the Edge
Functions with `deno check --no-lock --node-modules-dir=none supabase/functions/sync-prices/index.ts supabase/functions/refresh-avg30d/index.ts`.

The `listing-identity` CI job applies the migration to an isolated PostgreSQL 17
database using `supabase/tests/fixtures/listing_schema.sql`, a minimal replica of
the relevant existing tables and constraints, then runs
`supabase/tests/v2_listing_identity.sql`. Never load that fixture into production.
