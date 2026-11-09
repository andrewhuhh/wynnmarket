#!/usr/bin/env python3
"""
Evaluate simple chronological baselines for the Mythic weapon research cohort.

This script consumes the frozen parquet produced by research_mythic_weapon_audit.py
and writes a compact Phase 1 scoreboard for item median, item p25, overall-roll
linear, and roll-bucket median predictors.
"""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import polars as pl


ROLL_BUCKETS = [
    ("0-49", 0.0, 49.0),
    ("50-75", 50.0, 75.0),
    ("76-94", 76.0, 94.0),
    ("95-100", 95.0, 100.0),
]

PRICE_BANDS = [
    ("<1 LE", 0.0, 4096.0),
    ("1-10 LE", 4096.0, 40960.0),
    ("10-64 LE", 40960.0, 262144.0),
    ("1-10 stx", 262144.0, 2621440.0),
    (">10 stx", 2621440.0, float("inf")),
]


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


def roll_bucket(value: float | None) -> str | None:
    if value is None or not np.isfinite(value):
        return None
    for label, low, high in ROLL_BUCKETS:
        if low <= value <= high:
            return label
    return None


def price_band(value: float) -> str:
    for label, low, high in PRICE_BANDS:
        if low <= value < high:
            return label
    return ">10 stx"


def signed_error(predicted: float, actual: float) -> float:
    return float((predicted - actual) / actual)


def summarize(records: list[dict]) -> dict | None:
    if not records:
        return None
    abs_pct = np.array([abs(r["signed_error"]) for r in records], dtype=float)
    signed = np.array([r["signed_error"] for r in records], dtype=float)
    ratios = np.array([r["predicted"] / r["actual"] for r in records], dtype=float)
    return {
        "n": len(records),
        "mdape": float(np.median(abs_pct)),
        "mape": float(np.mean(abs_pct)),
        "median_signed_error": float(np.median(signed)),
        "median_pred_over_actual": float(np.median(ratios)),
        "within_20pct": float(np.mean(abs_pct <= 0.20)),
        "within_50pct": float(np.mean(abs_pct <= 0.50)),
        "within_100pct": float(np.mean(abs_pct <= 1.00)),
    }


def fit_item_models(train_rows: list[dict]) -> dict:
    prices = np.array([row["listing_price"] for row in train_rows], dtype=float)
    filtered = iqr_filter(prices)
    item_median = percentile(filtered, 50)
    item_p25 = percentile(filtered, 25)

    pairs = [
        (float(row["overall_roll"]), float(row["listing_price"]))
        for row in train_rows
        if row.get("overall_roll") is not None
        and np.isfinite(float(row["overall_roll"]))
        and row.get("listing_price") is not None
        and float(row["listing_price"]) > 0
    ]
    overall_linear = None
    if len(pairs) >= 10:
        x = np.array([p[0] for p in pairs], dtype=float)
        y = np.log(np.array([p[1] for p in pairs], dtype=float))
        slope, intercept = np.polyfit(x, y, 1)
        if slope < 0:
            slope = 0.0
            intercept = float(np.mean(y))
        overall_linear = {
            "slope": float(slope),
            "intercept": float(intercept),
            "n": len(pairs),
        }

    bucket_medians = {}
    for label, low, high in ROLL_BUCKETS:
        bucket_prices = np.array(
            [
                row["listing_price"]
                for row in train_rows
                if row.get("overall_roll") is not None
                and low <= float(row["overall_roll"]) <= high
                and row.get("listing_price") is not None
                and float(row["listing_price"]) > 0
            ],
            dtype=float,
        )
        filtered_bucket = iqr_filter(bucket_prices)
        bucket_medians[label] = {
            "n": int(len(filtered_bucket)),
            "median": percentile(filtered_bucket, 50),
        }

    return {
        "item_median": item_median,
        "item_p25": item_p25,
        "overall_linear": overall_linear,
        "bucket_medians": bucket_medians,
    }


def predict(model_name: str, model: dict, row: dict) -> float | None:
    if model_name == "item_median":
        return model["item_median"]
    if model_name == "item_p25":
        return model["item_p25"]
    if model_name == "overall_linear":
        overall = model["overall_linear"]
        roll = row.get("overall_roll")
        if overall is None or roll is None or not np.isfinite(float(roll)):
            return model["item_median"]
        return float(np.exp(overall["intercept"] + overall["slope"] * float(roll)))
    if model_name == "roll_bucket_median":
        label = roll_bucket(row.get("overall_roll"))
        if label is None:
            return model["item_median"]
        bucket = model["bucket_medians"].get(label)
        if bucket is None or bucket["n"] < 10 or bucket["median"] is None:
            return model["item_median"]
        return bucket["median"]
    raise ValueError(f"Unknown model name: {model_name}")


