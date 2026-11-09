#!/usr/bin/env python3
import argparse
import os
import re
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

import polars as pl
import psycopg2
from listings_archive_common import (
    iter_months,
    month_label,
    next_month,
    verify_month_archive,
)

MAX_BATCH_SIZE = 5_000
LOCK_KEY = 8_284_959_568_907_388_329


def require_db_url() -> str:
    value = os.environ.get("SUPABASE_DB_URL")
    if not value:
        raise SystemExit("SUPABASE_DB_URL is required")
    value = value.strip().strip('"').strip("'")
    password = os.environ.get("DATABASE_PASSWORD")
    if password:
        safe_password = quote(password.strip().strip('"').strip("'"), safe="")
        value = re.sub(r":\[[^@]+\]@", f":{safe_password}@", value)
        value = value.replace("<PASSWORD>", safe_password)
        value = value.replace("YOUR_PASSWORD", safe_password)
        value = value.replace("DATABASE_PASSWORD", safe_password)
    return value


def month_start(value: str) -> datetime:
    try:
        parsed = datetime.strptime(value, "%Y-%m").replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("Use YYYY-MM") from exc
    return parsed


def load_archive_ids(output_root: Path, start: datetime) -> tuple[dict, list[int]]:
    month_dir = output_root / "supabase" / "listings" / month_label(start)
    manifest = verify_month_archive(month_dir)
    parquet_path = month_dir / manifest["files"][0]["path"]
    ids = (
        pl.scan_parquet(parquet_path).select("id").collect().get_column("id").to_list()
    )
    if len(ids) != len(set(ids)):
        raise RuntimeError(
            f"{month_label(start)} archive contains duplicate listing IDs"
        )
    return manifest, ids


def batches(values: list[int], size: int):
    for offset in range(0, len(values), size):
        yield values[offset : offset + size]


def count_matching_ids(
    conn, ids: list[int], start: datetime, end: datetime, batch_size: int
) -> int:
    matched = 0
    with conn.cursor() as cur:
        for batch in batches(ids, batch_size):
            cur.execute(
                """
                select count(*)::integer
                from public.listings
                where id = any(%s::bigint[])
                  and "timestamp" >= %s
                  and "timestamp" < %s
                """,
                (batch, start, end),
            )
            matched += int(cur.fetchone()[0])
    conn.rollback()
    return matched


def prune_month(
    conn,
    output_root: Path,
    start: datetime,
    batch_size: int,
    sleep_seconds: float,
    apply: bool,
) -> int:
    end = next_month(start)
    label = month_label(start)
    manifest, ids = load_archive_ids(output_root, start)
    archived_rows = int(manifest["archive_summary"]["row_count"])
    if archived_rows != len(ids):
        raise RuntimeError(f"{label}: manifest row count does not match archived IDs")

    matching_rows = count_matching_ids(conn, ids, start, end, batch_size)
    skipped_rows = archived_rows - matching_rows
    if not apply:
        print(
            f"[dry-run] {label}: would delete {matching_rows:,} exact archived rows; "
            f"{skipped_rows:,} archived IDs are no longer in this month"
        )
        return 0

    run_id = uuid.uuid4()
    deleted_total = 0
    requested_total = 0
    with conn.cursor() as cur:
        for batch in batches(ids, batch_size):
            cur.execute(
                """
                select requested_count, deleted_count
                from maintenance.prune_archived_listing_ids_batch(%s, %s, %s, %s)
                """,
                (str(run_id), start, end, batch),
            )
            requested_count, deleted_count = cur.fetchone()
            conn.commit()
            requested_total += int(requested_count)
            deleted_total += int(deleted_count)
            print(
                f"[delete] {label}: deleted {deleted_total:,}/{matching_rows:,} matching rows"
            )
            if sleep_seconds > 0:
                time.sleep(sleep_seconds)

        cur.execute(
            "select * from maintenance.repair_archived_listing_prune_item_stats(%s)",
            (str(run_id),),
        )
        affected_items, updated_items = cur.fetchone()
        conn.commit()

    if requested_total != archived_rows:
        raise RuntimeError(
            f"{label}: helper processed {requested_total:,}/{archived_rows:,} archived IDs"
        )
    if deleted_total != matching_rows:
        print(
            f"[changed] {label}: the preflight found {matching_rows:,} rows and the batches "
            f"deleted {deleted_total:,}; concurrent row changes were handled by the month guard"
        )
    print(
        f"[repair] {label}: checked {affected_items:,} affected items and updated {updated_items:,}; "
        f"preflight retained {skipped_rows:,} archived IDs that no longer belonged to the month"
    )
    return deleted_total


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Prune only listing IDs present in verified local Parquet archives."
    )
    parser.add_argument(
        "--from-month", type=month_start, help="First month to prune, YYYY-MM."
    )
    parser.add_argument(
        "--to-month", type=month_start, help="Last month to prune, YYYY-MM."
    )
    parser.add_argument(
        "--month", type=month_start, help="Single month to prune, YYYY-MM."
    )
    parser.add_argument(
        "--output-dir",
        default="archives",
        help="Archive root directory. Default: archives",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=5_000,
        help="Archived IDs per delete transaction. Default and maximum: 5000",
    )
    parser.add_argument(
        "--sleep-seconds",
        type=float,
        default=0,
        help="Seconds to sleep after each committed delete batch. Default: 0",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Actually delete rows. Without this flag the script reports exact matches only.",
    )
    args = parser.parse_args()

    if args.month and (args.from_month or args.to_month):
        raise SystemExit("Use either --month or --from-month/--to-month, not both.")
    if args.month:
        from_month = to_month = args.month
    else:
        if not args.from_month or not args.to_month:
            raise SystemExit("Provide --month or both --from-month and --to-month.")
        from_month = args.from_month
        to_month = args.to_month
    if from_month > to_month:
        raise SystemExit("Start month must be before or equal to end month.")
    if args.batch_size < 1 or args.batch_size > MAX_BATCH_SIZE:
        raise SystemExit(f"--batch-size must be between 1 and {MAX_BATCH_SIZE}.")
    if args.sleep_seconds < 0:
        raise SystemExit("--sleep-seconds must be zero or positive.")

    conn = psycopg2.connect(require_db_url())
    try:
        conn.autocommit = False
        with conn.cursor() as cur:
            cur.execute("set statement_timeout = 0")
            cur.execute("select pg_try_advisory_lock(%s)", (LOCK_KEY,))
            if cur.fetchone()[0] is not True:
                raise RuntimeError("Another listings archive prune is already running")
        conn.commit()

        deleted_total = 0
        for start in iter_months(from_month, next_month(to_month)):
            deleted_total += prune_month(
                conn,
                Path(args.output_dir),
                start,
                args.batch_size,
                args.sleep_seconds,
                args.apply,
            )
        action = "Deleted" if args.apply else "Dry run complete; deleted"
        print(f"{action} {deleted_total:,} row(s).")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
