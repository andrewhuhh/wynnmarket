-- Harden RPC permissions for server-maintained caches and maintenance helpers.
-- Apply manually against Supabase/Postgres after deploying app code that uses the service-role client for these RPCs.
-- Do not run automatically from the app.

revoke execute on function public.upsert_item_avg80_cache(jsonb) from anon, authenticated;
revoke execute on function public.upsert_item_day_low_cache(jsonb) from anon, authenticated;
revoke execute on function public.try_advisory_lock(bigint) from anon, authenticated;
revoke execute on function public.release_advisory_lock(bigint) from anon, authenticated;
revoke execute on function public.trim_item_hourly_rollups() from anon, authenticated;
revoke execute on function public.sync_prices_should_defer() from anon, authenticated;

grant execute on function public.upsert_item_avg80_cache(jsonb) to service_role;
grant execute on function public.upsert_item_day_low_cache(jsonb) to service_role;
grant execute on function public.try_advisory_lock(bigint) to service_role;
grant execute on function public.release_advisory_lock(bigint) to service_role;
grant execute on function public.trim_item_hourly_rollups() to service_role;
grant execute on function public.sync_prices_should_defer() to service_role;

do $$
declare
  target_name text;
  target_function regprocedure;
begin
  foreach target_name in array array[
    'bulk_update_avg_30d',
    'compute_item_category',
    'compute_item_price_models',
    'get_day_lows_for_items',
    'get_listing_stats_for_items',
    'get_listing_summaries_for_items',
    'upsert_item_avg80_cache',
    'upsert_item_day_low_cache',
    'try_advisory_lock',
    'release_advisory_lock',
    'trim_item_hourly_rollups',
    'sync_prices_should_defer',
    'check_api_rate_limit',
    'upsert_items_from_listings',
    'upsert_listings_from_sync'
  ] loop
    for target_function in
      select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = target_name
    loop
      execute format('alter function %s set search_path = public, pg_temp', target_function);
    end loop;
  end loop;
end $$;
