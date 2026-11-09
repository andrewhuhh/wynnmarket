create or replace function public.set_new_wynnventory_item_category()
returns trigger
language plpgsql
set search_path to 'public', 'pg_catalog'
as $$
begin
  new.category := case new.item_type
    when 'WardItem' then 'ward'
    when 'CharmItem' then 'charm'
    when 'GatheringToolItem' then 'gathering-tool'
    when 'MountItem' then 'mount'
    when 'EmeraldPouchItem' then 'emerald-pouch'
    when 'EmeraldItem' then 'currency'
    when 'TomeItem' then 'tome'
    when 'ward' then 'ward'
    when 'charm' then 'charm'
    when 'gathering_tool' then 'gathering-tool'
    when 'mount' then 'mount'
    when 'emerald_pouch' then 'emerald-pouch'
    when 'emerald' then 'currency'
    when 'tome' then 'tome'
    else new.category
  end;
  return new;
end;
$$;

revoke all on function public.set_new_wynnventory_item_category() from public;

update public.items
set category = case item_type
  when 'MountItem' then 'mount'
  when 'EmeraldPouchItem' then 'emerald-pouch'
  when 'EmeraldItem' then 'currency'
  when 'TomeItem' then 'tome'
  when 'mount' then 'mount'
  when 'emerald_pouch' then 'emerald-pouch'
  when 'emerald' then 'currency'
  when 'tome' then 'tome'
  else category
end
where item_type in (
  'MountItem', 'EmeraldPouchItem', 'EmeraldItem', 'TomeItem',
  'mount', 'emerald_pouch', 'emerald', 'tome'
);

update public.items
set
  official_data = coalesce(official_data, '{}'::jsonb) || case name
    when 'Blooming Tome of Defensive Mastery II' then '{"displayName":"Blooming Tome of Defensive Mastery II","internalName":"Blooming Tome of Defensive Mastery II","type":"tome","subType":"armour_tome","icon":{"value":{"id":"minecraft:potion","name":"tome.armour","customModelData":{"rangeDispatch":[4170]}},"format":"attribute"},"emblem":"square_5","tier":"fabled","restriction":"untradable","dropRestriction":"never","allowCraftsman":true,"requirements":{"level":100},"dropMeta":{"name":"The Canyon Colossus","type":"raid","coordinates":[662,49,-4448]},"identifications":{"rawHealth":{"min":80,"raw":265,"max":345},"earthDefence":{"min":2,"raw":8,"max":10}}}'::jsonb
    when 'Syndicate''s Tome of Care I' then '{"displayName":"Syndicate''s Tome of Care I","internalName":"Syndicate''s Tome of Care I","type":"tome","subType":"lootrun_tome","icon":{"value":{"id":"minecraft:potion","name":"tome.lootrun","customModelData":{"rangeDispatch":[4172]}},"format":"attribute"},"emblem":"square_4","tier":"fabled","restriction":"untradable","dropRestriction":"never","allowCraftsman":true,"requirements":{"level":75},"dropMeta":{"name":"Lootrun Rewards","type":"lootrun","coordinates":[99999,99999,99999]},"identifications":{"lootBonus":{"min":5,"raw":15,"max":20},"healthRegen":{"min":1,"raw":3,"max":4}}}'::jsonb
    when 'Syndicate''s Tome of Caution I' then '{"displayName":"Syndicate''s Tome of Caution I","internalName":"Syndicate''s Tome of Caution I","type":"tome","subType":"lootrun_tome","icon":{"value":{"id":"minecraft:potion","name":"tome.lootrun","customModelData":{"rangeDispatch":[4172]}},"format":"attribute"},"emblem":"square_4","tier":"fabled","restriction":"untradable","dropRestriction":"never","allowCraftsman":true,"requirements":{"level":75},"dropMeta":{"name":"Lootrun Rewards","type":"lootrun","coordinates":[99999,99999,99999]},"identifications":{"lootBonus":{"min":5,"raw":15,"max":20},"reflection":{"min":2,"raw":8,"max":10}}}'::jsonb
  end,
  official_data_updated_at = now()
where name in (
  'Blooming Tome of Defensive Mastery II',
  'Syndicate''s Tome of Care I',
  'Syndicate''s Tome of Caution I'
);

create or replace view public.items_with_market_stats
with (security_invoker = true) as
select
  items.*,
  case
    when items.category is null or items.category in (
      'crafting-material',
      'crafting-ingredient',
      'ward',
      'charm',
      'gathering-tool',
      'mount',
      'emerald-pouch',
      'currency',
      'enhancer',
      'key',
      'other'
    ) then coalesce(market.unid_min_price, market.lowest_listing_price)
    else market.unid_min_price
  end as unid_min_price,
  market.unid_listing_count
from public.items
left join public.item_recent_market_stats market
  on market.item_id = items.id;

grant select on public.items_with_market_stats to anon, authenticated, service_role;
