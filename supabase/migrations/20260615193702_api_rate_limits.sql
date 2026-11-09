create table if not exists public.api_rate_limit_buckets (
  key text primary key,
  window_start timestamptz not null,
  count integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.api_rate_limit_buckets enable row level security;

revoke all on table public.api_rate_limit_buckets from anon, authenticated;
grant select, insert, update, delete on table public.api_rate_limit_buckets to service_role;

create or replace function public.check_api_rate_limit(
  bucket_key text,
  max_requests integer,
  window_seconds integer
)
returns table (
  allowed boolean,
  current_count integer,
  retry_after_seconds integer,
  reset_at timestamptz
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  now_ts timestamptz := now();
  bucket public.api_rate_limit_buckets%rowtype;
  next_reset timestamptz;
begin
  if bucket_key is null or length(bucket_key) = 0 then
    raise exception 'bucket_key is required';
  end if;

  if max_requests <= 0 then
    raise exception 'max_requests must be positive';
  end if;

  if window_seconds <= 0 then
    raise exception 'window_seconds must be positive';
  end if;

  insert into public.api_rate_limit_buckets as buckets (
    key,
    window_start,
    count,
    updated_at
  )
  values (
    bucket_key,
    now_ts,
    1,
    now_ts
  )
  on conflict (key) do update
  set
    window_start = case
      when buckets.window_start <= now_ts - make_interval(secs => window_seconds)
        then now_ts
      else buckets.window_start
    end,
    count = case
      when buckets.window_start <= now_ts - make_interval(secs => window_seconds)
        then 1
      else buckets.count + 1
    end,
    updated_at = now_ts
  returning * into bucket;

  next_reset := bucket.window_start + make_interval(secs => window_seconds);

  return query
  select
    bucket.count <= max_requests,
    bucket.count,
    greatest(1, ceil(extract(epoch from next_reset - now_ts))::integer),
    next_reset;
end;
$$;

revoke all on function public.check_api_rate_limit(text, integer, integer) from public;
grant execute on function public.check_api_rate_limit(text, integer, integer) to service_role;

create index if not exists api_rate_limit_buckets_updated_at_idx
  on public.api_rate_limit_buckets (updated_at);
