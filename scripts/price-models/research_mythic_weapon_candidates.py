#!/usr/bin/env python3
"""
Evaluate candidate model families for Mythic weapon price-model research.

The point is not to create production rows. It is to compare market-shaped
candidates against fixed chronological baselines using the same frozen cohort.
"""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import polars as pl
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import HuberRegressor, Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import PolynomialFeatures, StandardScaler

from research_mythic_weapon_baselines import (
    ROLL_BUCKETS,
    format_pct,
    format_ratio,
    iqr_filter,
    percentile,
    price_band,
    roll_bucket,
    signed_error,
    summarize,
)


POINT_MODELS = [
    "item_median",
    "overall_linear",
    "roll_bucket_median",
    "robust_overall_huber",
    "quadratic_overall_ridge",
    "key_stat_summary_ridge",
    "interaction_hist_gradient",
    "range_midpoint",
]


def safe_float(value: object) -> float | None:
    if value is None:
        return None
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    if not np.isfinite(result):
        return None
    return result


def parse_roll_percentages(value: object) -> list[float]:
    if value is None or value == "" or value == "null":
        return []
    try:
        parsed = json.loads(value)
    except (TypeError, json.JSONDecodeError):
        return []
    if not isinstance(parsed, list):
        return []

    rolls = []
    for stat in parsed:
        if not isinstance(stat, dict):
            continue
        roll = safe_float(stat.get("rollPercentage"))
        if roll is None:
            continue
        rolls.append(float(np.clip(roll, 0.0, 100.0)))
    return rolls


def summary_features(row: dict) -> list[float]:
    overall = safe_float(row.get("overall_roll")) or 0.0
    rolls = parse_roll_percentages(row.get("stat_rolls"))
    if not rolls:
        return [overall, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]

    arr = np.array(rolls, dtype=float)
    sorted_arr = np.sort(arr)
    top_two = sorted_arr[-2:] if len(sorted_arr) >= 2 else sorted_arr
    return [
        overall,
        float(np.max(arr)),
        float(np.min(arr)),
        float(np.mean(arr)),
        float(np.mean(top_two)),
        float(np.sum(arr >= 80.0)),
        float(np.sum(arr >= 90.0)),
        float(np.sum(arr >= 95.0)),
    ]


def filtered_prices(rows: list[dict]) -> np.ndarray:
    prices = np.array(
        [
            float(row["listing_price"])
            for row in rows
            if row.get("listing_price") is not None and float(row["listing_price"]) > 0
        ],
        dtype=float,
    )
    return iqr_filter(prices)


def fit_item_model(rows: list[dict]) -> dict:
    prices = filtered_prices(rows)
    item_median = percentile(prices, 50)
    item_p25 = percentile(prices, 25)
    item_p75 = percentile(prices, 75)

    model = {
        "item_median": item_median,
        "item_p25": item_p25,
        "item_p75": item_p75,
        "overall_linear": None,
        "robust_overall_huber": None,
        "quadratic_overall_ridge": None,
        "key_stat_summary_ridge": None,
        "interaction_hist_gradient": None,
        "bucket_medians": {},
        "bucket_ranges": {},
        "n_train": len(rows),
    }

    pairs = [
        (safe_float(row.get("overall_roll")), float(row["listing_price"]))
        for row in rows
        if safe_float(row.get("overall_roll")) is not None
        and row.get("listing_price") is not None
        and float(row["listing_price"]) > 0
    ]
    if len(pairs) >= 10:
        x = np.array([p[0] for p in pairs], dtype=float)
        y = np.log(np.array([p[1] for p in pairs], dtype=float))
        slope, intercept = np.polyfit(x, y, 1)
        if slope < 0:
            slope = 0.0
            intercept = float(np.mean(y))
        model["overall_linear"] = {"slope": float(slope), "intercept": float(intercept)}

    if len(pairs) >= 50:
        x = np.array([[p[0]] for p in pairs], dtype=float)
        y = np.log(np.array([p[1] for p in pairs], dtype=float))
        try:
            huber = make_pipeline(StandardScaler(), HuberRegressor(epsilon=1.35, alpha=0.0001))
            huber.fit(x, y)
            model["robust_overall_huber"] = huber
        except ValueError:
            pass

        try:
            quadratic = make_pipeline(
                PolynomialFeatures(degree=2, include_bias=False),
                StandardScaler(),
                Ridge(alpha=1.0),
            )
            quadratic.fit(x, y)
            model["quadratic_overall_ridge"] = quadratic
        except ValueError:
            pass

    feature_rows = [
        (summary_features(row), float(row["listing_price"]))
        for row in rows
        if row.get("listing_price") is not None
        and float(row["listing_price"]) > 0
        and len(parse_roll_percentages(row.get("stat_rolls"))) > 0
    ]
    if len(feature_rows) >= 50:
        x = np.array([r[0] for r in feature_rows], dtype=float)
        y = np.log(np.array([r[1] for r in feature_rows], dtype=float))
        try:
            ridge = make_pipeline(StandardScaler(), Ridge(alpha=10.0))
            ridge.fit(x, y)
            model["key_stat_summary_ridge"] = ridge
        except ValueError:
            pass

    if len(feature_rows) >= 150:
        x = np.array([r[0] for r in feature_rows], dtype=float)
        y = np.log(np.array([r[1] for r in feature_rows], dtype=float))
        try:
            tree = HistGradientBoostingRegressor(
                loss="absolute_error",
                max_iter=120,
                learning_rate=0.04,
                max_leaf_nodes=8,
                min_samples_leaf=25,
                l2_regularization=0.1,
                random_state=42,
            )
            tree.fit(x, y)
            model["interaction_hist_gradient"] = tree
        except ValueError:
            pass

    for label, low, high in ROLL_BUCKETS:
        bucket_prices = np.array(
            [
                float(row["listing_price"])
                for row in rows
                if safe_float(row.get("overall_roll")) is not None
                and low <= safe_float(row.get("overall_roll")) <= high
                and row.get("listing_price") is not None
                and float(row["listing_price"]) > 0
            ],
            dtype=float,
        )
        filtered = iqr_filter(bucket_prices)
        model["bucket_medians"][label] = {
            "n": int(len(filtered)),
            "median": percentile(filtered, 50),
        }
        model["bucket_ranges"][label] = {
            "n": int(len(filtered)),
            "p25": percentile(filtered, 25),
            "p50": percentile(filtered, 50),
            "p75": percentile(filtered, 75),
        }

    return model


