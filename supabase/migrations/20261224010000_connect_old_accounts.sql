-- Lets someone from before the platform bring their saved items and trades to their player's user.

-- Someone who has just signed in to an old account, in one browser. It works once, within 15 minutes.
create table public.platform_old_sign_ins (
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Old accounts that have been connected, and whose user got their data. The key makes it happen once.
create table public.platform_connected_users (
  old_user_id uuid primary key references auth.users(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  connected_at timestamptz not null default now()
);

alter table public.platform_old_sign_ins enable row level security;
alter table public.platform_connected_users enable row level security;
revoke all on public.platform_old_sign_ins, public.platform_connected_users from anon, authenticated;
grant select, insert, update, delete on public.platform_old_sign_ins, public.platform_connected_users to service_role;

-- Giving a trade to another user isn't an edit, so it keeps the time of its last one.
create or replace trigger market_listings_set_updated_at
  before update on public.market_listings
  for each row
  when (old.user_id = new.user_id)
  execute function public.set_market_listing_updated_at();

create function public.connect_old_user(sign_in_hash text, player uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  old_user uuid;
  new_user uuid;
  other_player text;
  saved_count integer;
  trade_count integer;
begin
  delete from public.platform_old_sign_ins where created_at <= now() - interval '15 minutes';
  delete from public.platform_old_sign_ins where token_hash = sign_in_hash returning user_id into old_user;
  if old_user is null then
    return jsonb_build_object('outcome', 'expired');
  end if;

  -- The lock sign_in_platform_player takes: one at a time for each player.
  perform pg_advisory_xact_lock(hashtextextended('platform player ' || replace(player::text, '-', ''), 0));

  select user_id into strict new_user from public.platform_users where player_uuid = player;
  if old_user = new_user
    or exists (select from public.platform_connected_users where old_user_id = old_user and user_id = new_user) then
    return jsonb_build_object('outcome', 'already_yours');
  end if;

  -- Its player gets this data by signing in, so it isn't given to another one.
  select username into other_player from public.wynncraft_connections where user_id = old_user;
  if found or exists (select from public.platform_users where user_id = old_user) then
    return jsonb_strip_nulls(jsonb_build_object('outcome', 'other_player', 'player', other_player));
  end if;

  -- Waits if someone else is connecting the same account, and then finds that they did.
  insert into public.platform_connected_users (old_user_id, user_id) values (old_user, new_user) on conflict do nothing;
  if not found then
    return jsonb_build_object('outcome', 'already_connected');
  end if;

  -- If both have an item, the player's own row stays as it is and the old one stays in the old account.
  with added as (
    insert into public.saved_items (user_id, item_key, item_name, saved_at, created_at)
    select new_user, item_key, item_name, saved_at, created_at from public.saved_items where user_id = old_user
    on conflict (user_id, item_key) do nothing
    returning item_key
  )
  delete from public.saved_items where user_id = old_user and item_key in (select item_key from added);
  get diagnostics saved_count = row_count;

  update public.market_listings set user_id = new_user where user_id = old_user;
  get diagnostics trade_count = row_count;

  -- No foreign key here. This works whether the column is text or a uuid.
  update public.chat_messages set user_id = new_user where user_id::text = old_user::text;

  return jsonb_build_object('outcome', 'connected', 'saved', saved_count, 'trades', trade_count);
end;
$$;

revoke all on function public.connect_old_user(text, uuid) from public, anon, authenticated;
grant execute on function public.connect_old_user(text, uuid) to service_role;

-- With platform sign-in on, the data API runs this before every request (PGRST_DB_PRE_REQUEST).
-- Supabase Auth's tokens are signed with the same secret as the site's, so who issued them is what tells them apart.
create function public.require_platform_sign_in()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if current_user = 'authenticated'
    and current_setting('request.jwt.claims', true)::jsonb ->> 'iss' is distinct from 'wynnmarket' then
    raise sqlstate 'PT401' using message = 'Sign in with your Minecraft player.';
  end if;
end;
$$;

revoke all on function public.require_platform_sign_in() from public;
grant execute on function public.require_platform_sign_in() to anon, authenticated, service_role;
