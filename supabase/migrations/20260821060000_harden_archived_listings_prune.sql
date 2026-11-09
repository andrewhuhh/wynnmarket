create or replace function public.maintain_item_listing_stats()
returns trigger
language plpgsql
set search_path to 'public', 'pg_catalog'
as $function$
declare
  affected_item_id integer;
  next_listing_count integer;
  next_last_listed_at timestamptz;
begin
  if current_user = 'postgres'
    and current_setting('wynnventory.skip_listing_stats', true) = 'on'
  then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    affected_item_id := old.item_id;
  else
    affected_item_id := new.item_id;
  end if;

  if affected_item_id is not null then
    select
      count(*) filter (where l.timestamp >= now() - interval '7 days')::integer,
      max(l.timestamp)
    into next_listing_count, next_last_listed_at
    from public.listings l
    where l.item_id = affected_item_id;

    update public.items i
    set
      listing_count = coalesce(next_listing_count, 0),
      last_listed_at = next_last_listed_at
    where i.id = affected_item_id
      and (
        i.listing_count is distinct from coalesce(next_listing_count, 0)
        or i.last_listed_at is distinct from next_last_listed_at
      );
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

create schema if not exists maintenance;

create table if not exists maintenance.archived_listing_prune_items (
  run_id uuid not null,
  item_id integer not null,
  first_seen_at timestamptz not null default now(),
  primary key (run_id, item_id)
);

create table if not exists maintenance.archived_listing_prune_runs (
  id bigserial primary key,
  run_id uuid not null,
  ran_at timestamptz not null default now(),
  month_start timestamptz not null,
  month_end timestamptz not null,
  batch_size integer not null,
  rows_deleted integer not null,
  duration_ms integer not null
);

create or replace function maintenance.prune_archived_listing_ids_batch(
  p_run_id uuid,
  p_month_start timestamptz,
  p_month_end timestamptz,
  p_ids bigint[]
)
returns table (
  requested_count integer,
  deleted_count integer
)
language plpgsql
security definer
set search_path = maintenance, public, pg_catalog
as $function$
declare
  v_started_at timestamptz := clock_timestamp();
  v_previous_skip_setting text := current_setting('wynnventory.skip_listing_stats', true);
  v_affected_count integer;
begin
  if p_month_start >= p_month_end then
    raise exception 'p_month_start must be before p_month_end';
  end if;

  if coalesce(cardinality(p_ids), 0) < 1 or cardinality(p_ids) > 5000 then
    raise exception 'p_ids must contain between 1 and 5000 IDs';
  end if;

  perform set_config('wynnventory.skip_listing_stats', 'on', true);

  with requested as (
    select distinct id
    from unnest(p_ids) as archived(id)
    where id is not null
  ),
  deleted as (
    delete from public.listings l
    using requested r
    where l.id = r.id
      and l."timestamp" >= p_month_start
      and l."timestamp" < p_month_end
    returning l.item_id
  ),
  affected as (
    insert into maintenance.archived_listing_prune_items (run_id, item_id)
    select distinct p_run_id, item_id
    from deleted
    where item_id is not null
    on conflict do nothing
    returning 1
  )
  select
    (select count(*)::integer from requested),
    (select count(*)::integer from deleted),
    (select count(*)::integer from affected)
  into requested_count, deleted_count, v_affected_count;

  insert into maintenance.archived_listing_prune_runs (
    run_id,
    month_start,
    month_end,
    batch_size,
    rows_deleted,
    duration_ms
  )
  values (
    p_run_id,
    p_month_start,
    p_month_end,
    requested_count,
    deleted_count,
    floor(extract(epoch from (clock_timestamp() - v_started_at)) * 1000)::integer
  );

  perform set_config(
    'wynnventory.skip_listing_stats',
    coalesce(v_previous_skip_setting, ''),
    true
  );

  return next;
end;
$function$;

create or replace function maintenance.repair_archived_listing_prune_item_stats(
  p_run_id uuid
)
returns table (
  affected_items integer,
  updated_items integer
)
language plpgsql
security definer
set search_path = maintenance, public, pg_catalog
as $function$
begin
  return query
  with affected as (
    select distinct item_id
    from maintenance.archived_listing_prune_items
    where run_id = p_run_id
  ),
  summary as (
    select
      a.item_id,
      count(l.id) filter (where l."timestamp" >= now() - interval '7 days')::integer as listing_count,
      max(l."timestamp") as last_listed_at
    from affected a
    left join public.listings l
      on l.item_id = a.item_id
    group by a.item_id
  ),
  updated as (
    update public.items i
    set
      listing_count = coalesce(summary.listing_count, 0),
      last_listed_at = summary.last_listed_at
    from summary
    where i.id = summary.item_id
      and (
        i.listing_count is distinct from coalesce(summary.listing_count, 0)
        or i.last_listed_at is distinct from summary.last_listed_at
      )
    returning i.id
  )
  select
    (select count(*)::integer from affected),
    (select count(*)::integer from updated);
end;
$function$;

revoke all on function maintenance.prune_archived_listing_ids_batch(uuid, timestamptz, timestamptz, bigint[]) from public;
revoke all on function maintenance.repair_archived_listing_prune_item_stats(uuid) from public;
grant execute on function maintenance.prune_archived_listing_ids_batch(uuid, timestamptz, timestamptz, bigint[]) to service_role;
grant execute on function maintenance.repair_archived_listing_prune_item_stats(uuid) to service_role;