def predict_point(model_name: str, model: dict, row: dict) -> float | None:
    if model_name == "item_median":
        return model["item_median"]
    if model_name == "overall_linear":
        fitted = model["overall_linear"]
        roll = safe_float(row.get("overall_roll"))
        if fitted is None or roll is None:
            return model["item_median"]
        return float(np.exp(fitted["intercept"] + fitted["slope"] * roll))
    if model_name == "roll_bucket_median":
        label = roll_bucket(safe_float(row.get("overall_roll")))
        bucket = model["bucket_medians"].get(label) if label else None
        if bucket is None or bucket["n"] < 10 or bucket["median"] is None:
            return model["item_median"]
        return bucket["median"]
    if model_name == "robust_overall_huber":
        fitted = model["robust_overall_huber"]
        roll = safe_float(row.get("overall_roll"))
        if fitted is None or roll is None:
            return model["item_median"]
        return float(np.exp(fitted.predict(np.array([[roll]], dtype=float))[0]))
    if model_name == "quadratic_overall_ridge":
        fitted = model["quadratic_overall_ridge"]
        roll = safe_float(row.get("overall_roll"))
        if fitted is None or roll is None:
            return model["item_median"]
        return float(np.exp(fitted.predict(np.array([[roll]], dtype=float))[0]))
    if model_name == "key_stat_summary_ridge":
        fitted = model["key_stat_summary_ridge"]
        if fitted is None:
            return model["item_median"]
        return float(np.exp(fitted.predict(np.array([summary_features(row)], dtype=float))[0]))
    if model_name == "interaction_hist_gradient":
        fitted = model["interaction_hist_gradient"]
        if fitted is None:
            return model["item_median"]
        return float(np.exp(fitted.predict(np.array([summary_features(row)], dtype=float))[0]))
    if model_name == "range_midpoint":
        low, typical, high = predict_range(model, row)
        if low is None or typical is None or high is None:
            return model["item_median"]
        return typical
    raise ValueError(f"Unknown model name: {model_name}")


def predict_range(model: dict, row: dict) -> tuple[float | None, float | None, float | None]:
    label = roll_bucket(safe_float(row.get("overall_roll")))
    bucket = model["bucket_ranges"].get(label) if label else None
    if bucket and bucket["n"] >= 10 and bucket["p25"] and bucket["p50"] and bucket["p75"]:
        return bucket["p25"], bucket["p50"], bucket["p75"]
    return model["item_p25"], model["item_median"], model["item_p75"]


