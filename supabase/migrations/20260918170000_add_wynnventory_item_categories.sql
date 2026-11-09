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
    when 'ward' then 'ward'
    when 'charm' then 'charm'
    when 'gathering_tool' then 'gathering-tool'
    else new.category
  end;
  return new;
end;
$$;

revoke all on function public.set_new_wynnventory_item_category() from public;

drop trigger if exists zz_set_new_wynnventory_item_category on public.items;
create trigger zz_set_new_wynnventory_item_category
before insert or update of item_type on public.items
for each row
execute function public.set_new_wynnventory_item_category();

update public.items
set category = case item_type
  when 'WardItem' then 'ward'
  when 'CharmItem' then 'charm'
  when 'GatheringToolItem' then 'gathering-tool'
  when 'ward' then 'ward'
  when 'charm' then 'charm'
  when 'gathering_tool' then 'gathering-tool'
  else category
end
where item_type in (
  'WardItem',
  'CharmItem',
  'GatheringToolItem',
  'ward',
  'charm',
  'gathering_tool'
);
