-- The roles and the parts of Supabase Auth that the migrations expect. Everything else comes from the migrations themselves.
-- Roles are shared by every database on the server, so another test may have made one.
select format('create role %I', name) from unnest(array['anon', 'authenticated', 'service_role', 'wynnmarket']) name
  where not exists (select from pg_roles where rolname = name) \gexec
alter role service_role bypassrls;

create schema auth;
create table auth.users (id uuid primary key, email text);
create table auth.identities (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  identity_data jsonb not null default '{}',
  unique (provider_id, provider)
);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;

-- To have two sign-ins at the same moment.
create extension dblink;
