#!/usr/bin/env python3
"""
Run a repeatable price-model recalculation regimen from local parquet archives.

Outputs:
- frozen listings parquet used for fitting
- production replacement SQL from compute_models_offline.py
- JSON model handoff files
- structured run/item diagnostics JSON + loadable SQL
- concise Markdown summary
"""
import argparse
import json
import math
import os
import subprocess
import sys
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import polars as pl


PIPELINE_VERSION = "price-model-regimen/v1"
DEFAULT_ROLL_PROMOTION_NAMES = [
    "Bloodbath",
    "Guardian",
]
ROLL_BUCKETS = [
    ("0-49", 0.0, 49.0),
    ("50-75", 50.0, 75.0),
    ("76-94", 76.0, 94.0),
    ("95-100", 95.0, 100.0),
]


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def json_default(value: object) -> object:
    if isinstance(value, datetime):
        return value.isoformat()
    raise TypeError(f"Object of type {type(value).__name__} is not JSON serializable")


def sql_literal(value: object) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, (int, float)):
        if isinstance(value, float) and not math.isfinite(value):
            return "NULL"
        return str(value)
    text = str(value).replace("'", "''")
    return f"'{text}'"


def sql_jsonb(value: object) -> str:
    return sql_literal(json.dumps(value, default=json_default, separators=(",", ":"))) + "::jsonb"


def sql_text_array(values: list[str]) -> str:
    if not values:
        return "'{}'::text[]"
    escaped = ",".join('"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"' for value in values)
    return sql_literal("{" + escaped + "}") + "::text[]"


def sql_model_jsonb(value: object) -> str:
    if value is None:
        return "NULL"
    return sql_jsonb(value)


def iqr_filter(prices: np.ndarray) -> np.ndarray:
    prices = prices[np.isfinite(prices) & (prices > 0)]
    if len(prices) < 4:
        return prices
    logs = np.log(prices)
    q1, q3 = np.percentile(logs, [25, 75])
    iqr = q3 - q1
    if iqr <= 0:
        return prices
    lo = q1 - 1.5 * iqr
    hi = q3 + 1.5 * iqr
    return prices[(logs >= lo) & (logs <= hi)]


def percentile(values: np.ndarray, pct: float) -> float | None:
    values = values[np.isfinite(values) & (values > 0)]
    if len(values) == 0:
        return None
    return float(np.percentile(values, pct))


def load_target_names(args: argparse.Namespace) -> list[str] | None:
    names = list(args.name or [])
    if args.names_file:
        path = Path(args.names_file)
        for line in path.read_text(encoding="utf-8").splitlines():
            stripped = line.strip()
            if stripped and not stripped.startswith("#"):
                names.append(stripped)
    if not names:
        return None
    return sorted(set(names))


def archive_paths(root: Path) -> list[Path]:
    paths = sorted(root.glob("2026-*/listings_*.parquet"))
    if not paths:
        raise SystemExit(f"No archive parquet files found under {root}")
    return paths


def freeze_input(archive_root: Path, output_path: Path, target_names: list[str] | None) -> dict:
    paths = archive_paths(archive_root)
    scan = pl.scan_parquet([str(path) for path in paths])
    if target_names:
        scan = scan.filter(pl.col("name").is_in(target_names))
    df = (
        scan.with_columns(
            [
                pl.col("listing_price").cast(pl.Float64, strict=False),
                pl.col("overall_roll").cast(pl.Float64, strict=False),
                pl.col("timestamp").cast(pl.Datetime(time_zone="UTC"), strict=False),
                pl.col("tier").cast(pl.Int32, strict=False),
                pl.col("amount").cast(pl.Int32, strict=False),
                pl.col("stat_rolls").cast(pl.Utf8, strict=False),
                pl.col("unidentified").cast(pl.Utf8, strict=False),
            ]
        )
        .filter((pl.col("listing_price") > 0) & pl.col("timestamp").is_not_null())
        .collect(engine="streaming")
    )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    df.write_parquet(output_path)

    min_ts = df["timestamp"].min()
    max_ts = df["timestamp"].max()
    return {
        "archive_root": str(archive_root),
        "archive_files": [str(path) for path in paths],
        "target_names": target_names,
        "frozen_parquet": str(output_path),
        "row_count": df.height,
        "min_timestamp": min_ts.isoformat() if min_ts else None,
        "max_timestamp": max_ts.isoformat() if max_ts else None,
    }


