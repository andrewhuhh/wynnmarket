#!/usr/bin/env python3
import argparse
from datetime import datetime, timezone
from pathlib import Path

from listings_archive_common import (
    iter_months,
    month_label,
    next_month,
    verify_month_archive,
)


def month_start(value: str) -> datetime:
    try:
        parsed = datetime.strptime(value, "%Y-%m").replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("Use YYYY-MM") from exc
    return parsed


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Verify listings Parquet files and manifests without database access."
    )
    parser.add_argument("--from-month", type=month_start, required=True)
    parser.add_argument("--to-month", type=month_start, required=True)
    parser.add_argument("--output-dir", default="archives")
    args = parser.parse_args()

    if args.from_month > args.to_month:
        raise SystemExit("--from-month must be before or equal to --to-month")

    total_rows = 0
    for start in iter_months(args.from_month, next_month(args.to_month)):
        label = month_label(start)
        month_dir = Path(args.output_dir) / "supabase" / "listings" / label
        manifest = verify_month_archive(month_dir)
        row_count = int(manifest["archive_summary"]["row_count"])
        total_rows += row_count
        print(f"[ok] {label}: {row_count:,} rows")
    print(f"Verified {total_rows:,} rows across the requested archive months.")


if __name__ == "__main__":
    main()
