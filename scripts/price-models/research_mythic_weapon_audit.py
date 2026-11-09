#!/usr/bin/env python3
"""
Build a reproducible Phase 0 audit pack for Mythic weapon price-model research.

Inputs are local listing archive parquet files. Outputs are intentionally written
under scripts/price-models/data/ so they remain generated handoff artifacts.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import polars as pl


TARGET_NAMES = [
    "Bloodbath",
    "Guardian",
    "Labyrinth",
    "Masterwork Aftershock",
    "Masterwork Apocalypse",
    "Masterwork Archangel",
    "Masterwork Az",
    "Masterwork Cataclysm",
    "Masterwork Epoch",
    "Masterwork Fatal",
    "Masterwork Guardian",
    "Masterwork Idol",
    "Masterwork Immolation",
    "Masterwork Lament",
    "Masterwork Nirvana",
    "Masterwork Olympic",
    "Masterwork Pure",
    "Toxoplasmosis",
]

ROLL_BUCKETS = [
    ("0-49", 0.0, 49.0),
    ("50-75", 50.0, 75.0),
    ("76-94", 76.0, 94.0),
    ("95-100", 95.0, 100.0),
]


def has_stat_rolls(value: object) -> bool:
    if value is None or value == "" or value == "null":
        return False
    try:
        parsed = json.loads(value)
    except (TypeError, json.JSONDecodeError):
        return False
    return isinstance(parsed, list) and len(parsed) > 0


def percentile(values: np.ndarray, pct: float) -> float | None:
    if len(values) == 0:
        return None
    return float(np.percentile(values, pct))


def median(values: np.ndarray) -> float | None:
    if len(values) == 0:
        return None
    return float(np.median(values))


def finite_ratio(numerator: float | None, denominator: float | None) -> float | None:
    if numerator is None or denominator is None or denominator <= 0:
        return None
    return float(numerator / denominator)


def read_archive_files(archive_root: Path) -> tuple[list[Path], pl.DataFrame]:
    paths = sorted(archive_root.glob("2026-*/listings_*.parquet"))
    if not paths:
        raise SystemExit(f"No archive parquet files found under {archive_root}")

    frames: list[pl.DataFrame] = []
    for path in paths:
        frame = (
            pl.scan_parquet(path)
            .filter(pl.col("name").is_in(TARGET_NAMES))
            .select(
                [
                    pl.col("name").cast(pl.Utf8),
                    pl.col("tier").cast(pl.Int32, strict=False),
                    pl.col("listing_price").cast(pl.Int64, strict=False),
                    pl.col("amount").cast(pl.Int32, strict=False),
                    pl.col("timestamp").cast(pl.Datetime(time_zone="UTC"), strict=False),
                    pl.col("overall_roll").cast(pl.Float64, strict=False),
                    pl.col("reroll_count").cast(pl.Float64, strict=False),
                    pl.col("shiny_stat").cast(pl.Utf8, strict=False),
                    pl.when(pl.col("unidentified").cast(pl.Boolean, strict=False))
                    .then(pl.lit("t"))
                    .otherwise(pl.lit("f"))
                    .alias("unidentified"),
                    pl.col("stat_rolls").cast(pl.Utf8, strict=False),
                ]
            )
            .collect()
        )
        if frame.height > 0:
            frames.append(frame)

    if not frames:
        raise SystemExit("Archive files exist, but none contain target cohort rows")

    return paths, pl.concat(frames, how="vertical")


def iqr_filtered_prices(prices: np.ndarray) -> np.ndarray:
    if len(prices) == 0:
        return prices
    log_prices = np.log(prices)
    q1, q3 = np.percentile(log_prices, [25, 75])
    iqr = q3 - q1
    mask = (log_prices >= q1 - 1.5 * iqr) & (log_prices <= q3 + 1.5 * iqr)
    return prices[mask]


def roll_relationship(rows: list[dict]) -> dict:
    usable = [
        row
        for row in rows
        if row["overall_roll"] is not None
        and np.isfinite(row["overall_roll"])
        and row["listing_price"] is not None
        and row["listing_price"] > 0
    ]
    if len(usable) < 10:
        return {"r_squared": None, "slope": None}

    prices = np.array([row["listing_price"] for row in usable], dtype=float)
    rolls = np.array([row["overall_roll"] for row in usable], dtype=float)
    log_prices = np.log(prices)

    q1, q3 = np.percentile(log_prices, [25, 75])
    iqr = q3 - q1
    mask = (log_prices >= q1 - 1.5 * iqr) & (log_prices <= q3 + 1.5 * iqr)
    rolls = rolls[mask]
    log_prices = log_prices[mask]
    if len(log_prices) < 10 or np.std(rolls) <= 1e-10 or np.std(log_prices) <= 1e-10:
        return {"r_squared": None, "slope": None}

    mean_roll = float(rolls.mean())
    mean_log_price = float(log_prices.mean())
    slope = float(((rolls - mean_roll) * (log_prices - mean_log_price)).sum() / ((rolls - mean_roll) ** 2).sum())
    predicted = mean_log_price + slope * (rolls - mean_roll)
    ss_res = float(((log_prices - predicted) ** 2).sum())
    ss_tot = float(((log_prices - mean_log_price) ** 2).sum())
    r_squared = 1 - ss_res / ss_tot if ss_tot > 0 else None
    return {"r_squared": r_squared, "slope": slope}


def item_audit_rows(df: pl.DataFrame) -> list[dict]:
    audits: list[dict] = []
    for name in sorted(TARGET_NAMES):
        item = df.filter(pl.col("name") == name)
        rows = item.to_dicts()
        priced_rows = [row for row in rows if row["listing_price"] is not None and row["listing_price"] > 0]
        identified_rows = [row for row in priced_rows if row["unidentified"] != "t"]
        stat_rows = [row for row in identified_rows if has_stat_rolls(row["stat_rolls"])]
        roll_rows = [
            row
            for row in stat_rows
            if row["overall_roll"] is not None and np.isfinite(row["overall_roll"])
        ]

        prices = np.array([row["listing_price"] for row in roll_rows], dtype=float)
        filtered_prices = iqr_filtered_prices(prices)
        p5 = percentile(filtered_prices, 5)
        p25 = percentile(filtered_prices, 25)
        p50 = median(filtered_prices)
        p75 = percentile(filtered_prices, 75)
        p95 = percentile(filtered_prices, 95)

        bucket_rows = []
        for label, low, high in ROLL_BUCKETS:
            bucket = [
                row
                for row in roll_rows
                if row["overall_roll"] is not None and low <= row["overall_roll"] <= high
            ]
            bucket_prices = np.array([row["listing_price"] for row in bucket], dtype=float)
            bucket_rows.append(
                {
                    "bucket": label,
                    "rows": len(bucket),
                    "median_price": median(bucket_prices),
                    "p25_price": percentile(bucket_prices, 25),
                }
            )

        by_day = (
            item.with_columns(pl.col("timestamp").dt.date().alias("day"))
            .group_by("day")
            .agg(pl.len().alias("rows"))
            .sort("day")
            .with_columns(pl.col("day").cast(pl.Utf8))
            .to_dicts()
        )

        audit = {
            "name": name,
            "total_rows": len(rows),
            "priced_rows": len(priced_rows),
            "identified_rows": len(identified_rows),
            "stat_roll_rows": len(stat_rows),
            "overall_roll_rows": len(roll_rows),
            "shiny_rows": sum(1 for row in priced_rows if row["shiny_stat"]),
            "unidentified_rows": sum(1 for row in priced_rows if row["unidentified"] == "t"),
            "min_timestamp": str(item["timestamp"].min()) if item.height else None,
            "max_timestamp": str(item["timestamp"].max()) if item.height else None,
            "price_distribution": {
                "p5": p5,
                "p25": p25,
                "p50": p50,
                "p75": p75,
                "p95": p95,
                "p95_p5_ratio": finite_ratio(p95, p5),
            },
            "roll_relationship": roll_relationship(roll_rows),
            "roll_buckets": bucket_rows,
            "daily_rows": by_day,
        }
        audits.append(audit)

    return audits


def write_markdown(output_path: Path, metadata: dict, audits: list[dict]) -> None:
    lines = [
        "# Mythic Weapon Price Model Audit",
        "",
        f"- Generated at: `{metadata['generated_at']}`",
        f"- Frozen parquet: `{metadata['frozen_parquet']}`",
        f"- Archive files: `{len(metadata['archive_files'])}`",
        f"- Total target rows: `{metadata['row_count']:,}`",
        f"- Timestamp range: `{metadata['min_timestamp']}` to `{metadata['max_timestamp']}`",
        "",
        "## Item Summary",
        "",
        "| Item | Rows | Stat Rows | Roll Rows | Roll R2 | p50 | p95/p5 | Notes |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
    ]

    for audit in audits:
        roll_r2 = audit["roll_relationship"]["r_squared"]
        dist = audit["price_distribution"]
        notes = []
        if audit["overall_roll_rows"] < 50:
            notes.append("sparse")
        if dist["p95_p5_ratio"] is not None and dist["p95_p5_ratio"] > 10:
            notes.append("wide spread")
        high_bucket = next((b for b in audit["roll_buckets"] if b["bucket"] == "95-100"), None)
        if high_bucket and high_bucket["rows"] == 0:
            notes.append("no 95+ rolls")
        lines.append(
            "| {name} | {rows:,} | {stat:,} | {roll:,} | {r2} | {p50} | {ratio} | {notes} |".format(
                name=audit["name"],
                rows=audit["total_rows"],
                stat=audit["stat_roll_rows"],
                roll=audit["overall_roll_rows"],
                r2="" if roll_r2 is None else f"{roll_r2:.3f}",
                p50="" if dist["p50"] is None else f"{dist['p50']:.0f}",
                ratio="" if dist["p95_p5_ratio"] is None else f"{dist['p95_p5_ratio']:.1f}",
                notes=", ".join(notes),
            )
        )

    lines.extend(
        [
            "",
            "## Roll Buckets",
            "",
            "| Item | 0-49 | 50-75 | 76-94 | 95-100 |",
            "| --- | ---: | ---: | ---: | ---: |",
        ]
    )
    for audit in audits:
        counts = {bucket["bucket"]: bucket["rows"] for bucket in audit["roll_buckets"]}
        lines.append(
            f"| {audit['name']} | {counts['0-49']:,} | {counts['50-75']:,} | "
            f"{counts['76-94']:,} | {counts['95-100']:,} |"
        )

    output_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Mythic weapon price-model research audit outputs.")
    parser.add_argument(
        "--archive-root",
        default="archives/supabase/listings",
        help="Directory containing monthly listing archive folders.",
    )
    parser.add_argument(
        "--output-dir",
        default="scripts/price-models/data/mythic-weapon-research",
        help="Generated audit output directory.",
    )
    args = parser.parse_args()

    archive_root = Path(args.archive_root)
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    paths, df = read_archive_files(archive_root)
    frozen_parquet = output_dir / "target_cohort.parquet"
    audit_json = output_dir / "audit.json"
    audit_markdown = output_dir / "audit.md"
    metadata_path = output_dir / "metadata.json"

    df.write_parquet(frozen_parquet)
    audits = item_audit_rows(df)
    metadata = {
        "generated_at": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
        "target_names": TARGET_NAMES,
        "archive_files": [str(path) for path in paths],
        "frozen_parquet": str(frozen_parquet),
        "row_count": df.height,
        "min_timestamp": str(df["timestamp"].min()),
        "max_timestamp": str(df["timestamp"].max()),
    }

    metadata_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    audit_json.write_text(json.dumps({"metadata": metadata, "items": audits}, indent=2), encoding="utf-8")
    write_markdown(audit_markdown, metadata, audits)

    print(
        json.dumps(
            {
                "frozen_parquet": str(frozen_parquet),
                "audit_json": str(audit_json),
                "audit_markdown": str(audit_markdown),
                "row_count": df.height,
                "items": len(audits),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