def run_compute(args: argparse.Namespace, frozen_parquet: Path, output_dir: Path) -> dict:
    model_json_dir = output_dir / "model-json"
    model_sql = output_dir / "price_model_data.sql"
    command = [
        sys.executable,
        "scripts/price-models/compute_models_offline.py",
        "--parquet",
        str(frozen_parquet),
        "--categories",
        args.categories,
        "--output",
        str(model_sql),
        "--json-output-dir",
        str(model_json_dir),
        "--threshold",
        str(args.threshold),
        "--time-half-life-days",
        str(args.time_half_life_days),
        "--collapse-low-r2",
        str(args.collapse_low_r2),
    ]
    if args.no_blend_shrink:
        command.append("--no-blend-shrink")
    if args.no_tier1_quadratic:
        command.append("--no-tier1-quadratic")

    started = time.monotonic()
    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"
    result = subprocess.run(
        command,
        cwd=Path.cwd(),
        text=True,
        capture_output=True,
        check=False,
        env=env,
    )
    duration_ms = int((time.monotonic() - started) * 1000)
    (output_dir / "compute_stdout.log").write_text(result.stdout, encoding="utf-8")
    (output_dir / "compute_stderr.log").write_text(result.stderr, encoding="utf-8")
    if result.returncode != 0:
        raise SystemExit(
            f"compute_models_offline.py failed with exit code {result.returncode}. "
            f"See {output_dir / 'compute_stderr.log'}"
        )

    metadata_path = model_json_dir / "metadata.json"
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    metadata["duration_ms"] = duration_ms
    metadata["model_sql"] = str(model_sql)
    metadata["model_json_dir"] = str(model_json_dir)
    return metadata


def count_bucket_expr(label: str, low: float, high: float) -> pl.Expr:
    return (
        ((pl.col("overall_roll") >= low) & (pl.col("overall_roll") <= high))
        .sum()
        .cast(pl.Int64)
        .alias(f"bucket_{label}")
    )


def build_data_stats(parquet_path: Path, recent_days: int) -> tuple[dict[tuple[str, int], dict], dict]:
    df = pl.read_parquet(parquet_path).with_columns(
        [
            pl.col("listing_price").cast(pl.Float64, strict=False),
            pl.col("overall_roll").cast(pl.Float64, strict=False),
            pl.col("timestamp").cast(pl.Datetime(time_zone="UTC"), strict=False),
            pl.col("tier").cast(pl.Int32, strict=False).fill_null(-1).alias("tier_key"),
            pl.col("stat_rolls").cast(pl.Utf8, strict=False),
        ]
    )
    max_ts = df["timestamp"].max()
    recent_cutoff = max_ts - timedelta(days=recent_days)

    stat_expr = (
        pl.col("stat_rolls").is_not_null()
        & (pl.col("stat_rolls") != "")
        & (pl.col("stat_rolls") != "[]")
        & (pl.col("stat_rolls") != "null")
    )
    grouped = df.group_by(["name", "tier_key"]).agg(
        [
            pl.len().alias("priced_rows"),
            stat_expr.sum().cast(pl.Int64).alias("stat_roll_rows"),
            pl.col("overall_roll").is_not_null().sum().cast(pl.Int64).alias("overall_roll_rows"),
            (pl.col("timestamp") >= recent_cutoff).sum().cast(pl.Int64).alias("recent_rows"),
            pl.col("listing_price").quantile(0.05).alias("price_p5"),
            pl.col("listing_price").quantile(0.25).alias("price_p25"),
            pl.col("listing_price").median().alias("price_p50"),
            pl.col("listing_price").quantile(0.75).alias("price_p75"),
            pl.col("listing_price").quantile(0.95).alias("price_p95"),
            pl.col("timestamp").min().alias("min_timestamp"),
            pl.col("timestamp").max().alias("max_timestamp"),
            *[count_bucket_expr(label, low, high) for label, low, high in ROLL_BUCKETS],
        ]
    )

    recent = (
        df.filter(pl.col("timestamp") >= recent_cutoff)
        .group_by(["name", "tier_key"])
        .agg(pl.col("listing_price").median().alias("recent_median"))
    )
    prior = (
        df.filter(pl.col("timestamp") < recent_cutoff)
        .group_by(["name", "tier_key"])
        .agg(pl.col("listing_price").median().alias("prior_median"))
    )
    grouped = grouped.join(recent, on=["name", "tier_key"], how="left").join(
        prior, on=["name", "tier_key"], how="left"
    )

    stats: dict[tuple[str, int], dict] = {}
    for row in grouped.to_dicts():
        key = (row["name"], int(row["tier_key"]))
        stats[key] = row

    dataset = {
        "row_count": df.height,
        "item_count": len(stats),
        "min_timestamp": df["timestamp"].min().isoformat(),
        "max_timestamp": max_ts.isoformat(),
        "recent_days": recent_days,
        "recent_cutoff": recent_cutoff.isoformat(),
    }
    return stats, dataset


