create table public.maintenance_leases (
  lock_key bigint primary key,
  owner_token uuid not null,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);

alter table public.maintenance_leases enable row level security;

revoke all on table public.maintenance_leases from public, anon, authenticated, service_role;

create or replace function public.try_maintenance_lease(
  requested_lock_key bigint,
  requested_owner_token uuid,
  requested_lease_seconds integer
)
returns boolean
language sql
volatile
security definer
set search_path to 'pg_catalog'
as $$
  with claimed as (
    insert into public.maintenance_leases (
      lock_key,
      owner_token,
      expires_at,
      updated_at
    )
    values (
      requested_lock_key,
      requested_owner_token,
      now() + make_interval(secs => least(greatest(requested_lease_seconds, 1), 3600)),
      now()
    )
    on conflict (lock_key) do update
    set
      owner_token = excluded.owner_token,
      expires_at = excluded.expires_at,
      updated_at = excluded.updated_at
    where public.maintenance_leases.expires_at <= now()
      or public.maintenance_leases.owner_token = excluded.owner_token
    returning 1
  )
  select exists(select 1 from claimed);
$$;

create or replace function public.release_maintenance_lease(
  requested_lock_key bigint,
  requested_owner_token uuid
)
returns boolean
language sql
volatile
security definer
set search_path to 'pg_catalog'
as $$
  with released as (
    delete from public.maintenance_leases
    where lock_key = requested_lock_key
      and owner_token = requested_owner_token
    returning 1
  )
  select exists(select 1 from released);
$$;

revoke all on function public.try_maintenance_lease(bigint, uuid, integer) from public;
revoke all on function public.release_maintenance_lease(bigint, uuid) from public;

grant execute on function public.try_maintenance_lease(bigint, uuid, integer) to service_role;
grant execute on function public.release_maintenance_lease(bigint, uuid) to service_role;
