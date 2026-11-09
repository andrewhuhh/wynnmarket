create table if not exists public.wynncraft_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  wynncraft_uuid text not null unique,
  username text not null,
  rank text,
  support_rank text,
  shortened_rank text,
  rank_badge text,
  scopes text[] not null default '{}',
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  raw_identity jsonb not null default '{}'::jsonb,
  constraint wynncraft_connections_uuid_not_empty check (length(btrim(wynncraft_uuid)) > 0),
  constraint wynncraft_connections_username_not_empty check (length(btrim(username)) > 0)
);

alter table public.wynncraft_connections enable row level security;

create policy "Users can read their Wynncraft connection"
  on public.wynncraft_connections
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert their Wynncraft connection"
  on public.wynncraft_connections
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their Wynncraft connection"
  on public.wynncraft_connections
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their Wynncraft connection"
  on public.wynncraft_connections
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.wynncraft_connections to authenticated;