def summarize_errors(predicted: np.ndarray, actual: np.ndarray) -> dict | None:
    mask = np.isfinite(predicted) & np.isfinite(actual) & (predicted > 0) & (actual > 0)
    if not np.any(mask):
        return None
    predicted = predicted[mask]
    actual = actual[mask]
    abs_pct = np.abs(predicted - actual) / actual
    ratios = predicted / actual
    return {
        "n": int(len(abs_pct)),
        "mdape": float(np.median(abs_pct)),
        "mape": float(np.mean(abs_pct)),
        "median_pred_over_actual": float(np.median(ratios)),
        "within_50pct": float(np.mean(abs_pct <= 0.50)),
    }


def fit_overall_linear(rolls: np.ndarray, prices: np.ndarray) -> tuple[float, float] | None:
    mask = np.isfinite(rolls) & np.isfinite(prices) & (prices > 0)
    if int(np.sum(mask)) < 10:
        return None
    x = rolls[mask]
    y = np.log(prices[mask])
    if len(np.unique(x)) < 2:
        return None
    try:
        slope, intercept = np.polyfit(x, y, 1)
    except np.linalg.LinAlgError:
        return None
    if not np.isfinite(slope) or not np.isfinite(intercept):
        return None
    if slope < 0:
        slope = 0.0
        intercept = float(np.mean(y))
    return float(slope), float(intercept)


def evaluate_roll_candidate(parquet_path: Path, holdout_days: list[int]) -> dict[tuple[str, int], dict]:
    df = pl.read_parquet(parquet_path).with_columns(
        [
            pl.col("listing_price").cast(pl.Float64, strict=False),
            pl.col("overall_roll").cast(pl.Float64, strict=False),
            pl.col("timestamp").cast(pl.Datetime(time_zone="UTC"), strict=False),
            pl.col("tier").cast(pl.Int32, strict=False).fill_null(-1).alias("tier_key"),
        ]
    )
    max_ts = df["timestamp"].max()
    metrics: dict[tuple[str, int], dict] = {}

    for group_key, group in df.group_by(["name", "tier_key"], maintain_order=True):
        name, tier_key = group_key
        key = (name, int(tier_key))
        item_metrics = {"holdouts": {}, "best_relative_mdape_improvement": None}
        timestamps = group["timestamp"].to_numpy()
        prices = group["listing_price"].to_numpy()
        rolls = group["overall_roll"].to_numpy()
        full_fit = fit_overall_linear(rolls, prices)
        if full_fit is not None:
            slope, intercept = full_fit
            item_metrics["overall_fit"] = {
                "slope": slope,
                "intercept": intercept,
            }

        best_improvement = None
        for days in holdout_days:
            cutoff = max_ts - timedelta(days=days)
            cutoff_np = np.datetime64(cutoff.replace(tzinfo=None))
            train_mask = timestamps < cutoff_np
            test_mask = timestamps >= cutoff_np
            if int(np.sum(test_mask)) < 5 or int(np.sum(train_mask)) < 10:
                continue

            train_prices = prices[train_mask]
            filtered_train_prices = iqr_filter(train_prices)
            median_pred = percentile(filtered_train_prices, 50)
            linear_fit = fit_overall_linear(rolls[train_mask], train_prices)
            if median_pred is None or linear_fit is None:
                continue

            actual = prices[test_mask]
            test_rolls = rolls[test_mask]
            median_predictions = np.full_like(actual, fill_value=median_pred, dtype=float)
            slope, intercept = linear_fit
            roll_predictions = np.exp(intercept + slope * test_rolls)
            missing_roll_mask = ~np.isfinite(test_rolls)
            roll_predictions[missing_roll_mask] = median_pred

            median_summary = summarize_errors(median_predictions, actual)
            roll_summary = summarize_errors(roll_predictions, actual)
            if not median_summary or not roll_summary:
                continue

            improvement = (
                (median_summary["mdape"] - roll_summary["mdape"]) / median_summary["mdape"]
                if median_summary["mdape"] > 0
                else None
            )
            item_metrics["holdouts"][str(days)] = {
                "item_median": median_summary,
                "overall_linear": roll_summary,
                "relative_mdape_improvement": improvement,
                "slope": slope,
            }
            if improvement is not None:
                best_improvement = improvement if best_improvement is None else max(best_improvement, improvement)

        item_metrics["best_relative_mdape_improvement"] = best_improvement
        metrics[key] = item_metrics

    return metrics


def confidence_label(model: dict, stats: dict) -> str:
    sample_size = int(model.get("sample_size") or 0)
    r2 = model.get("r_squared")
    recent_rows = int(stats.get("recent_rows") or 0)
    if sample_size >= 300 and recent_rows >= 50 and r2 is not None and r2 >= 0.30:
        return "high"
    if sample_size >= 150 and recent_rows >= 25 and (r2 is None or r2 >= 0.05):
        return "medium"
    if sample_size >= 50:
        return "low"
    return "limited"


def classify_model(model: dict) -> str:
    if model.get("model_tier") == 1:
        return "stat_model"
    if model.get("overall_roll_slope") is not None and model.get("overall_roll_intercept") is not None:
        return "roll_model"
    return "price_baseline"


