-- Follow-up to 010_harden_rpc_permissions.sql.
-- Postgres grants EXECUTE on functions to the built-in PUBLIC pseudo-role by
-- default, and anon/authenticated inherit from it. Revoking only anon and
-- authenticated therefore left these functions callable by any REST client.
-- Applied to production on 2026-07-06 alongside 010.

revoke execute on function public.upsert_item_avg80_cache(jsonb) from public;
revoke execute on function public.upsert_item_day_low_cache(jsonb) from public;
revoke execute on function public.try_advisory_lock(bigint) from public;
revoke execute on function public.release_advisory_lock(bigint) from public;
revoke execute on function public.trim_item_hourly_rollups() from public;
revoke execute on function public.sync_prices_should_defer() from public;
