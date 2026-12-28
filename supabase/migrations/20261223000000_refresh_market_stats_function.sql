-- Lets the jobs image refresh the statistics through the database API, for a database without pg_cron.
create or replace function public.refresh_recent_market_stats()
returns void
language sql
security definer
set search_path = ''
as 'refresh materialized view concurrently public.item_recent_market_stats';

revoke all on function public.refresh_recent_market_stats() from public, anon, authenticated;
grant execute on function public.refresh_recent_market_stats() to service_role;
