create table if not exists public.estimate_api_keys (
  id uuid primary key default gen_random_uuid(),
  label text not null unique,
  key_hash text not null unique,
  active boolean not null default true,
  rate_limit_max integer,
  batch_rate_limit_max integer,
  notes text,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint estimate_api_keys_key_hash_length check (length(key_hash) = 64),
  constraint estimate_api_keys_rate_limit_positive check (
    rate_limit_max is null or rate_limit_max > 0
  ),
  constraint estimate_api_keys_batch_rate_limit_positive check (
    batch_rate_limit_max is null or batch_rate_limit_max > 0
  )
);

alter table public.estimate_api_keys enable row level security;

revoke all on table public.estimate_api_keys from anon, authenticated;
grant select, insert, update, delete on table public.estimate_api_keys to service_role;

create index if not exists estimate_api_keys_active_idx
  on public.estimate_api_keys (active)
  where active = true;