def evaluate_window(df: pl.DataFrame, test_days: int) -> dict:
    max_ts = df["timestamp"].max()
    test_start = max_ts - pl.duration(days=test_days)
    test_start_value = df.select(test_start.alias("test_start")).item()

    train_df = df.filter(pl.col("timestamp") < test_start_value)
    test_df = df.filter(pl.col("timestamp") >= test_start_value)

    model_names = ["item_median", "item_p25", "overall_linear", "roll_bucket_median"]
    train_groups = {}
    for group_key, rows in train_df.group_by("name", maintain_order=True):
        name = group_key[0] if isinstance(group_key, tuple) else group_key
        train_groups[name] = rows.to_dicts()
    item_models = {
        name: fit_item_models(rows)
        for name, rows in train_groups.items()
        if len(rows) > 0
    }

    records_by_model = {name: [] for name in model_names}
    by_item_records = {name: {} for name in model_names}
    by_price_band_records = {name: {} for name in model_names}
    by_roll_bucket_records = {name: {} for name in model_names}

    for row in test_df.to_dicts():
        actual = row.get("listing_price")
        if actual is None or actual <= 0:
            continue
        item_name = row["name"]
        item_model = item_models.get(item_name)
        if item_model is None:
            continue
        for model_name in model_names:
            pred = predict(model_name, item_model, row)
            if pred is None or not np.isfinite(pred) or pred <= 0:
                continue
            record = {
                "item": item_name,
                "actual": float(actual),
                "predicted": float(pred),
                "signed_error": signed_error(float(pred), float(actual)),
            }
            records_by_model[model_name].append(record)
            by_item_records[model_name].setdefault(item_name, []).append(record)
            by_price_band_records[model_name].setdefault(price_band(float(actual)), []).append(record)
            bucket_label = roll_bucket(row.get("overall_roll")) or "missing"
            by_roll_bucket_records[model_name].setdefault(bucket_label, []).append(record)

    return {
        "test_days": test_days,
        "max_timestamp": max_ts.isoformat(),
        "test_start": test_start_value.isoformat(),
        "train_rows": train_df.height,
        "test_rows": test_df.height,
        "models": {
            model_name: {
                "overall": summarize(records_by_model[model_name]),
                "by_item": {
                    item: summarize(records)
                    for item, records in sorted(by_item_records[model_name].items())
                },
                "by_price_band": {
                    band: summarize(records)
                    for band, records in by_price_band_records[model_name].items()
                },
                "by_roll_bucket": {
                    bucket: summarize(records)
                    for bucket, records in by_roll_bucket_records[model_name].items()
                },
            }
            for model_name in model_names
        },
    }


def format_pct(value: float | None) -> str:
    if value is None:
        return "-"
    return f"{value:.1%}"


def format_ratio(value: float | None) -> str:
    if value is None:
        return "-"
    return f"{value:.3f}x"


def markdown_report(report: dict) -> str:
    lines = [
        "# Mythic Weapon Baseline Evaluation",
        "",
        f"- Generated at: `{report['generated_at']}`",
        f"- Frozen parquet: `{report['input_parquet']}`",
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
            summary = model_report["overall"]
            if summary is None:
                lines.append(f"| {model_name} | 0 | - | - | - | - | - |")
                continue
            lines.append(
                "| "
                + " | ".join(
                    [
                        model_name,
                        f"{summary['n']:,}",
                        format_pct(summary["mdape"]),
                        format_pct(summary["mape"]),
                        format_ratio(summary["median_pred_over_actual"]),
                        format_pct(summary["within_20pct"]),
                        format_pct(summary["within_50pct"]),
                    ]
                )
                + " |"
            )

        lines.extend(["", "### Item MdAPE", ""])
        model_names = list(window["models"].keys())
        all_items = sorted(
            {
                item
                for model_report in window["models"].values()
                for item in model_report["by_item"].keys()
            }
        )
        lines.append("| Item | " + " | ".join(model_names) + " |")
        lines.append("| --- |" + " ---: |" * len(model_names))
        for item in all_items:
            cells = [item]
            for model_name in model_names:
                item_summary = window["models"][model_name]["by_item"].get(item)
                cells.append(format_pct(item_summary["mdape"]) if item_summary else "-")
            lines.append("| " + " | ".join(cells) + " |")
        lines.append("")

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
        help="Directory for generated baseline reports",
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

    json_path = output_dir / "baseline_eval.json"
    md_path = output_dir / "baseline_eval.md"
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    md_path.write_text(markdown_report(report), encoding="utf-8")

    print(
        json.dumps(
            {
                "baseline_json": str(json_path),
                "baseline_markdown": str(md_path),
                "windows": args.test_days,
                "row_count": df.height,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