def evaluate_window(df: pl.DataFrame, test_days: int) -> dict:
    max_ts = df["timestamp"].max()
    test_start = max_ts - pl.duration(days=test_days)
    test_start_value = df.select(test_start.alias("test_start")).item()

    train_df = df.filter(pl.col("timestamp") < test_start_value)
    test_df = df.filter(pl.col("timestamp") >= test_start_value)

    train_groups = {}
    for group_key, rows in train_df.group_by("name", maintain_order=True):
        name = group_key[0] if isinstance(group_key, tuple) else group_key
        train_groups[name] = rows.to_dicts()
    item_models = {name: fit_item_model(rows) for name, rows in train_groups.items()}

    point_records = {name: [] for name in POINT_MODELS}
    by_item = {name: {} for name in POINT_MODELS}
    by_price_band = {name: {} for name in POINT_MODELS}
    by_roll_bucket = {name: {} for name in POINT_MODELS}
    range_records = []

    for row in test_df.to_dicts():
        actual = row.get("listing_price")
        if actual is None or actual <= 0:
            continue
        item_name = row["name"]
        model = item_models.get(item_name)
        if model is None:
            continue

        for model_name in POINT_MODELS:
            pred = predict_point(model_name, model, row)
            if pred is None or not np.isfinite(pred) or pred <= 0:
                continue
            record = {
                "item": item_name,
                "actual": float(actual),
                "predicted": float(pred),
                "signed_error": signed_error(float(pred), float(actual)),
            }
            point_records[model_name].append(record)
            by_item[model_name].setdefault(item_name, []).append(record)
            by_price_band[model_name].setdefault(price_band(float(actual)), []).append(record)
            bucket = roll_bucket(safe_float(row.get("overall_roll"))) or "missing"
            by_roll_bucket[model_name].setdefault(bucket, []).append(record)

        low, typical, high = predict_range(model, row)
        if low and typical and high and low > 0 and high > 0:
            range_records.append(
                {
                    "item": item_name,
                    "actual": float(actual),
                    "low": float(low),
                    "typical": float(typical),
                    "high": float(high),
                    "inside": low <= float(actual) <= high,
                    "low_miss": float(actual) < low,
                    "high_miss": float(actual) > high,
                    "width_ratio": float(high / low) if low > 0 else None,
                }
            )

    return {
        "test_days": test_days,
        "max_timestamp": max_ts.isoformat(),
        "test_start": test_start_value.isoformat(),
        "train_rows": train_df.height,
        "test_rows": test_df.height,
        "models": {
            model_name: {
                "overall": summarize(point_records[model_name]),
                "by_item": {
                    item: summarize(records)
                    for item, records in sorted(by_item[model_name].items())
                },
                "by_price_band": {
                    band: summarize(records)
                    for band, records in sorted(by_price_band[model_name].items())
                },
                "by_roll_bucket": {
                    bucket: summarize(records)
                    for bucket, records in sorted(by_roll_bucket[model_name].items())
                },
            }
            for model_name in POINT_MODELS
        },
        "range": summarize_range(range_records),
    }


def summarize_range(records: list[dict]) -> dict | None:
    if not records:
        return None
    widths = np.array(
        [r["width_ratio"] for r in records if r["width_ratio"] is not None and np.isfinite(r["width_ratio"])],
        dtype=float,
    )
    return {
        "n": len(records),
        "inside_p25_p75": float(np.mean([r["inside"] for r in records])),
        "below_range": float(np.mean([r["low_miss"] for r in records])),
        "above_range": float(np.mean([r["high_miss"] for r in records])),
        "median_width_ratio": float(np.median(widths)) if len(widths) else None,
    }


def model_label(model_name: str) -> str:
    return model_name.replace("_", " ")


def md_table_row(name: str, summary: dict | None) -> str:
    if summary is None:
        return f"| {model_label(name)} | 0 | - | - | - | - | - |"
    return (
        f"| {model_label(name)} | {summary['n']:,} | {format_pct(summary['mdape'])} | "
        f"{format_pct(summary['mape'])} | {format_ratio(summary['median_pred_over_actual'])} | "
        f"{format_pct(summary['within_20pct'])} | {format_pct(summary['within_50pct'])} |"
    )


