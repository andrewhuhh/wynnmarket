# Archived Listings Maintenance Prune

The current procedure is documented in `scripts/listings-archive-workflow.md` and executed by `scripts/prune-archived-listings.py`.

The old procedure disabled `maintain_listing_stats_insert_delete` globally. Do not use it. The hardened maintenance function skips the expensive stats trigger only inside its own exact-ID delete transaction, then the prune script repairs affected item stats once per month.

## Emergency checks

Confirm no global trigger was disabled:

```sql
select tgname, tgenabled
from pg_trigger
where tgrelid = 'public.listings'::regclass
  and not tgisinternal
order by tgname;
```

Inspect prune progress:

```sql
select
  run_id,
  min(month_start) as month_start,
  max(month_end) as month_end,
  count(*) as batches,
  sum(batch_size) as archived_ids_processed,
  sum(rows_deleted) as rows_deleted,
  max(ran_at) as last_batch_at,
  max(duration_ms) as max_duration_ms
from maintenance.archived_listing_prune_runs
group by run_id
order by last_batch_at desc;
```

If the client exits between batches, rerun the same command. Already-deleted archived IDs simply match zero rows. A fresh run ID records the resumed work and repairs the union of items affected by that invocation.