def failure_modes(model: dict, stats: dict) -> list[str]:
    modes: list[str] = []
    sample_size = int(model.get("sample_size") or 0)
    stat_rows = int(stats.get("stat_roll_rows") or 0)
    roll_rows = int(stats.get("overall_roll_rows") or 0)
    recent_rows = int(stats.get("recent_rows") or 0)
    p5 = stats.get("price_p5")
    p95 = stats.get("price_p95")
    bucket_95 = int(stats.get("bucket_95-100") or 0)
    r2 = model.get("r_squared")
    recent_median = stats.get("recent_median")
    prior_median = stats.get("prior_median")

    if sample_size < 50:
        modes.append("SPARSE_SAMPLE")
    if recent_rows < 10:
        modes.append("LOW_RECENT_COVERAGE")
    if stat_rows < 150:
        modes.append("LOW_STAT_ROLL_COVERAGE")
    if roll_rows < 50:
        modes.append("LOW_OVERALL_ROLL_COVERAGE")
    if bucket_95 < 5:
        modes.append("NO_HIGH_ROLL_COVERAGE")
    if p5 and p95 and p5 > 0 and (p95 / p5) >= 10:
        modes.append("WIDE_PRICE_SPREAD")
    if r2 is not None and r2 < 0.05 and model.get("model_tier") in (1, 2):
        modes.append("LOW_R2")
    if recent_median and prior_median and prior_median > 0:
        ratio = recent_median / prior_median
        if ratio >= 1.75 or ratio <= 0.57:
            modes.append("RECENT_PRICE_DRIFT")
    return modes


def roll_candidate_wins(candidate_metrics: dict) -> bool:
    wins = 0
    usable = 0
    for result in candidate_metrics.get("holdouts", {}).values():
        improvement = result.get("relative_mdape_improvement")
        n = result.get("overall_linear", {}).get("n", 0)
        if improvement is None or n < 20:
            continue
        usable += 1
        if improvement >= 0.05:
            wins += 1
    return usable > 0 and wins >= max(1, math.ceil(usable / 2))


def should_promote_roll_candidate(row: dict, candidate_metrics: dict, allowed_names: set[str]) -> bool:
    if row["name"] not in allowed_names:
        return False
    if row.get("model_tier") != 3:
        return False
    if not roll_candidate_wins(candidate_metrics):
        return False
    overall_fit = candidate_metrics.get("overall_fit")
    return (
        isinstance(overall_fit, dict)
        and overall_fit.get("slope") is not None
        and overall_fit.get("intercept") is not None
    )


def apply_roll_promotions(
    model_json_dir: Path,
    candidate_metrics: dict[tuple[str, int], dict],
    allowed_names: set[str],
) -> dict:
    item_models_path = model_json_dir / "item_price_models.json"
    item_models = json.loads(item_models_path.read_text(encoding="utf-8"))
    promoted = []
    for row in item_models:
        key = (row["name"], int(row.get("tier_key") or -1))
        metrics = candidate_metrics.get(key, {})
        if not should_promote_roll_candidate(row, metrics, allowed_names):
            continue
        overall_fit = metrics["overall_fit"]
        row["model_tier"] = 2
        row["overall_roll_slope"] = float(overall_fit["slope"])
        row["overall_roll_intercept"] = float(overall_fit["intercept"])
        row["stat_weights"] = None
        row["stat_weights_sq"] = None
        row["intercept"] = None
        row["reroll_coeff"] = None
        row["shiny_premium"] = None
        promoted.append({
            "name": row["name"],
            "tier_key": row.get("tier_key", -1),
            "slope": row["overall_roll_slope"],
            "intercept": row["overall_roll_intercept"],
            "best_relative_mdape_improvement": metrics.get("best_relative_mdape_improvement"),
        })

    item_models_path.write_text(json.dumps(item_models, separators=(",", ":")), encoding="utf-8")
    return {"count": len(promoted), "items": promoted}


