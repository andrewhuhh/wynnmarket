# Listings Archive and Prune Workflow

This workflow keeps recent `public.listings` rows online and stores complete closed months as verified Parquet snapshots. Google Drive is the human-accessible second copy; the local `archives/` directory is only transfer staging and is ignored by Git.

## Retention policy

- Keep the current month and the previous complete month online.
- Archive one UTC calendar month at a time.
- Never prune a row that is not identified in a verified Parquet archive.
- Upload each month folder and the dated archive index to Google Drive before pruning.
- Run the workflow monthly. Regular pruning lets PostgreSQL reuse heap pages, so a table rewrite should not be routine maintenance.

Drive layout:

```text
listings/
  archive-index-2026-06-to-2026-07.json
  2026-06/
    listings_2026-06.parquet
    manifest.json
  2026-07/
    listings_2026-07.parquet
    manifest.json
```

## Setup

Install the isolated Python dependencies:

```bash
python -m venv .venv-listings-archive
. .venv-listings-archive/bin/activate
pip install -r scripts/requirements-listings-archive.txt
```

Set a direct or session-pooler Postgres URL. Do not commit it:

```bash
export SUPABASE_DB_URL='postgresql://...'
```

The hardened prune migration must be deployed before using `--apply`:

```text
supabase/migrations/20260821060000_harden_archived_listings_prune.sql
```

## Export and verify

Export June and July from one read-only, repeatable-read snapshot per month:

```bash
python scripts/archive-listings.py \
  --from-month 2026-06 \
  --to-month 2026-07 \
  --project-ref tepryvvztzkohnwosyji
```

The exporter writes into a temporary directory, checks PostgreSQL's streamed COPY row count against the Parquet row count, validates the ID summary and timestamp bounds, records the byte size and SHA-256, then atomically publishes each month folder.

Verify again without database access:

```bash
python scripts/verify-listings-archive.py \
  --from-month 2026-06 \
  --to-month 2026-07
```

Upload these paths to the existing Google Drive `listings` folder:

```text
archives/supabase/listings/2026-06/
archives/supabase/listings/2026-07/
archives/supabase/listings/archive-index-2026-06-to-2026-07.json
```

After upload, download one month or use Drive's file details to confirm its byte size. Run the offline verifier against any downloaded copy when doing a restore drill.

## Dry run and prune

The dry run intersects current rows with IDs in the verified Parquet files. Rows added later with an old timestamp are retained, and archived rows whose timestamps moved to another month are retained.

```bash
python scripts/prune-archived-listings.py \
  --from-month 2026-06 \
  --to-month 2026-07
```

Apply only after the Drive copy is confirmed:

```bash
python scripts/prune-archived-listings.py \
  --from-month 2026-06 \
  --to-month 2026-07 \
  --apply
```

The prune script deletes exact archived IDs in transactions of at most 5,000 rows. The maintenance function suppresses only the expensive per-row stats trigger in the prune transaction, records affected items, and repairs their stats once after each month. It does not pause sync or disable a trigger globally.

## After pruning

Run normal maintenance when the database is calm:

```sql
vacuum (analyze) public.listings;
vacuum (analyze) public.items;
```

Standard vacuum makes deleted heap pages reusable but does not promise a smaller database file. Use `reindex concurrently` only for an index with measured bloat; do not rebuild every index by default. A heap rewrite (`vacuum full`, table swap, or `pg_repack`) needs a separate maintenance plan because it takes extra disk and stronger locks.

## Restore check

Parquet is the durable analytical archive. A basic restore drill is:

```python
import polars as pl

rows = pl.read_parquet("listings_2026-06.parquet")
print(rows.shape, rows.select("timestamp").min(), rows.select("timestamp").max())
```

For a database restore, load into a staging table first and compare the manifest summary before inserting into `public.listings`.
