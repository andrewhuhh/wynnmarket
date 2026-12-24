-- Sign-in through the platform. Only the site's server uses these tables and this function.

-- Which wynnmarket user a player is. People can delete their row in wynncraft_connections, so that can't be the record.
create table public.platform_users (
  player_uuid uuid primary key,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.platform_sessions (
  id uuid primary key default gen_random_uuid(),
  cookie_hash text not null unique,
  player_uuid uuid not null references public.platform_users(player_uuid) on delete cascade,
  player_name text not null,
  -- Works once. Using it twice ends the sign-in, so only whoever sets renewing_until may use it.
  refresh_token text not null,
  renewing_until timestamptz,
  -- When the platform last said this sign-in still stands. Tokens for the data API never outlive it by more than a few minutes.
  checked_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index platform_sessions_player_uuid_idx on public.platform_sessions (player_uuid);

alter table public.platform_users enable row level security;
alter table public.platform_sessions enable row level security;
revoke all on public.platform_users, public.platform_sessions from anon, authenticated;
grant select, insert, update, delete on public.platform_users, public.platform_sessions to service_role;

-- Returns the wynnmarket user for a player the platform has just proven, and links the player to it.
create function public.sign_in_platform_player(player uuid, player_name text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  player_key text := replace(player::text, '-', '');
  found_user uuid;
begin
  -- One at a time for each player, so two first sign-ins at once make one user.
  perform pg_advisory_xact_lock(hashtextextended('platform player ' || player_key, 0));

  select user_id into found_user from public.platform_users where player_uuid = player;

  if found_user is null then
    -- An earlier user counts only if Wynncraft's own answer, kept in raw_identity, names this player:
    -- people could once write their own row. If two users qualify, neither is chosen.
    select (array_agg(link.user_id))[1] into found_user
    from public.wynncraft_connections link
    where replace(lower(link.wynncraft_uuid), '-', '') = player_key
      and exists (
        select from jsonb_object_keys(
          case jsonb_typeof(link.raw_identity -> 'profiles') when 'object' then link.raw_identity -> 'profiles' else '{}' end
        ) proven
        where replace(lower(proven), '-', '') = player_key
      )
      and not exists (select from public.platform_users taken where taken.user_id = link.user_id)
    having count(*) = 1;

    if found_user is null then
      found_user := gen_random_uuid();
      -- Saved items and trades refer to auth.users. Supabase Auth ignores a row with only an ID, so nobody can sign in to it there.
      insert into auth.users (id) values (found_user);
    end if;

    insert into public.platform_users (player_uuid, user_id) values (player, found_user);
  end if;

  -- One user per player and one player per user. Saved items and trades stay with whoever saved them.
  delete from public.wynncraft_connections link
  where (link.user_id = found_user) <> (replace(lower(link.wynncraft_uuid), '-', '') = player_key);

  insert into public.wynncraft_connections (user_id, wynncraft_uuid, username)
  values (found_user, player::text, player_name)
  on conflict (user_id) do update
    set wynncraft_uuid = excluded.wynncraft_uuid, username = excluded.username, updated_at = now();

  return found_user;
end;
$$;

revoke all on function public.sign_in_platform_player(uuid, text) from public, anon, authenticated;
grant execute on function public.sign_in_platform_player(uuid, text) to service_role;
