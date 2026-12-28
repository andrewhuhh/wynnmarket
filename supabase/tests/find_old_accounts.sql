-- Finding accounts from before the platform by their Discord and Google IDs. Everyone in here is made up.
-- Needs its own database, because two sign-ins at once can't be tried inside one transaction.

-- What this uses from the site's grants.
grant select, insert, update, delete on all tables in schema public to service_role;

create schema test;
grant usage on schema test to service_role;

/** An old account with these logins and data. Returns its user. */
create function test.old_account(discord text, google text, saved text[] default '{}', trades integer default 0) returns uuid
language plpgsql as $$
declare
  old_user uuid := gen_random_uuid();
begin
  insert into auth.users (id, email) values (old_user, old_user || '@example.invalid');
  insert into auth.identities (provider, provider_id, user_id)
    select provider, provider_id, old_user from (values ('discord', discord), ('google', google)) logins (provider, provider_id) where provider_id is not null;
  insert into public.saved_items (user_id, item_key, item_name) select old_user, item, 'old ' || item from unnest(saved) item;
  insert into public.market_listings (user_id, side, item_name, price, note, lister_uuid, lister_username)
    select old_user, 'sell', 'Warp', 5, 'Old trade ' || number, 'old-uuid', 'OldName' from generate_series(1, trades) number;
  insert into public.chat_messages (message, user_id) values ('Old message', old_user::text);
  return old_user;
end;
$$;

/** Signs in a new player, and returns them. */
create function test.player(name text) returns uuid language plpgsql as $$
declare
  player uuid := gen_random_uuid();
begin
  perform public.sign_in_platform_player(player, name);
  return player;
end;
$$;

/** What the site does, as the role it has. */
create function test.find(player uuid, discord text default null, google text default null, again boolean default false) returns jsonb
language plpgsql as $$
declare
  answer jsonb;
begin
  set local role service_role;
  answer := public.find_old_accounts(player, discord, google, again);
  reset role;
  return answer;
end;
$$;

create function test.user_of(player uuid) returns uuid language sql as 'select user_id from public.platform_users where player_uuid = player';
create function test.saved(owner uuid) returns text language sql as $$
  select coalesce(string_agg(item_name, ', ' order by item_key), '') from public.saved_items where user_id = owner
$$;
create function test.trades(owner uuid) returns bigint language sql as 'select count(*) from public.market_listings where user_id = owner';
create function test.has_old_account(player uuid) returns boolean language plpgsql as $$
declare
  answer boolean;
begin
  set local role service_role;
  select platform_users.has_old_account into answer from public.platform_users where player_uuid = player;
  reset role;
  return answer;
end;
$$;

