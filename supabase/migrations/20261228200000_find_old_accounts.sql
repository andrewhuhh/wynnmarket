-- Finds accounts from before the platform by the Discord and Google IDs that the platform shares,
-- and gives their saved items and trades to the player. Replaces signing in to the old account first.

do $$
begin
  -- Without this, every sign-in would fail once the site uses what is below.
  if not has_column_privilege('service_role', 'auth.identities', 'provider_id', 'select') then
    raise exception 'Run auth-grants.sql as postgres first.';
  end if;
end;
$$;

drop function public.connect_old_user(text, uuid);
drop table public.platform_old_sign_ins;

-- Which logins the player shared when we last looked: 'discord', 'google' or both. Never their IDs.
alter table public.platform_users add column looked_with text[] not null default '{}';

-- Looks at every sign-in with a shared login. Returns what to tell the player, or null if there is nothing new to say.
-- If it fails, nothing has moved.
create function public.find_old_accounts(player uuid, discord_id text, google_id text, look_again boolean)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  shared text[] := array_remove(array[
    case when discord_id is not null then 'discord' end,
    case when google_id is not null then 'google' end
  ], null);
  looked text[];
  new_user uuid;
  old_user uuid;
  holder uuid;
  other_player text;
  moved integer;
  saved_count integer := 0;
  trade_count integer := 0;
  account_count integer := 0;
  is_yours boolean := false;
  is_elsewhere boolean := false;
begin
  -- The lock sign_in_platform_player takes: one at a time for each player.
  perform pg_advisory_xact_lock(hashtextextended('platform player ' || replace(player::text, '-', ''), 0));

  select user_id, looked_with into strict new_user, looked from public.platform_users where player_uuid = player;
  update public.platform_users set looked_with = shared where player_uuid = player;

  -- In a fixed order, so two people who are after the same two accounts can't wait for each other.
  for old_user in
    select distinct user_id from auth.identities
    where (provider = 'discord' and provider_id = discord_id) or (provider = 'google' and provider_id = google_id)
    order by user_id
  loop
    if old_user = new_user
      or exists (select from public.platform_connected_users where old_user_id = old_user and user_id = new_user) then
      is_yours := true;
      continue;
    end if;

    -- Its player gets this data by signing in, so it isn't given to another one.
    if exists (select from public.wynncraft_connections where user_id = old_user)
      or exists (select from public.platform_users where user_id = old_user) then
      holder := old_user;
    else
      -- Waits if someone else is getting the same account, and then finds that they did.
      insert into public.platform_connected_users (old_user_id, user_id) values (old_user, new_user) on conflict do nothing;
      if found then
        account_count := account_count + 1;

        -- If both have an item, the player's own row stays as it is and the old one stays in the old account.
        with added as (
          insert into public.saved_items (user_id, item_key, item_name, saved_at, created_at)
          select new_user, item_key, item_name, saved_at, created_at from public.saved_items where user_id = old_user
          on conflict (user_id, item_key) do nothing
          returning item_key
        )
        delete from public.saved_items where user_id = old_user and item_key in (select item_key from added);
        get diagnostics moved = row_count;
        saved_count := saved_count + moved;

        update public.market_listings set user_id = new_user where user_id = old_user;
        get diagnostics moved = row_count;
        trade_count := trade_count + moved;

        -- No foreign key here. This works whether the column is text or a uuid.
        update public.chat_messages set user_id = new_user where user_id::text = old_user::text;
        continue;
      end if;
      select user_id into holder from public.platform_connected_users where old_user_id = old_user;
    end if;

    is_elsewhere := true;
    other_player := coalesce(other_player, (select username from public.wynncraft_connections where user_id = holder));
  end loop;

  -- Someone who still shares a login isn't told at every sign-in that nothing was found. A different login of theirs is still found.
  if account_count = 0 and shared <@ looked and not look_again then
    return null;
  end if;

  return jsonb_strip_nulls(case
    when account_count > 0 then
      jsonb_build_object('outcome', 'found', 'saved', saved_count, 'trades', trade_count, 'accounts', account_count)
    when is_elsewhere then jsonb_build_object('outcome', 'other_player', 'player', other_player)
    when is_yours then jsonb_build_object('outcome', 'already_yours')
    else jsonb_build_object('outcome', 'not_found')
  end);
end;
$$;

revoke all on function public.find_old_accounts(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.find_old_accounts(uuid, text, text, boolean) to service_role;

-- Whether a player has an old account: one that became theirs by itself, or one that was found.
-- The data API offers this as a column of platform_users. A user that only the platform made has no identity.
create function public.has_old_account(platform_user public.platform_users)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select from auth.identities where user_id = platform_user.user_id)
    or exists (select from public.platform_connected_users where user_id = platform_user.user_id);
$$;

revoke all on function public.has_old_account(public.platform_users) from public, anon, authenticated;
grant execute on function public.has_old_account(public.platform_users) to service_role;

-- The data API otherwise doesn't know the new functions until it restarts.
notify pgrst, 'reload schema';
