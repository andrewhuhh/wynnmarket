#!/usr/bin/env python3
import argparse
import os
import re
from datetime import datetime, timezone

import psycopg2


def require_db_url() -> str:
    value = os.environ.get("SUPABASE_DB_URL")
    if not value:
        raise SystemExit("SUPABASE_DB_URL is required")
    return value


def strip_transaction(sql: str) -> str:
    sql = re.sub(r"(?im)^\s*BEGIN;\s*$", "", sql)
    sql = re.sub(r"(?im)^\s*COMMIT;\s*$", "", sql)
    return sql.strip()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sql", default="scripts/price-models/data/price_model_data.sql")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    snapshot_id = datetime.now(timezone.utc)
    with open(args.sql, encoding="utf-8") as f:
        replacement_sql = strip_transaction(f.read())

    archive_sql = """
        INSERT INTO item_price_models_archive (
          snapshot_id, name, tier_key, model_tier, intercept, stat_weights,
          overall_roll_slope, overall_roll_intercept, reroll_coeff,
          shiny_premium, base_price_p25, base_price_median,
          unid_base_price, unid_discount_ratio, r_squared, sample_size,
          residual_std, category_key, updated_at, stat_weights_sq
        )
        SELECT
          %(snapshot_id)s, name, tier_key, model_tier, intercept, stat_weights,
          overall_roll_slope, overall_roll_intercept, reroll_coeff,
          shiny_premium, base_price_p25, base_price_median,
          unid_base_price, unid_discount_ratio, r_squared, sample_size,
          residual_std, category_key, updated_at, stat_weights_sq
        FROM item_price_models;

        INSERT INTO commodity_price_models_archive (
          snapshot_id, name, tier_key, p25_price, median_price, p75_price,
          mean_price, min_price, supply_count, sample_size, updated_at
        )
        SELECT
          %(snapshot_id)s, name, tier_key, p25_price, median_price, p75_price,
          mean_price, min_price, supply_count, sample_size, updated_at
        FROM commodity_price_models;
    """

    verify_sql = """
        SELECT
          (SELECT count(*) FROM item_price_models) AS item_count,
          (SELECT count(*) FROM commodity_price_models) AS commodity_count,
          (SELECT count(*) FROM item_price_models_archive WHERE snapshot_id = %(snapshot_id)s) AS archived_item_count,
          (SELECT count(*) FROM commodity_price_models_archive WHERE snapshot_id = %(snapshot_id)s) AS archived_commodity_count
    """

    if args.dry_run:
        print(f"Would archive current models with snapshot_id={snapshot_id.isoformat()}")
        print(f"Would execute replacement SQL from {args.sql}")
        return

    conn = psycopg2.connect(require_db_url())
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(archive_sql, {"snapshot_id": snapshot_id})
                cur.execute(replacement_sql)
                cur.execute(verify_sql, {"snapshot_id": snapshot_id})
                result = cur.fetchone()
        item_count, commodity_count, archived_item_count, archived_commodity_count = result
        print(f"snapshot_id={snapshot_id.isoformat()}")
        print(f"item_price_models={item_count}")
        print(f"commodity_price_models={commodity_count}")
        print(f"archived item rows={archived_item_count}")
        print(f"archived commodity rows={archived_commodity_count}")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