create function test.equal(actual anyelement, expected anyelement, what text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception '%: % instead of %', what, coalesce(actual::text, 'null'), coalesce(expected::text, 'null');
  end if;
end;
$$;

\echo Found with Discord, with Google, and with both
do $$
declare
  mossy uuid := test.player('Mossy');
  tin uuid := test.player('Tin');
  fern uuid := test.player('Fern');
  one uuid := test.old_account('d1', null, '{warp,idol}', 1);
  other uuid;
begin
  -- The same IDs at the other login are someone else.
  perform test.old_account('g1', 'd1', '{oblivion}');
  insert into public.saved_items (user_id, item_key, item_name) values (test.user_of(mossy), 'warp', 'own warp');
  perform test.equal(test.has_old_account(mossy), false, 'has an old account before');
  perform test.equal(test.find(mossy, 'd1'), '{"outcome": "found", "saved": 1, "trades": 1, "accounts": 1}', 'Discord');
  perform test.equal(test.saved(test.user_of(mossy)), 'old idol, own warp', 'saved items');
  perform test.equal(test.saved(one), 'old warp', 'what both had stays in the old account');
  perform test.equal(test.trades(test.user_of(mossy)), 1::bigint, 'trades');
  perform test.equal((select count(*) from public.chat_messages where user_id = test.user_of(mossy)::text), 1::bigint, 'chat messages');
  perform test.equal(test.has_old_account(mossy), true, 'has an old account after');

  perform test.old_account(null, 'g1', '{warp}', 2);
  perform test.equal(test.find(tin, null, 'g1'), '{"outcome": "found", "saved": 1, "trades": 2, "accounts": 1}', 'Google');

  one := test.old_account('d2', null, '{warp,idol}', 1);
  other := test.old_account(null, 'g2', '{warp,oblivion}', 2);
  perform test.equal(test.find(fern, 'd2', 'g2'), '{"outcome": "found", "saved": 3, "trades": 3, "accounts": 2}', 'both');
  perform test.equal(test.saved(test.user_of(fern)), 'old idol, old oblivion, old warp', 'saved items of both');

  one := test.old_account('d3', 'g3', '{warp}');
  perform test.equal(test.find(test.player('Quill'), 'd3', 'g3'), '{"outcome": "found", "saved": 1, "trades": 0, "accounts": 1}', 'one account with both logins');
end;
$$;

\echo Nothing found, and saying so only once for each answer
do $$
declare
  mossy uuid := test.player('Mossy');
begin
  perform test.equal(test.find(mossy, 'nobody', 'nobody'), '{"outcome": "not_found"}', 'nothing');
  perform test.equal(test.find(mossy, 'nobody', 'nobody'), null, 'signing in again');
  perform test.equal(test.find(mossy, 'nobody'), null, 'sharing less');
  perform test.equal(test.find(mossy, 'nobody', 'nobody'), '{"outcome": "not_found"}', 'sharing more');
  perform test.equal(test.find(mossy, 'nobody', 'nobody', true), '{"outcome": "not_found"}', 'asking for it');
  perform test.equal(test.find(mossy), null, 'sharing nothing');
  perform test.old_account('nobody', null, '{warp}');
  perform test.equal(test.find(mossy, 'nobody')->>'outcome', 'found', 'a yes after a no');
  perform test.equal((select looked_with from public.platform_users where player_uuid = mossy), '{discord}', 'what is remembered');
  mossy := test.player('Fern');
  perform test.find(mossy, 'the wrong one');
  perform test.old_account('the right one', null, '{warp}');
  perform test.equal(test.find(mossy, 'the right one')->>'outcome', 'found', 'another Discord account at the next sign-in');
  perform test.equal(test.has_old_account(test.player('Tin')), false, 'a player without an old account');
end;
$$;

\echo Already connected, and with another player
do $$
declare
  mossy uuid := test.player('Mossy');
  tin uuid := test.player('Tin');
  linked uuid := gen_random_uuid();
  old uuid := test.old_account('d4', null, '{warp}', 1);
  free uuid;
begin
  perform test.find(mossy, 'd4');
  perform test.equal(test.find(mossy, 'd4', null, true), '{"outcome": "already_yours"}', 'found before');
  perform test.equal(test.find(tin, 'd4'), '{"outcome": "other_player", "player": "Mossy"}', 'found by someone else');
  perform test.equal(test.trades(test.user_of(tin)), 0::bigint, 'what someone else gets');

  -- One of the accounts that connect by themselves, before and after its player signs in.
  old := test.old_account('d5', null, '{idol}', 1);
  insert into public.wynncraft_connections (user_id, wynncraft_uuid, username, raw_identity)
    values (old, linked::text, 'Linked', jsonb_build_object('profiles', jsonb_build_object(linked, '{}'::jsonb)));
  perform test.equal(test.find(tin, 'd5'), null, 'signing in again with the same logins');
  perform test.equal(test.find(tin, 'd5', null, true), '{"outcome": "other_player", "player": "Linked"}', 'before its player signed in');
  perform public.sign_in_platform_player(linked, 'Linked');
  perform test.equal(test.user_of(linked), old, 'the user it connects to');
  perform test.equal(test.has_old_account(linked), true, 'has an old account by itself');
  perform test.equal(test.find(linked, 'd5'), '{"outcome": "already_yours"}', 'by itself');
  perform test.equal(test.find(tin, 'd5', null, true), '{"outcome": "other_player", "player": "Linked"}', 'after its player signed in');
  delete from public.wynncraft_connections where user_id = old;
  perform test.equal(test.find(tin, 'd5', null, true), '{"outcome": "other_player"}', 'when the name is not known');
  perform test.equal(test.saved(old), 'old idol', 'its data');

  -- One of two is found, which is what the person reads about.
  free := test.old_account(null, 'g5', '{oblivion}');
  perform test.equal(test.find(tin, 'd5', 'g5', true), '{"outcome": "found", "saved": 1, "trades": 0, "accounts": 1}', 'found before another player');
  perform test.equal(test.find(tin, 'd5', 'g5', true), '{"outcome": "other_player"}', 'another player before already connected');
end;
$$;

\echo A failure halfway moves nothing
do $$
declare
  mossy uuid := test.player('Mossy');
  one uuid := test.old_account('d6', null, '{warp}', 1);
  other uuid := test.old_account(null, 'g6', '{idol}', 1);
begin
  create function test.fail() returns trigger language plpgsql as $f$
  begin
    -- Not at the first account, so that one has been moved already.
    if (select count(*) from public.platform_connected_users where user_id = new.user_id::uuid) = 2 then raise exception 'made-up failure'; end if;
    return new;
  end;
  $f$;
  grant execute on function test.fail() to service_role;
  create trigger fail after update on public.chat_messages for each row execute function test.fail();
  begin
    perform test.find(mossy, 'd6', 'g6');
    raise exception 'it did not fail';
  exception when others then
    perform test.equal(sqlerrm, 'made-up failure', 'the failure');
  end;
  drop trigger fail on public.chat_messages;

  perform test.equal(array[test.saved(one), test.saved(other), test.saved(test.user_of(mossy))], array['old warp', 'old idol', ''], 'saved items');
  perform test.equal(array[test.trades(one), test.trades(other), test.trades(test.user_of(mossy))], array[1, 1, 0]::bigint[], 'trades');
  perform test.equal(test.has_old_account(mossy), false, 'connected');
  perform test.equal(test.find(mossy, 'd6', 'g6'), '{"outcome": "found", "saved": 2, "trades": 2, "accounts": 2}', 'trying again');
end;
$$;

\echo Two sign-ins at once
create function test.finding(player uuid, discord text, google text) returns text language sql as $$
  select format('select test.find(%L, %L, %L)', player, discord, google)
$$;
/** Starts it in another connection, and waits until it stands still behind the first one. */
create function test.start_waiting(connection text, statement text) returns void language plpgsql as $$
begin
  perform dblink_send_query(connection, statement);
  for attempt in 1..100 loop
    -- Otherwise this transaction keeps seeing the first answer.
    perform pg_stat_clear_snapshot();
    if exists (select from pg_stat_activity where query = statement and wait_event_type = 'Lock') then return; end if;
    perform pg_sleep(0.05);
  end loop;
  raise exception 'it did not wait: %', statement;
end;
$$;
create table test.players (name text primary key, uuid uuid);
insert into test.players select name, test.player(name) from unnest(array['First', 'Second', 'Third', 'Failed']) name;
do $$
begin
  perform test.old_account('d7', null, '{warp}', 1);
  perform test.old_account(null, 'g7', '{idol}', 1);
  perform test.old_account('d8', null, '{warp}', 1);
  perform dblink_connect(name, format('host=127.0.0.1 dbname=%s user=%s', current_database(), current_user)) from unnest(array['first', 'second']) name;
end;
$$;

do $$
declare
  first uuid := (select uuid from test.players where name = 'First');
  second uuid := (select uuid from test.players where name = 'Second');
  third uuid := (select uuid from test.players where name = 'Third');
  failed uuid := (select uuid from test.players where name = 'Failed');
  answer jsonb;
begin
  -- Both logins in both, so they would wait for each other if the order weren't fixed.
  perform dblink_exec('first', 'begin');
  select * into answer from dblink('first', test.finding(first, 'd7', 'g7')) as t (answer jsonb);
  perform test.start_waiting('second', test.finding(second, 'd7', 'g7'));
  perform dblink_exec('first', 'commit');
  perform test.equal(answer, '{"outcome": "found", "saved": 2, "trades": 2, "accounts": 2}', 'the first');
  select * into answer from dblink_get_result('second') as t (answer jsonb);
  perform * from dblink_get_result('second') as t (answer jsonb);
  perform test.equal(answer, '{"outcome": "other_player", "player": "First"}', 'the second');

  -- If the first one fails, the second gets it all.
  perform dblink_exec('first', 'begin');
  perform * from dblink('first', test.finding(failed, 'd8', null)) as t (answer jsonb);
  perform test.start_waiting('second', test.finding(third, 'd8', null));
  perform dblink_exec('first', 'rollback');
  select * into answer from dblink_get_result('second') as t (answer jsonb);
  perform * from dblink_get_result('second') as t (answer jsonb);
  perform test.equal(answer, '{"outcome": "found", "saved": 1, "trades": 1, "accounts": 1}', 'after a failure');
end;
$$;

do $$
begin
  perform test.equal((select array_agg(test.saved(test.user_of(uuid)) || ' ' || test.trades(test.user_of(uuid)) order by name) from test.players),
    array[' 0', 'old idol, old warp 2', ' 0', 'old warp 1'], 'who has what');
  perform dblink_disconnect(name) from unnest(array['first', 'second']) name;
end;
$$;

\echo Only the server may do this
do $$
declare
  caller text;
  statement text;
begin
  foreach caller in array array['anon', 'authenticated'] loop
    foreach statement in array array[
      'select public.find_old_accounts(gen_random_uuid(), ''d9'', null, true)',
      'select public.has_old_account(null::public.platform_users)',
      'select user_id from public.platform_connected_users',
      'select provider_id from auth.identities'
    ] loop
      begin
        execute format('set local role %I', caller);
        execute statement;
        raise exception '% may run: %', caller, statement;
      exception when insufficient_privilege then
        -- Refused at the door, and not only by a table behind it.
        if statement like '%public.%(%' then
          perform test.equal(sqlerrm like 'permission denied for function %', true, sqlerrm);
        end if;
      end;
      reset role;
    end loop;
  end loop;
  perform test.equal((select array_agg(distinct grantee::text) from information_schema.routine_privileges
    where routine_schema = 'public' and routine_name in ('find_old_accounts', 'has_old_account') and grantee <> current_user), '{service_role}', 'who may run them');
  -- Names and email addresses are in the columns next to it.
  perform test.equal(has_column_privilege('service_role', 'auth.identities', 'identity_data', 'select'), false, 'what else the server reads');
end;
$$;

\echo No ID is kept
do $$
declare
  relation regclass;
  found boolean;
begin
  perform test.find(test.player('Mossy'), 'an-id-that-nobody-had', 'another-id-that-nobody-had');
  for relation in select oid from pg_class where relnamespace in ('public'::regnamespace, 'auth'::regnamespace) and relkind = 'r' loop
    execute format('select exists (select from %s t where t::text like ''%%that-nobody-had%%'')', relation) into found;
    perform test.equal(found, false, relation::text);
  end loop;
end;
$$;