def refresh_model_distribution(model_json_dir: Path, metadata: dict, promotion_result: dict) -> dict:
    item_models = json.loads((model_json_dir / "item_price_models.json").read_text(encoding="utf-8"))
    commodity_models = json.loads((model_json_dir / "commodity_price_models.json").read_text(encoding="utf-8"))
    distribution = {
        "tier1": sum(1 for row in item_models if row.get("model_tier") == 1),
        "tier2": sum(1 for row in item_models if row.get("model_tier") == 2),
        "tier3": sum(1 for row in item_models if row.get("model_tier") == 3),
        "commodity": len(commodity_models),
    }
    metadata["item_model_count"] = len(item_models)
    metadata["commodity_model_count"] = len(commodity_models)
    metadata["distribution"] = distribution
    metadata.setdefault("postprocess", {})
    metadata["postprocess"]["roll_promotions"] = promotion_result
    (model_json_dir / "metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return metadata


def write_model_sql(model_json_dir: Path, output_path: Path, generated_at: str) -> None:
    item_models = json.loads((model_json_dir / "item_price_models.json").read_text(encoding="utf-8"))
    commodity_models = json.loads((model_json_dir / "commodity_price_models.json").read_text(encoding="utf-8"))
    distribution = {
        "tier1": sum(1 for row in item_models if row.get("model_tier") == 1),
        "tier2": sum(1 for row in item_models if row.get("model_tier") == 2),
        "tier3": sum(1 for row in item_models if row.get("model_tier") == 3),
        "commodity": len(commodity_models),
    }

    with output_path.open("w", encoding="utf-8") as f:
        f.write("-- Generated by Wynnventory price model regimen\n")
        f.write(f"-- Generated at: {generated_at}\n")
        f.write(
            f"-- Distribution: Tier1={distribution['tier1']}, Tier2={distribution['tier2']}, "
            f"Tier3={distribution['tier3']}, Commodity={distribution['commodity']}\n\n"
        )
        f.write("BEGIN;\n\n")
        f.write("TRUNCATE TABLE item_price_models, commodity_price_models;\n\n")

        batch_size = 50
        for i in range(0, len(item_models), batch_size):
            batch = item_models[i : i + batch_size]
            f.write(
                "INSERT INTO item_price_models (name, tier_key, model_tier, intercept, stat_weights, "
                "stat_weights_sq, overall_roll_slope, overall_roll_intercept, reroll_coeff, shiny_premium, "
                "base_price_p25, base_price_median, unid_base_price, unid_discount_ratio, r_squared, "
                "sample_size, residual_std, category_key, updated_at) VALUES\n"
            )
            values = []
            for row in batch:
                values.append(
                    "("
                    + ", ".join(
                        [
                            sql_literal(row.get("name")),
                            sql_literal(row.get("tier_key")),
                            sql_literal(row.get("model_tier")),
                            sql_literal(row.get("intercept")),
                            sql_model_jsonb(row.get("stat_weights")),
                            sql_model_jsonb(row.get("stat_weights_sq")),
                            sql_literal(row.get("overall_roll_slope")),
                            sql_literal(row.get("overall_roll_intercept")),
                            sql_literal(row.get("reroll_coeff")),
                            sql_literal(row.get("shiny_premium")),
                            sql_literal(row.get("base_price_p25")),
                            sql_literal(row.get("base_price_median")),
                            sql_literal(row.get("unid_base_price")),
                            sql_literal(row.get("unid_discount_ratio")),
                            sql_literal(row.get("r_squared")),
                            sql_literal(row.get("sample_size")),
                            sql_literal(row.get("residual_std")),
                            sql_literal(row.get("category_key")),
                            sql_literal(generated_at),
                        ]
                    )
                    + ")"
                )
            f.write(",\n".join(values) + ";\n\n")

        for i in range(0, len(commodity_models), batch_size):
            batch = commodity_models[i : i + batch_size]
            f.write(
                "INSERT INTO commodity_price_models (name, tier_key, p25_price, median_price, p75_price, "
                "mean_price, min_price, supply_count, sample_size, updated_at) VALUES\n"
            )
            values = []
            for row in batch:
                values.append(
                    "("
                    + ", ".join(
                        [
                            sql_literal(row.get("name")),
                            sql_literal(row.get("tier_key")),
                            sql_literal(row.get("p25_price")),
                            sql_literal(row.get("median_price")),
                            sql_literal(row.get("p75_price")),
                            sql_literal(row.get("mean_price")),
                            sql_literal(row.get("min_price")),
                            sql_literal(row.get("supply_count")),
                            sql_literal(row.get("sample_size")),
                            sql_literal(generated_at),
                        ]
                    )
                    + ")"
                )
            f.write(",\n".join(values) + ";\n\n")

        f.write("COMMIT;\n")


def recommended_action(model_type: str, modes: list[str], candidate_metrics: dict) -> str:
    if model_type == "price_baseline" and roll_candidate_wins(candidate_metrics):
        return "promote_candidate"
    if "SPARSE_SAMPLE" in modes or "LOW_RECENT_COVERAGE" in modes:
        return "needs_more_data"
    if model_type == "stat_model" and ("LOW_R2" in modes or "LOW_STAT_ROLL_COVERAGE" in modes):
        return "demote_to_baseline"
    if "RECENT_PRICE_DRIFT" in modes or "WIDE_PRICE_SPREAD" in modes:
        return "investigate"
    return "keep"


def human_summary(model_type: str, modes: list[str], model: dict, stats: dict, candidate_metrics: dict) -> str:
    name = model["name"]
    sample_size = int(model.get("sample_size") or 0)
    recent_rows = int(stats.get("recent_rows") or 0)
    if model_type == "stat_model":
        lead = "Stat model retained"
    elif model_type == "roll_model":
        lead = "Roll model retained"
    else:
        lead = "Price baseline retained"
    if model_type == "price_baseline" and roll_candidate_wins(candidate_metrics):
        return (
            f"{lead} for {name} with n={sample_size}, recent={recent_rows}; "
            "overall-roll candidate beats median on recent holdouts."
        )
    if modes:
        return f"{lead} for {name} with n={sample_size}, recent={recent_rows}; flags: {', '.join(modes)}."
    return f"{lead} for {name} with n={sample_size}, recent={recent_rows}; no major data-quality flags."


def build_item_diagnostics(
    model_json_dir: Path,
    data_stats: dict[tuple[str, int], dict],
    candidate_metrics: dict[tuple[str, int], dict],
) -> list[dict]:
    item_models = json.loads((model_json_dir / "item_price_models.json").read_text(encoding="utf-8"))
    diagnostics = []
    for model in item_models:
        key = (model["name"], int(model.get("tier_key") or -1))
        stats = data_stats.get(key, {})
        model_type = classify_model(model)
        modes = failure_modes(model, stats)
        item_candidate_metrics = candidate_metrics.get(key, {})
        p5 = stats.get("price_p5")
        p95 = stats.get("price_p95")
        recent_median = stats.get("recent_median")
        prior_median = stats.get("prior_median")
        drift_ratio = (
            float(recent_median / prior_median)
            if recent_median is not None and prior_median not in (None, 0)
            else None
        )
        diagnostic = {
            "name": model["name"],
            "tier_key": int(model.get("tier_key") or -1),
            "model_tier": model.get("model_tier"),
            "recommended_model_type": model_type,
            "recommended_action": recommended_action(model_type, modes, item_candidate_metrics),
            "sample_size": int(model.get("sample_size") or 0),
            "stat_roll_rows": int(stats.get("stat_roll_rows") or 0),
            "overall_roll_rows": int(stats.get("overall_roll_rows") or 0),
            "recent_rows": int(stats.get("recent_rows") or 0),
            "roll_bucket_counts": {
                label: int(stats.get(f"bucket_{label}") or 0)
                for label, _, _ in ROLL_BUCKETS
            },
            "price_spread": {
                "p5": p5,
                "p25": stats.get("price_p25"),
                "p50": stats.get("price_p50"),
                "p75": stats.get("price_p75"),
                "p95": p95,
                "p95_p5_ratio": float(p95 / p5) if p5 and p95 and p5 > 0 else None,
            },
            "freshness_metrics": {
                "recent_rows": int(stats.get("recent_rows") or 0),
                "recent_median": recent_median,
                "prior_median": prior_median,
                "recent_prior_median_ratio": drift_ratio,
            },
            "baseline_metrics": {
                "r_squared": model.get("r_squared"),
                "residual_std": model.get("residual_std"),
                "base_price_p25": model.get("base_price_p25"),
                "base_price_median": model.get("base_price_median"),
            },
            "candidate_metrics": item_candidate_metrics,
            "failure_modes": modes,
            "confidence_label": confidence_label(model, stats),
        }
        diagnostic["human_summary"] = human_summary(model_type, modes, model, stats, item_candidate_metrics)
        diagnostic["recommended_action"] = recommended_action(model_type, modes, item_candidate_metrics)
        diagnostics.append(diagnostic)
    return diagnostics


def summarize_run(diagnostics: list[dict], model_metadata: dict, dataset: dict) -> dict:
    by_type: dict[str, int] = {}
    by_action: dict[str, int] = {}
    by_failure: dict[str, int] = {}
    by_confidence: dict[str, int] = {}
    for row in diagnostics:
        by_type[row["recommended_model_type"]] = by_type.get(row["recommended_model_type"], 0) + 1
        by_action[row["recommended_action"]] = by_action.get(row["recommended_action"], 0) + 1
        by_confidence[row["confidence_label"]] = by_confidence.get(row["confidence_label"], 0) + 1
        for mode in row["failure_modes"]:
            by_failure[mode] = by_failure.get(mode, 0) + 1
    return {
        "dataset": dataset,
        "model_counts": model_metadata.get("distribution", {}),
        "recommended_model_types": by_type,
        "recommended_actions": by_action,
        "failure_modes": dict(sorted(by_failure.items())),
        "confidence_labels": by_confidence,
    }


def write_diagnostics_sql(path: Path, run: dict, diagnostics: list[dict]) -> None:
    lines = [
        "-- Generated by run_price_model_regimen.py",
        "BEGIN;",
        "",
        "INSERT INTO public.price_model_runs (",
        "  id, status, started_at, finished_at, duration_ms, pipeline_version, source_kind,",
        "  archive_range_start, archive_range_end, input_manifest, model_policy,",
        "  summary_metrics, recommendation, notes",
        ") VALUES (",
        "  {id}, {status}, {started}, {finished}, {duration}, {version}, {source},",
        "  {range_start}, {range_end}, {input_manifest}, {model_policy},",
        "  {summary_metrics}, {recommendation}, {notes}",
        ");",
        "",
    ]
    values = {
        "id": sql_literal(run["id"]),
        "status": sql_literal(run["status"]),
        "started": sql_literal(run["started_at"]),
        "finished": sql_literal(run["finished_at"]),
        "duration": sql_literal(run["duration_ms"]),
        "version": sql_literal(run["pipeline_version"]),
        "source": sql_literal(run["source_kind"]),
        "range_start": sql_literal(run["archive_range_start"]),
        "range_end": sql_literal(run["archive_range_end"]),
        "input_manifest": sql_jsonb(run["input_manifest"]),
        "model_policy": sql_jsonb(run["model_policy"]),
        "summary_metrics": sql_jsonb(run["summary_metrics"]),
        "recommendation": sql_literal(run["recommendation"]),
        "notes": sql_jsonb(run["notes"]),
    }
    rendered = "\n".join(lines).format(**values)
    rows = [rendered]

    batch_size = 100
    for i in range(0, len(diagnostics), batch_size):
        batch = diagnostics[i : i + batch_size]
        rows.append(
            "INSERT INTO public.price_model_item_diagnostics (\n"
            "  run_id, name, tier_key, model_tier, recommended_model_type, recommended_action,\n"
            "  sample_size, stat_roll_rows, overall_roll_rows, recent_rows, roll_bucket_counts,\n"
            "  price_spread, freshness_metrics, baseline_metrics, candidate_metrics,\n"
            "  failure_modes, confidence_label, human_summary\n"
            ") VALUES"
        )
        values_sql = []
        for row in batch:
            values_sql.append(
                "("
                + ", ".join(
                    [
                        sql_literal(run["id"]),
                        sql_literal(row["name"]),
                        sql_literal(row["tier_key"]),
                        sql_literal(row["model_tier"]),
                        sql_literal(row["recommended_model_type"]),
                        sql_literal(row["recommended_action"]),
                        sql_literal(row["sample_size"]),
                        sql_literal(row["stat_roll_rows"]),
                        sql_literal(row["overall_roll_rows"]),
                        sql_literal(row["recent_rows"]),
                        sql_jsonb(row["roll_bucket_counts"]),
                        sql_jsonb(row["price_spread"]),
                        sql_jsonb(row["freshness_metrics"]),
                        sql_jsonb(row["baseline_metrics"]),
                        sql_jsonb(row["candidate_metrics"]),
                        sql_text_array(row["failure_modes"]),
                        sql_literal(row["confidence_label"]),
                        sql_literal(row["human_summary"]),
                    ]
                )
                + ")"
            )
        rows.append(",\n".join(values_sql) + ";\n")

    rows.append("COMMIT;\n")
    path.write_text("\n".join(rows), encoding="utf-8")


def write_markdown(path: Path, run: dict, diagnostics: list[dict]) -> None:
    summary = run["summary_metrics"]
    failure_modes = summary.get("failure_modes", {})
    actions = summary.get("recommended_actions", {})
    model_types = summary.get("recommended_model_types", {})
    lines = [
        "# Price Model Regimen Run",
        "",
        f"- Run id: `{run['id']}`",
        f"- Status: `{run['status']}`",
        f"- Pipeline: `{run['pipeline_version']}`",
        f"- Archive range: `{run['archive_range_start']}` to `{run['archive_range_end']}`",
        f"- Frozen rows: `{summary['dataset']['row_count']:,}`",
        f"- Time half-life days: `{run['model_policy']['time_half_life_days']}`",
        "",
        "## Summary",
        "",
        f"- Model types: `{model_types}`",
        f"- Recommended actions: `{actions}`",
        f"- Failure modes: `{failure_modes}`",
        "",
        "## Highest-Priority Diagnostics",
        "",
        "| Item | Type | Action | Confidence | n | Recent | Flags |",
        "| --- | --- | --- | --- | ---: | ---: | --- |",
    ]
    priority = sorted(
        diagnostics,
        key=lambda row: (
            row["recommended_action"] not in {"investigate", "needs_more_data", "demote_to_baseline"},
            -len(row["failure_modes"]),
            row["name"],
        ),
    )[:40]
    for row in priority:
        lines.append(
            f"| {row['name']} | {row['recommended_model_type']} | {row['recommended_action']} | "
            f"{row['confidence_label']} | {row['sample_size']:,} | {row['recent_rows']:,} | "
            f"{', '.join(row['failure_modes']) or '-'} |"
        )
    path.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--archive-root", default="archives/supabase/listings")
    parser.add_argument("--categories", default="scripts/price-models/data/items_categories.json")
    parser.add_argument("--output-dir", default="scripts/price-models/data/regimen/latest")
    parser.add_argument("--name", action="append", help="Optional item name filter; repeatable")
    parser.add_argument("--names-file", help="Optional newline-delimited item name filter")
    parser.add_argument("--threshold", type=int, default=150)
    parser.add_argument("--time-half-life-days", type=float, default=45.0)
    parser.add_argument("--recent-days", type=int, default=30)
    parser.add_argument("--holdout-days", nargs="+", type=int, default=[7, 14, 30])
    parser.add_argument("--collapse-low-r2", type=float, default=0.05)
    parser.add_argument(
        "--roll-promotion-name",
        action="append",
        default=list(DEFAULT_ROLL_PROMOTION_NAMES),
        help="Allowlisted item name eligible for baseline-to-roll-model promotion. Repeatable.",
    )
    parser.add_argument(
        "--disable-roll-promotions",
        action="store_true",
        help="Disable post-fit promotion of validated baseline rows to item-level roll models.",
    )
    parser.add_argument("--no-blend-shrink", action="store_true")
    parser.add_argument("--no-tier1-quadratic", action="store_true")
    args = parser.parse_args()

    started_at = utc_now()
    run_id = str(uuid.uuid4())
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    target_names = load_target_names(args)

    frozen_parquet = output_dir / "listings.parquet"
    input_manifest = freeze_input(Path(args.archive_root), frozen_parquet, target_names)
    model_metadata = run_compute(args, frozen_parquet, output_dir)
    data_stats, dataset = build_data_stats(frozen_parquet, args.recent_days)
    candidate_metrics = evaluate_roll_candidate(frozen_parquet, args.holdout_days)
    promotion_names = set(args.roll_promotion_name or [])
    promotion_result = {"count": 0, "items": []}
    if not args.disable_roll_promotions:
        promotion_result = apply_roll_promotions(
            Path(model_metadata["model_json_dir"]),
            candidate_metrics,
            promotion_names,
        )
        model_metadata = refresh_model_distribution(
            Path(model_metadata["model_json_dir"]),
            model_metadata,
            promotion_result,
        )
        write_model_sql(
            Path(model_metadata["model_json_dir"]),
            Path(model_metadata["model_sql"]),
            model_metadata["generated_at"],
        )
    diagnostics = build_item_diagnostics(Path(model_metadata["model_json_dir"]), data_stats, candidate_metrics)
    summary_metrics = summarize_run(diagnostics, model_metadata, dataset)

    finished_at = utc_now()
    duration_ms = int((finished_at - started_at).total_seconds() * 1000)
    model_policy = {
        "threshold": args.threshold,
        "time_half_life_days": args.time_half_life_days,
        "recent_days": args.recent_days,
        "holdout_days": args.holdout_days,
        "collapse_low_r2": args.collapse_low_r2,
        "blend_shrink": not args.no_blend_shrink,
        "tier1_quadratic": not args.no_tier1_quadratic,
        "roll_promotions_enabled": not args.disable_roll_promotions,
        "roll_promotion_names": sorted(promotion_names),
    }
    run = {
        "id": run_id,
        "status": "success",
        "started_at": started_at.isoformat(),
        "finished_at": finished_at.isoformat(),
        "duration_ms": duration_ms,
        "pipeline_version": PIPELINE_VERSION,
        "source_kind": "local_parquet_archive",
        "archive_range_start": input_manifest["min_timestamp"],
        "archive_range_end": input_manifest["max_timestamp"],
        "input_manifest": input_manifest,
        "model_policy": model_policy,
        "summary_metrics": summary_metrics,
        "recommendation": (
            "Review diagnostics before loading generated price_model_data.sql; "
            "fresh-data weighting is applied through time_half_life_days."
        ),
        "notes": {
            "roll_promotions": promotion_result,
            "generated_files": {
                "model_sql": model_metadata["model_sql"],
                "diagnostics_sql": str(output_dir / "price_model_diagnostics.sql"),
                "run_json": str(output_dir / "price_model_run.json"),
            }
        },
    }

    (output_dir / "price_model_run.json").write_text(
        json.dumps({"run": run, "item_diagnostics": diagnostics}, indent=2, default=json_default),
        encoding="utf-8",
    )
    write_diagnostics_sql(output_dir / "price_model_diagnostics.sql", run, diagnostics)
    write_markdown(output_dir / "price_model_run.md", run, diagnostics)

    print(
        json.dumps(
            {
                "run_id": run_id,
                "output_dir": str(output_dir),
                "model_sql": model_metadata["model_sql"],
                "diagnostics_sql": str(output_dir / "price_model_diagnostics.sql"),
                "run_json": str(output_dir / "price_model_run.json"),
                "row_count": input_manifest["row_count"],
                "item_diagnostics": len(diagnostics),
                "duration_ms": duration_ms,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
