import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import polars as pl

MANIFEST_VERSION = 2
LISTING_COLUMNS = [
    "id",
    "item_id",
    "name",
    "hash_code",
    "is_active",
    "delisted_at",
    "amount",
    "listing_price",
    "timestamp",
    "tier",
    "mod_version",
    "overall_roll",
    "reroll_count",
    "shiny_stat",
    "unidentified",
    "stat_rolls",
    "last_seen",
]


def next_month(value: datetime) -> datetime:
    year = value.year + (1 if value.month == 12 else 0)
    month = 1 if value.month == 12 else value.month + 1
    return value.replace(year=year, month=month)


def month_label(value: datetime) -> str:
    return value.strftime("%Y-%m")


def iter_months(start: datetime, end_exclusive: datetime):
    current = start
    while current < end_exclusive:
        yield current
        current = next_month(current)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_manifest(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def write_manifest(path: Path, manifest: dict) -> None:
    with path.open("w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, sort_keys=True)
        f.write("\n")


def parquet_summary(path: Path) -> dict:
    summary = (
        pl.scan_parquet(path)
        .select(
            pl.len().alias("row_count"),
            pl.col("id").min().alias("min_id"),
            pl.col("id").max().alias("max_id"),
            pl.col("id").sum().alias("id_sum"),
            pl.col("timestamp").min().alias("min_timestamp"),
            pl.col("timestamp").max().alias("max_timestamp"),
        )
        .collect()
        .row(0, named=True)
    )
    for key in ("min_timestamp", "max_timestamp"):
        if summary[key] is not None:
            summary[key] = summary[key].astimezone(timezone.utc).isoformat()
    return summary


def verify_month_archive(month_dir: Path) -> dict:
    manifest_path = month_dir / "manifest.json"
    if not manifest_path.exists():
        raise RuntimeError(f"Missing manifest: {manifest_path}")

    manifest = read_manifest(manifest_path)
    if manifest.get("manifest_version") != MANIFEST_VERSION:
        raise RuntimeError(
            f"{manifest_path}: expected manifest version {MANIFEST_VERSION}, "
            f"found {manifest.get('manifest_version')}"
        )
    if manifest.get("verified") is not True:
        raise RuntimeError(f"Archive is not marked verified: {manifest_path}")
    if manifest.get("table") != "public.listings":
        raise RuntimeError(f"Unexpected table in {manifest_path}")
    if manifest.get("columns") != LISTING_COLUMNS:
        raise RuntimeError(f"Unexpected column list in {manifest_path}")

    files = manifest.get("files", [])
    if len(files) != 1 or files[0].get("format") != "parquet":
        raise RuntimeError(f"Expected exactly one Parquet file in {manifest_path}")

    file_entry = files[0]
    parquet_path = month_dir / file_entry["path"]
    if not parquet_path.is_file():
        raise RuntimeError(f"Missing archive file: {parquet_path}")
    if parquet_path.stat().st_size != int(file_entry["bytes"]):
        raise RuntimeError(f"File size mismatch: {parquet_path}")
    if sha256_file(parquet_path) != file_entry["sha256"]:
        raise RuntimeError(f"SHA-256 mismatch: {parquet_path}")

    actual_summary = parquet_summary(parquet_path)
    expected_summary = manifest.get("archive_summary")
    if actual_summary != expected_summary:
        raise RuntimeError(
            f"Parquet summary mismatch for {parquet_path}: "
            f"expected {expected_summary}, found {actual_summary}"
        )

    start = datetime.fromisoformat(manifest["range_start"])
    end = datetime.fromisoformat(manifest["range_end_exclusive"])
    if actual_summary["row_count"]:
        min_timestamp = datetime.fromisoformat(actual_summary["min_timestamp"])
        max_timestamp = datetime.fromisoformat(actual_summary["max_timestamp"])
        if min_timestamp < start or max_timestamp >= end:
            raise RuntimeError(
                f"Archive contains rows outside its month: {parquet_path}"
            )

    return manifest
