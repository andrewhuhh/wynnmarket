alter table public.listings alter column hash_code drop not null;
alter table public.listings add column v2_key text;

create unique index listings_v2_key_key on public.listings (v2_key)
where v2_key is not null;

create or replace function public.listing_shiny_identity(value text)
returns jsonb
language plpgsql
immutable strict
set search_path to 'public', 'pg_catalog'
as $$
begin
  return value::jsonb;
exception when invalid_text_representation then
  return to_jsonb(value);
end;
$$;

revoke all on function public.listing_shiny_identity(text) from public;
grant execute on function public.listing_shiny_identity(text) to service_role;

create or replace function public.upsert_listings_from_v2_sync(entries jsonb)
returns table (inserted_count integer, updated_count integer, skipped_count integer)
language plpgsql
set search_path to 'public', 'pg_catalog'
as $$
declare
  entry record;
  identity_key text;
  existing_id bigint;
  resolved_item_id integer;
  changed_count integer;
begin
  inserted_count := 0;
  updated_count := 0;
  skipped_count := 0;

  for entry in
    select distinct on (snapshot_key) *, encode(sha256(convert_to(jsonb_build_array(
      name, tier, listing_price, amount, "timestamp" at time zone 'UTC',
      overall_roll, reroll_count, coalesce(unidentified, false),
      public.listing_shiny_identity(shiny_stat), stat_rolls
    )::text, 'UTF8')), 'hex') as snapshot_key
    from jsonb_to_recordset(entries) as x(
      name text,
      amount integer,
      listing_price integer,
      "timestamp" timestamptz,
      tier integer,
      last_seen timestamptz,
      overall_roll real,
      reroll_count integer,
      shiny_stat text,
      unidentified boolean,
      stat_rolls jsonb
    )
    where name is not null and amount is not null
      and listing_price is not null and "timestamp" is not null
    order by snapshot_key, last_seen desc nulls last
  loop
    identity_key := entry.snapshot_key;
    perform pg_advisory_xact_lock(hashtextextended(identity_key, 9418124));

    select id into existing_id
    from public.listings
    where v2_key = identity_key
    for update;

    if existing_id is null then
      select id into existing_id
      from public.listings
      where v2_key is null
        and name = entry.name
        and tier is not distinct from entry.tier
        and listing_price = entry.listing_price
        and amount = entry.amount
        and "timestamp" = entry."timestamp"
        and overall_roll is not distinct from entry.overall_roll
        and reroll_count is not distinct from entry.reroll_count
        and coalesce(unidentified, false) = coalesce(entry.unidentified, false)
        and public.listing_shiny_identity(shiny_stat) is not distinct from public.listing_shiny_identity(entry.shiny_stat)
        and stat_rolls is not distinct from entry.stat_rolls
      order by id
      limit 1
      for update;
    end if;

    select id into resolved_item_id
    from public.items
    where name = entry.name and tier_key = coalesce(entry.tier, -1);

    if existing_id is null then
      insert into public.listings (
        item_id, name, v2_key, amount, listing_price, "timestamp", tier,
        last_seen, overall_roll, reroll_count, shiny_stat, unidentified, stat_rolls
      ) values (
        resolved_item_id, entry.name, identity_key, entry.amount, entry.listing_price,
        entry."timestamp", entry.tier, coalesce(entry.last_seen, now()),
        entry.overall_roll, entry.reroll_count, entry.shiny_stat, entry.unidentified, entry.stat_rolls
      );
      inserted_count := inserted_count + 1;
    else
      update public.listings as stored
      set v2_key = identity_key,
        item_id = coalesce(stored.item_id, resolved_item_id),
        last_seen = greatest(stored.last_seen, coalesce(entry.last_seen, now())),
        overall_roll = entry.overall_roll,
        reroll_count = entry.reroll_count,
        shiny_stat = entry.shiny_stat,
        unidentified = entry.unidentified,
        stat_rolls = entry.stat_rolls
      where stored.id = existing_id and (
        stored.v2_key is distinct from identity_key
        or stored.item_id is distinct from coalesce(stored.item_id, resolved_item_id)
        or stored.overall_roll is distinct from entry.overall_roll
        or stored.reroll_count is distinct from entry.reroll_count
        or public.listing_shiny_identity(stored.shiny_stat) is distinct from public.listing_shiny_identity(entry.shiny_stat)
        or stored.unidentified is distinct from entry.unidentified
        or stored.stat_rolls is distinct from entry.stat_rolls
        or stored.last_seen is null
        or stored.last_seen < coalesce(entry.last_seen, now()) - interval '15 minutes'
      );
      get diagnostics changed_count = row_count;
      updated_count := updated_count + changed_count;
      skipped_count := skipped_count + 1 - changed_count;
    end if;
  end loop;
  return next;
end;
$$;

revoke all on function public.upsert_listings_from_v2_sync(jsonb) from public;
grant execute on function public.upsert_listings_from_v2_sync(jsonb) to service_role;