def markdown_report(report: dict) -> str:
    lines = [
        "# Mythic Weapon Candidate Evaluation",
        "",
        f"- Generated at: `{report['generated_at']}`",
        f"- Frozen parquet: `{report['input_parquet']}`",
        f"- Row count: `{report['row_count']:,}`",
        "",
        "## Model Families",
        "",
        "- `roll_bucket_median`: Candidate A, median by overall-roll bucket with item median fallback.",
        "- `robust_overall_huber`: Candidate B, robust linear log-price curve from overall roll.",
        "- `quadratic_overall_ridge`: Candidate B variant, smooth curved log-price response.",
        "- `key_stat_summary_ridge`: Candidate C, non-attribution stat summary features.",
        "- `interaction_hist_gradient`: Candidate D, small interaction model using the same summary features.",
        "- `range_midpoint`: Candidate E point proxy; range coverage is reported separately.",
        "",
    ]

    for window in report["windows"]:
        lines.extend(
            [
                f"## {window['test_days']}-Day Holdout",
                "",
                f"- Train rows: `{window['train_rows']:,}`",
                f"- Test rows: `{window['test_rows']:,}`",
                f"- Test starts: `{window['test_start']}`",
                "",
                "| Model | n | MdAPE | MAPE | Median Bias | Within 20% | Within 50% |",
                "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
            ]
        )
        for model_name, model_report in window["models"].items():
            lines.append(md_table_row(model_name, model_report["overall"]))

        range_summary = window["range"]
        lines.extend(["", "### Price Range", ""])
        if range_summary:
            lines.extend(
                [
                    f"- Rows scored: `{range_summary['n']:,}`",
                    f"- Inside p25-p75 band: `{format_pct(range_summary['inside_p25_p75'])}`",
                    f"- Below band: `{format_pct(range_summary['below_range'])}`",
                    f"- Above band: `{format_pct(range_summary['above_range'])}`",
                    f"- Median band width: `{format_ratio(range_summary['median_width_ratio'])}`",
                    "",
                ]
            )

        lines.extend(["### Item MdAPE", ""])
        model_names = list(window["models"].keys())
        all_items = sorted(
            {
                item
                for model_report in window["models"].values()
                for item in model_report["by_item"].keys()
            }
        )
        lines.append("| Item | " + " | ".join(model_label(name) for name in model_names) + " |")
        lines.append("| --- |" + " ---: |" * len(model_names))
        for item in all_items:
            cells = [item]
            for model_name in model_names:
                item_summary = window["models"][model_name]["by_item"].get(item)
                cells.append(format_pct(item_summary["mdape"]) if item_summary else "-")
            lines.append("| " + " | ".join(cells) + " |")
        lines.append("")

    lines.extend(["## Research Takeaways", ""])
    best_by_window = []
    for window in report["windows"]:
        candidates = [
            (name, model_report["overall"]["mdape"])
            for name, model_report in window["models"].items()
            if model_report["overall"] is not None
        ]
        best_name, best_mdape = min(candidates, key=lambda item: item[1])
        best_by_window.append(f"{window['test_days']}d: `{model_label(best_name)}` ({format_pct(best_mdape)})")
    lines.append("- Best point model by holdout: " + "; ".join(best_by_window) + ".")
    lines.append(
        "- Treat candidate wins on sparse Masterwork items cautiously; many have tiny held-out counts and no 95-100 roll coverage."
    )
    lines.append(
        "- Do not promote per-stat Tier 1 from these results. The only stat-based candidate uses aggregate roll summaries, not individual stat weights."
    )
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--parquet",
        default="scripts/price-models/data/mythic-weapon-research/target_cohort.parquet",
        help="Frozen cohort parquet from research_mythic_weapon_audit.py",
    )
    parser.add_argument(
        "--output-dir",
        default="scripts/price-models/data/mythic-weapon-research",
        help="Directory for generated candidate reports",
    )
    parser.add_argument(
        "--test-days",
        nargs="+",
        type=int,
        default=[7, 14, 30],
        help="Chronological holdout windows to evaluate",
    )
    args = parser.parse_args()

    parquet_path = Path(args.parquet)
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    df = (
        pl.read_parquet(parquet_path)
        .with_columns(
            [
                pl.col("listing_price").cast(pl.Float64, strict=False),
                pl.col("overall_roll").cast(pl.Float64, strict=False),
                pl.col("timestamp").cast(pl.Datetime(time_zone="UTC"), strict=False),
                pl.col("stat_rolls").cast(pl.Utf8, strict=False),
            ]
        )
        .filter((pl.col("listing_price") > 0) & pl.col("timestamp").is_not_null())
    )

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "input_parquet": str(parquet_path),
        "row_count": df.height,
        "windows": [evaluate_window(df, days) for days in args.test_days],
    }

    json_path = output_dir / "candidate_eval.json"
    md_path = output_dir / "candidate_eval.md"
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    md_path.write_text(markdown_report(report), encoding="utf-8")

    print(
        json.dumps(
            {
                "candidate_json": str(json_path),
                "candidate_markdown": str(md_path),
                "windows": args.test_days,
                "row_count": df.height,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
