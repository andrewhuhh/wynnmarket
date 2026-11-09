create table if not exists public.saved_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_key text not null,
  item_name text not null,
  saved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (user_id, item_key),
  constraint saved_items_item_key_not_empty check (length(btrim(item_key)) > 0),
  constraint saved_items_item_name_not_empty check (length(btrim(item_name)) > 0)
);

create index if not exists saved_items_user_saved_at_idx
  on public.saved_items (user_id, saved_at desc);

alter table public.saved_items enable row level security;

drop policy if exists "Users can read own saved items" on public.saved_items;
create policy "Users can read own saved items"
on public.saved_items
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own saved items" on public.saved_items;
create policy "Users can insert own saved items"
on public.saved_items
for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own saved items" on public.saved_items;
create policy "Users can update own saved items"
on public.saved_items
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own saved items" on public.saved_items;
create policy "Users can delete own saved items"
on public.saved_items
for delete
to authenticated
using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.saved_items to authenticated;
