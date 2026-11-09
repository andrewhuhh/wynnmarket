#!/usr/bin/env python3
import argparse
import os
import re
import shutil
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

import polars as pl
import psycopg2
from listings_archive_common import (
    LISTING_COLUMNS,
    MANIFEST_VERSION,
    iter_months,
    month_label,
    next_month,
    parquet_summary,
    sha256_file,
    verify_month_archive,
    write_manifest,
)
from psycopg2.extensions import ISOLATION_LEVEL_REPEATABLE_READ


def require_db_url() -> str:
    value = os.environ.get("SUPABASE_DB_URL")
    if not value:
        raise SystemExit("SUPABASE_DB_URL is required")
    value = value.strip().strip('"').strip("'")
    password = os.environ.get("DATABASE_PASSWORD")
    if password:
        safe_password = quote(password.strip().strip('"').strip("'"), safe="")
        value = re.sub(r":\[[^@]+]@", f":{safe_password}@", value)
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


def copy_month_to_csv(conn, start: datetime, end: datetime, csv_path: Path) -> int:
    columns = ", ".join(LISTING_COLUMNS)
    query = rf"""
        copy (
          select {columns}
          from public.listings
          where timestamp >= %s and timestamp < %s
        ) to stdout with (format csv, header true, null '\N')
    """
    with conn.cursor() as cur, csv_path.open("w", encoding="utf-8", newline="") as f:
        cur.execute("set statement_timeout = 0")
        sql = cur.mogrify(query, (start, end)).decode("utf-8")
        cur.copy_expert(sql, f)
        return cur.rowcount


def convert_csv_to_parquet(csv_path: Path, parquet_path: Path) -> None:
    schema_overrides = {
        "id": pl.Int64,
        "item_id": pl.Int32,
        "name": pl.Utf8,
        "hash_code": pl.Int64,
        "is_active": pl.Utf8,
        "delisted_at": pl.Datetime(time_zone="UTC"),
        "amount": pl.Int32,
        "listing_price": pl.Int32,
        "timestamp": pl.Datetime(time_zone="UTC"),
        "tier": pl.Int32,
        "mod_version": pl.Utf8,
        "overall_roll": pl.Float64,
        "reroll_count": pl.Int32,
        "shiny_stat": pl.Utf8,
        "unidentified": pl.Utf8,
        "stat_rolls": pl.Utf8,
        "last_seen": pl.Datetime(time_zone="UTC"),
    }
    (
        pl.scan_csv(
            csv_path,
            schema_overrides=schema_overrides,
            try_parse_dates=True,
            null_values=["\\N"],
        )
        .with_columns(
            (pl.col("is_active") == "t").alias("is_active"),
            pl.when(pl.col("unidentified").is_null())
            .then(None)
            .otherwise(pl.col("unidentified") == "t")
            .alias("unidentified"),
        )
        .sink_parquet(
            parquet_path,
            compression="zstd",
            compression_level=10,
            statistics=True,
            row_group_size=100_000,
        )
    )


