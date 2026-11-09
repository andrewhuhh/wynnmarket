begin;

do $$
declare
  payload jsonb := '[{"name":"__v2_identity_test__","tier":null,"amount":1,"listing_price":123,"timestamp":"2026-09-23T07:00:00Z","last_seen":"2026-09-23T07:00:00Z","overall_roll":80,"reroll_count":0,"shiny_stat":null,"unidentified":false,"stat_rolls":[]}]';
  result record;
  legacy_id bigint;
  fresh_id bigint;
begin
  insert into public.items (name, tier) values ('__v2_identity_test__', null);
  insert into public.listings (name, hash_code, amount, listing_price, "timestamp", mod_version, last_seen,
    overall_roll, reroll_count, unidentified, stat_rolls)
  values ('__v2_identity_test__', -123456789, 1, 123, '2026-09-23T07:00:00Z', 'legacy', '2026-09-23T07:00:00Z',
    80, 0, false, '[]')
  returning id into legacy_id;

  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.updated_count = 1 and result.inserted_count = 0, 'Must adopt the existing V1 row';
  assert (select count(*) = 1 from public.listings where name = '__v2_identity_test__');
  assert (select hash_code = -123456789 and mod_version = 'legacy' and v2_key is not null
    from public.listings where id = legacy_id), 'Must preserve the legacy identity and metadata';
  assert (select item_id is not null from public.listings where id = legacy_id), 'Must resolve the item foreign key';

  select * into result from public.upsert_listings_from_v2_sync(payload || payload);
  assert result.skipped_count = 1 and result.inserted_count = 0, 'Repeated snapshots must not duplicate';

  payload := jsonb_set(payload, '{0,timestamp}', '"2026-09-23T09:00:00+02:00"');
  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.skipped_count = 1, 'Timezone-equivalent timestamps must match';

  payload := jsonb_set(payload, '{0,last_seen}', '"2026-09-23T08:00:00Z"');
  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.updated_count = 1, 'Repeat observations must refresh last_seen';

  payload := jsonb_set(payload, '{0,tier}', '2');
  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.inserted_count = 1, 'Different tiers must not collapse';
  select id into fresh_id from public.listings where name = '__v2_identity_test__' and tier = 2;
  assert (select hash_code is null and mod_version is null from public.listings where id = fresh_id),
    'V2 rows must not fabricate upstream fields';
  assert (select item_id is null from public.listings where id = fresh_id), 'Must not reuse another tier item ID';

  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.skipped_count = 1, 'New V2 rows must be idempotent too';

  payload := jsonb_set(payload, '{0,overall_roll}', '90');
  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.inserted_count = 1, 'Different rolls at the same price and timestamp must not collapse';
  assert (select overall_roll = 80 from public.listings where id = fresh_id), 'Must preserve the other gear roll';

  payload := jsonb_set(payload, '{0,shiny_stat}', to_jsonb('{"value":1,"statType":{"id":8}}'::text));
  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.inserted_count = 1, 'Shiny variants must not collapse';
  payload := jsonb_set(payload, '{0,shiny_stat}', to_jsonb('{ "statType": { "id": 8 }, "value": 1 }'::text));
  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.skipped_count = 1, 'JSON key order and spacing must not change identity';

  payload := jsonb_set(payload, '{0,stat_rolls}', '[{"apiName":"manaRegen","rollPercentage":80}]');
  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.inserted_count = 1, 'Different individual identifications must not collapse';

  payload := jsonb_set(payload, '{0,amount}', '2');
  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.inserted_count = 1, 'Quantities are part of snapshot identity';

  payload := jsonb_set(payload, '{0,listing_price}', '124');
  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.inserted_count = 1, 'Prices are part of snapshot identity';

  payload := jsonb_set(payload, '{0,timestamp}', '"2026-09-23T08:00:00Z"');
  select * into result from public.upsert_listings_from_v2_sync(payload);
  assert result.inserted_count = 1, 'New timestamps are new snapshots';

  select * into result from public.upsert_listings_from_v2_sync('[]');
  assert result.inserted_count = 0 and result.updated_count = 0 and result.skipped_count = 0;
end;
$$;

rollback;
