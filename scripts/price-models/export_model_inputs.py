#!/usr/bin/env python3
import argparse
import json
import os

import pyarrow as pa
import polars as pl
import psycopg2


LISTING_COLUMNS = [
    "name",
    "tier",
    "listing_price",
    "amount",
    "timestamp",
    "overall_roll",
    "reroll_count",
    "shiny_stat",
    "unidentified",
    "stat_rolls",
]

LISTING_SCHEMA = pa.schema(
    [
        ("name", pa.string()),
        ("tier", pa.int32()),
        ("listing_price", pa.int64()),
        ("amount", pa.int32()),
        ("timestamp", pa.timestamp("us", tz="UTC")),
        ("overall_roll", pa.float64()),
        ("reroll_count", pa.float64()),
        ("shiny_stat", pa.string()),
        ("unidentified", pa.bool_()),
        ("stat_rolls", pa.string()),
    ]
)


def require_db_url() -> str:
    value = os.environ.get("SUPABASE_DB_URL")
    if not value:
        raise SystemExit("SUPABASE_DB_URL is required")
    return value


def export_categories(conn, output_path: str) -> None:
    query = """
        SELECT
          name || '|' || COALESCE(tier, -1) AS key,
          COALESCE(rarity, 'Unknown') || '::' || COALESCE(UPPER(type), 'Unknown') AS value
        FROM items
    """
    with conn.cursor() as cur:
        cur.execute(query)
        lookup = {key: value for key, value in cur.fetchall()}

    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(lookup, f, separators=(",", ":"))
    print(f"Wrote {len(lookup):,} item categories to {output_path}")


def export_listings(conn, output_path: str, csv_path: str) -> None:
    query = """
        COPY (
        SELECT
          name,
          tier,
          listing_price,
          amount,
          timestamp,
          overall_roll::double precision AS overall_roll,
          reroll_count::double precision AS reroll_count,
          shiny_stat,
          unidentified,
          CASE WHEN stat_rolls IS NULL THEN NULL ELSE stat_rolls::text END AS stat_rolls
        FROM listings
        WHERE listing_price > 0
        ORDER BY id
        ) TO STDOUT WITH (FORMAT CSV, HEADER TRUE)
    """
    print(f"Copying listings to {csv_path}")
    with conn.cursor() as cur, open(csv_path, "w", encoding="utf-8", newline="") as f:
        cur.execute("SET statement_timeout = 0")
        cur.copy_expert(query, f)

    print(f"Converting {csv_path} to {output_path}")
    schema_overrides = {
        "name": pl.Utf8,
        "tier": pl.Int32,
        "listing_price": pl.Int64,
        "amount": pl.Int32,
        "timestamp": pl.Datetime,
        "overall_roll": pl.Float64,
        "reroll_count": pl.Float64,
        "shiny_stat": pl.Utf8,
        "unidentified": pl.Utf8,
        "stat_rolls": pl.Utf8,
    }
    (
        pl.scan_csv(csv_path, schema_overrides=schema_overrides, try_parse_dates=True)
        .with_columns((pl.col("unidentified") == "t").alias("unidentified"))
        .sink_parquet(output_path)
    )
    row_count = pl.scan_parquet(output_path).select(pl.len()).collect().item()
    print(f"Wrote {row_count:,} listings to {output_path}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", default="scripts/price-models/data")
    args = parser.parse_args()

    os.makedirs(args.output_dir, exist_ok=True)
    listings_path = os.path.join(args.output_dir, "listings.parquet")
    listings_csv_path = os.path.join(args.output_dir, "listings.csv")
    categories_path = os.path.join(args.output_dir, "items_categories.json")

    conn = psycopg2.connect(require_db_url())
    try:
        export_categories(conn, categories_path)
        export_listings(conn, listings_path, listings_csv_path)
    finally:
        conn.close()


if __name__ == "__main__":
    main()