def archive_month(
    conn,
    output_root: Path,
    start: datetime,
    overwrite: bool,
    project_ref: str | None,
) -> dict:
    end = next_month(start)
    label = month_label(start)
    month_dir = output_root / "supabase" / "listings" / label
    manifest_path = month_dir / "manifest.json"
    if manifest_path.exists() and not overwrite:
        existing_manifest = verify_month_archive(month_dir)
        print(f"[skip] {label}: verified archive already exists")
        return existing_manifest

    month_dir.parent.mkdir(parents=True, exist_ok=True)
    staging_dir = Path(
        tempfile.mkdtemp(prefix=f".{label}-", suffix=".partial", dir=month_dir.parent)
    )
    csv_path = staging_dir / f"listings_{label}.csv"
    output_path = staging_dir / f"listings_{label}.parquet"

    try:
        conn.rollback()
        conn.set_isolation_level(ISOLATION_LEVEL_REPEATABLE_READ)
        conn.set_session(readonly=True)
        print(f"[copy] {label}: streaming a repeatable-read snapshot")
        copied_rows = copy_month_to_csv(conn, start, end, csv_path)
        convert_csv_to_parquet(csv_path, output_path)
        csv_path.unlink()
        archive_summary = parquet_summary(output_path)

        if archive_summary["row_count"] != copied_rows:
            raise RuntimeError(
                f"{label}: PostgreSQL copied {copied_rows:,} rows but Parquet contains "
                f"{archive_summary['row_count']:,}"
            )

        manifest = {
            "manifest_version": MANIFEST_VERSION,
            "table": "public.listings",
            "month": label,
            "range_start": start.isoformat(),
            "range_end_exclusive": end.isoformat(),
            "snapshot_isolation": "repeatable read, read only",
            "source_copy_row_count": copied_rows,
            "archive_summary": archive_summary,
            "columns": LISTING_COLUMNS,
            "verified": True,
            "exported_at": datetime.now(timezone.utc).isoformat(),
            "project_ref": project_ref,
            "files": [
                {
                    "path": output_path.name,
                    "format": "parquet",
                    "compression": "zstd",
                    "bytes": output_path.stat().st_size,
                    "sha256": sha256_file(output_path),
                }
            ],
        }
        write_manifest(staging_dir / "manifest.json", manifest)
        verify_month_archive(staging_dir)
        conn.commit()

        if month_dir.exists():
            shutil.rmtree(month_dir)
        staging_dir.replace(month_dir)
        print(
            f"[ok] {label}: archived and verified {archive_summary['row_count']:,} rows"
        )
        return manifest
    except Exception:
        conn.rollback()
        raise
    finally:
        if staging_dir.exists():
            shutil.rmtree(staging_dir)


def write_archive_index(output_root: Path, manifests: list[dict]) -> Path:
    listings_dir = output_root / "supabase" / "listings"
    months = []
    for manifest in manifests:
        label = manifest["month"]
        manifest_path = listings_dir / label / "manifest.json"
        months.append(
            {
                "month": label,
                "row_count": manifest["archive_summary"]["row_count"],
                "manifest_path": f"{label}/manifest.json",
                "manifest_sha256": sha256_file(manifest_path),
                "data_path": f"{label}/{manifest['files'][0]['path']}",
                "data_sha256": manifest["files"][0]["sha256"],
            }
        )
    index = {
        "manifest_version": MANIFEST_VERSION,
        "table": "public.listings",
        "scope": "export invocation",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "months": months,
    }
    path = (
        listings_dir
        / f"archive-index-{months[0]['month']}-to-{months[-1]['month']}.json"
    )
    write_manifest(path, index)
    return path


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Archive public.listings rows into local monthly files with verification manifests."
    )
    parser.add_argument(
        "--from-month", type=month_start, help="First month to archive, YYYY-MM."
    )
    parser.add_argument(
        "--to-month",
        type=month_start,
        required=True,
        help="Last month to archive, YYYY-MM.",
    )
    parser.add_argument(
        "--output-dir",
        default="archives",
        help="Archive root directory. Default: archives",
    )
    parser.add_argument(
        "--project-ref",
        default=None,
        help="Optional Supabase project ref for manifests.",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Overwrite existing verified month archives.",
    )
    args = parser.parse_args()

    to_month = args.to_month
    from_month = args.from_month
    output_root = Path(args.output_dir)

    conn = psycopg2.connect(require_db_url())
    try:
        if from_month is None:
            with conn.cursor() as cur:
                cur.execute(
                    "select date_trunc('month', min(timestamp))::date from public.listings"
                )
                first_month = cur.fetchone()[0]
            if first_month is None:
                print("No listings to archive.")
                return
            from_month = datetime(
                first_month.year, first_month.month, 1, tzinfo=timezone.utc
            )

        if from_month > to_month:
            raise SystemExit("--from-month must be before or equal to --to-month")

        archived = []
        for start in iter_months(from_month, next_month(to_month)):
            archived.append(
                archive_month(
                    conn,
                    output_root,
                    start,
                    args.overwrite,
                    args.project_ref,
                )
            )

        total_rows = sum(
            int(manifest["archive_summary"]["row_count"]) for manifest in archived
        )
        index_path = write_archive_index(output_root, archived)
        print(f"Archived {len(archived)} month(s), {total_rows:,} row(s).")
        print(f"Wrote Drive index to {index_path}.")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
