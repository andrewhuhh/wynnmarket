#!/usr/bin/env python3
# requirements.txt: polars, scikit-learn, numpy
"""
Evaluate the Wynnventory price modeler.

Two pieces:
  (1) Out-of-time accuracy.
      - Fit per-item models on a train window (T-train-end..T-test-end)
      - Predict listing prices in a held-out test window (T-test-end..max_ts)
      - Report MAPE / MdAPE / within-±20% / within-±50% / median bias
      - Broken down by model tier, rarity, and price band

  (2) Bootstrap confidence intervals on per-stat weights for tier 1 items.
      - Resample listings with replacement, refit Ridge, capture each stat weight
      - 95% CI per stat; flag CIs that straddle 0 (noise) vs not (signal)

Model fitting mirrors compute_models_offline.py exactly so the eval matches production.

Usage:
  python3 scripts/price-models/eval.py \
    --parquet listings.parquet \
    --categories items_categories.json \
    --train-days 30 \
    --test-days 7 \
    --bootstrap 200 \
    --bootstrap-items 30 \
    --output eval_report.json \
    --output-md eval_report.md
"""
import argparse
import json
import warnings
from collections import defaultdict
from datetime import datetime, timezone, timedelta

import numpy as np
import polars as pl
from sklearn.linear_model import Ridge

warnings.filterwarnings('ignore')

parser = argparse.ArgumentParser()
parser.add_argument('--parquet', required=True, help='Path to listings parquet export')
parser.add_argument('--categories', required=True, help='Path to items_categories.json')
parser.add_argument('--train-days', type=int, default=30,
                    help='Train window: how many days BEFORE the test window to fit on')
parser.add_argument('--test-days', type=int, default=7,
                    help='Test window: how many days from max_ts to hold out')
parser.add_argument('--threshold', type=int, default=150, help='Tier 1 sample threshold (matches prod)')
parser.add_argument('--bootstrap', type=int, default=200, help='Bootstrap iterations per item')
parser.add_argument('--bootstrap-items', type=int, default=30,
                    help='Top N tier-1 items (by sample size) to bootstrap')
parser.add_argument(
    '--time-half-life-days',
    type=float,
    default=0.0,
    help='Sample-weight half-life in days. 0 disables time weighting (default; matches legacy behavior).',
)
parser.add_argument('--blend-shrink', action='store_true', default=True,
                    help='Blend coefficients toward log(base_median) by R² (default: on, '
                         '"skill" formula). Pass --no-blend-shrink to disable.')
parser.add_argument('--no-blend-shrink', dest='blend_shrink', action='store_false')
parser.add_argument('--blend-cap', type=float, default=0.95)
parser.add_argument(
    '--blend-formula',
    choices=['r2', 'skill'],
    default='skill',
    help='How to derive blend alpha from R². r2: alpha=clip(R², 0, cap) (proportional). '
         'skill (default): alpha=clip((R²-0.2)/0.4, 0, cap); credits only R² above the 0.2 '
         '"skill threshold", penalising overfit weak fits more aggressively.',
)
parser.add_argument('--tier1-quadratic', action='store_true', default=True,
                    help='Add per-stat quadratic feature (rollPct/100)^2 * 100 to Tier 1 Ridge.')
parser.add_argument('--no-tier1-quadratic', dest='tier1_quadratic', action='store_false')
parser.add_argument('--enforce-monotonic-stats', action='store_true', default=True,
                    help='Constrain Tier 1 per-stat effects so higher rolls never lower predicted price.')
parser.add_argument('--no-enforce-monotonic-stats', dest='enforce_monotonic_stats', action='store_false')
parser.add_argument('--enforce-monotonic-overall-roll', action='store_true', default=True,
                    help='Constrain overall-roll fallback models so higher overall rolls never lower predicted price.')
parser.add_argument('--no-enforce-monotonic-overall-roll',
                    dest='enforce_monotonic_overall_roll', action='store_false')
parser.add_argument('--tier1-residual-trim', action='store_true', default=True,
                    help='Trim post-fit residual outliers for Tier 1 groups whose unconstrained fit violates monotonicity.')
parser.add_argument('--no-tier1-residual-trim', dest='tier1_residual_trim', action='store_false')
parser.add_argument('--tier1-residual-trim-iqr', type=float, default=3.0,
                    help='IQR multiplier for Tier 1 residual trimming. <=0 disables trimming.')
parser.add_argument('--tier1-high-end-calibration', action='store_true', default=True,
                    help='Give extra fit weight to listings that are both high-roll and high-price within an item.')
parser.add_argument('--no-tier1-high-end-calibration',
                    dest='tier1_high_end_calibration', action='store_false')
parser.add_argument('--tier1-high-end-max-weight', type=float, default=3.0)
parser.add_argument('--tier1-high-end-roll-percentile', type=float, default=75.0)
parser.add_argument('--tier1-high-end-price-percentile', type=float, default=75.0)
parser.add_argument('--reroll-transform', choices=['linear', 'log'], default='log',
                    help='Feature for reroll_count. log (default): log(1+r); linear: raw.')
parser.add_argument('--collapse-low-r2', type=float, default=0.05,
                    help='If a Tier 1/2 fit has R² below this, demote to Tier 3 (percentile only).')
parser.add_argument('--output', default='eval_report.json')
parser.add_argument('--output-md', default='eval_report.md')
parser.add_argument('--seed', type=int, default=42)
args = parser.parse_args()

HALF_LIFE = float(args.time_half_life_days)
LAMBDA = (np.log(2.0) / HALF_LIFE) if HALF_LIFE > 0 else 0.0
BLEND_CAP = float(args.blend_cap)
BLEND_FORMULA = args.blend_formula


def compute_alpha(r2):
    if r2 is None or not np.isfinite(r2):
        return 0.0
    if BLEND_FORMULA == 'skill':
        return float(max(0.0, min(BLEND_CAP, (r2 - 0.2) / 0.4)))
    return float(max(0.0, min(BLEND_CAP, r2)))

rng = np.random.default_rng(args.seed)

# ---------- Load ----------
print("Loading data...")
df = pl.read_parquet(args.parquet)
df = df.with_columns([
    pl.col('listing_price').cast(pl.Float64, strict=False),
    pl.col('overall_roll').cast(pl.Float64, strict=False),
    pl.col('reroll_count').cast(pl.Float64, strict=False),
    pl.col('tier').cast(pl.Int32, strict=False),
    pl.col('timestamp').cast(pl.Datetime, strict=False),
])
df = df.filter(pl.col('listing_price') > 0)
df = df.with_columns(pl.col('tier').fill_null(-1).alias('tier_key'))

with open(args.categories) as f:
    category_lookup = json.load(f)

print(f"Loaded {df.shape[0]:,} listings, {len(category_lookup)} item categories")

# ---------- Time split ----------
max_ts = df['timestamp'].max()
if max_ts is None:
    raise SystemExit("No usable timestamps in parquet")
test_cutoff = max_ts - timedelta(days=args.test_days)
train_cutoff = test_cutoff - timedelta(days=args.train_days)

train_df = df.filter((pl.col('timestamp') > train_cutoff) & (pl.col('timestamp') <= test_cutoff))
test_df = df.filter(pl.col('timestamp') > test_cutoff)

print(f"max_ts:        {max_ts}")
print(f"train window:  ({train_cutoff}, {test_cutoff}] -> {train_df.shape[0]:,} rows")
print(f"test  window:  ({test_cutoff}, {max_ts}]       -> {test_df.shape[0]:,} rows")

if train_df.shape[0] < 1000:
    print("WARNING: very small train window")
if test_df.shape[0] < 100:
    print("WARNING: very small test window")


# ---------- Parsing helpers (match compute_models_offline.py) ----------
MAX_TS = None  # set after we know the train window


def parse_stat_rolls(sr_str):
    if sr_str is None or sr_str == '' or sr_str == 'null':
        return None
    try:
        rolls = json.loads(sr_str)
        if not isinstance(rolls, list) or len(rolls) == 0:
            return None
        result = {}
        for r in rolls:
            api_name = r.get('apiName')
            roll_pct = r.get('rollPercentage')
            if api_name and isinstance(roll_pct, (int, float)) and np.isfinite(roll_pct):
                result[api_name] = roll_pct
        return result if result else None
    except Exception:
        return None


def has_stat_rolls(sr_str):
    if sr_str is None or sr_str == '' or sr_str == 'null':
        return False
    try:
        rolls = json.loads(sr_str)
        return isinstance(rolls, list) and len(rolls) > 0
    except Exception:
        return False


def is_shiny(v):
    return 1 if v and v != '' else 0


def is_unid(v):
    # Parquet sometimes stores bool, sometimes 't'/'f'
    if v is True:
        return True
    if isinstance(v, str) and v == 't':
        return True
    return False

def project_monotonic_stat_pair(linear, quadratic):
    linear = float(linear)
    quadratic = float(quadratic)
    max_roll_log_lift = linear * 50.0 + quadratic * 75.0
    if not np.isfinite(max_roll_log_lift) or max_roll_log_lift <= 0.0:
        return 0.0, 0.0, linear != 0.0 or quadratic != 0.0

    if linear >= 0.0 and linear + 2.0 * quadratic >= 0.0:
        return linear, quadratic, False

    candidates = [(0.0, max(0.0, quadratic))]

    dot = linear + 2.0 * quadratic
    projected_linear = linear - dot / 5.0
    projected_quadratic = quadratic - 2.0 * dot / 5.0
    if projected_linear >= 0.0:
        candidates.append((projected_linear, projected_quadratic))

    candidates.append((0.0, 0.0))
    best_linear, best_quadratic = min(
        candidates,
        key=lambda pair: (pair[0] - linear) ** 2 + (pair[1] - quadratic) ** 2,
    )
    return float(best_linear), float(best_quadratic), True

def enforce_monotonic_stat_coefficients(coefs, n_stats):
    if not args.enforce_monotonic_stats:
        return coefs, 0

    adjusted = coefs.astype(float).copy()
    changed = 0
    for i in range(n_stats):
        if args.tier1_quadratic:
            linear, quadratic, did_change = project_monotonic_stat_pair(
                adjusted[i],
                adjusted[n_stats + i],
            )
            adjusted[i] = linear
            adjusted[n_stats + i] = quadratic
        else:
            did_change = adjusted[i] < 0.0
            if did_change:
                adjusted[i] = 0.0
        if did_change:
            changed += 1
    return adjusted, changed

def enforce_nonpositive_reroll_coefficient(coefs):
    adjusted = coefs.astype(float).copy()
    reroll_idx = -2
    if adjusted[reroll_idx] <= 0.0:
        return adjusted, 0
    adjusted[reroll_idx] = 0.0
    return adjusted, 1

def fit_tier1_ridge(X, y, sw, n_stats):
    ridge = Ridge(alpha=1.0)
    ridge.fit(X, y, sample_weight=sw)

    raw_coefs = ridge.coef_.astype(float)
    coefs, monotonic_adjustments = enforce_monotonic_stat_coefficients(raw_coefs, n_stats)
    coefs, reroll_adjustments = enforce_nonpositive_reroll_coefficient(coefs)
    if monotonic_adjustments or reroll_adjustments:
        w_sum = float(sw.sum())
        intercept = (
            float(np.sum(sw * (y - X.dot(coefs))) / w_sum)
            if w_sum > 0
            else float(np.mean(y - X.dot(coefs)))
        )
    else:
        intercept = float(ridge.intercept_)

    y_pred = intercept + X.dot(coefs)
    w_sum = float(sw.sum())
    y_mean_w = float(np.sum(sw * y) / w_sum) if w_sum > 0 else float(y.mean())
    ss_res = float(np.sum(sw * (y - y_pred) ** 2))
    ss_tot = float(np.sum(sw * (y - y_mean_w) ** 2))
    raw_r2 = float(1 - ss_res / ss_tot) if ss_tot > 1e-10 else 0.0

    return {
        'intercept': intercept,
        'coefs': coefs,
        'raw_r2': raw_r2,
        'ss_res': ss_res,
        'w_sum': w_sum,
        'y_pred': y_pred,
        'monotonic_adjustments': monotonic_adjustments,
        'reroll_adjustments': reroll_adjustments,
    }

def residual_trim_tier1_data(filtered_data, residuals, min_count):
    if (
        not args.tier1_residual_trim
        or args.tier1_residual_trim_iqr <= 0
        or len(filtered_data) < min_count
    ):
        return filtered_data

    q1, q3 = np.percentile(residuals, [25, 75])
    iqr = q3 - q1
    if not np.isfinite(iqr) or iqr <= 1e-12:
        return filtered_data

    lo = q1 - args.tier1_residual_trim_iqr * iqr
    hi = q3 + args.tier1_residual_trim_iqr * iqr
    trimmed = [
        d
        for d, residual in zip(filtered_data, residuals)
        if residual >= lo and residual <= hi
    ]
    return trimmed if len(trimmed) >= min_count else filtered_data

def reroll_feature(r):
    if args.reroll_transform == 'log':
        return float(np.log1p(r))
    return float(r)

def tier1_stat_names(filtered_data):
    all_stats = set()
    for d in filtered_data:
        all_stats.update(d['stats'].keys())
    return sorted(all_stats)

def make_tier1_matrix(filtered_data, stat_names):
    def make_row(d):
        base = [d['stats'].get(s, 50.0) for s in stat_names]
        if args.tier1_quadratic:
            sq = [(d['stats'].get(s, 50.0) / 100.0) ** 2 * 100.0 for s in stat_names]
            return base + sq + [reroll_feature(d['reroll_count']), d['shiny']]
        return base + [reroll_feature(d['reroll_count']), d['shiny']]

    return (
        np.array([make_row(d) for d in filtered_data]),
        np.array([d['log_price'] for d in filtered_data]),
        tier1_sample_weights(filtered_data),
    )

def tier1_sample_weights(filtered_data):
    base_weights = np.array([d['sample_weight'] for d in filtered_data], dtype=float)
    if (
        not args.tier1_high_end_calibration
        or args.tier1_high_end_max_weight <= 1.0
        or len(filtered_data) < 30
    ):
        return base_weights

    roll_values = np.array(
        [
            d['overall_roll']
            for d in filtered_data
            if d['overall_roll'] is not None and np.isfinite(d['overall_roll'])
        ],
        dtype=float,
    )
    if len(roll_values) < 10:
        return base_weights

    log_prices = np.array([d['log_price'] for d in filtered_data], dtype=float)
    roll_start = float(np.percentile(roll_values, args.tier1_high_end_roll_percentile))
    roll_top = float(np.percentile(roll_values, 95))
    price_start = float(np.percentile(log_prices, args.tier1_high_end_price_percentile))
    price_top = float(np.percentile(log_prices, 95))
    if roll_top <= roll_start or price_top <= price_start:
        return base_weights

    multipliers = []
    for d in filtered_data:
        overall_roll = d['overall_roll']
        if overall_roll is None or not np.isfinite(overall_roll):
            multipliers.append(1.0)
            continue

        roll_signal = np.clip((overall_roll - roll_start) / (roll_top - roll_start), 0.0, 1.0)
        price_signal = np.clip((d['log_price'] - price_start) / (price_top - price_start), 0.0, 1.0)
        high_end_signal = roll_signal * price_signal
        multipliers.append(1.0 + (args.tier1_high_end_max_weight - 1.0) * high_end_signal)

    return base_weights * np.array(multipliers, dtype=float)

# ---------- Fit one item's model (mirrors compute_models_offline.py) ----------
def build_filtered_data(prices, sr_list, unid_list, rolls, reroll_list, shiny_list, ts_list):
    """Returns (identified_filtered_data, is_commodity, all_valid_prices).
    Each filtered row carries a sample_weight derived from age vs MAX_TS."""
    total = len(prices)
    no_stat_count = sum(1 for sr in sr_list if not has_stat_rolls(sr))
    commodity = (no_stat_count / total) > 0.5 if total > 0 else False

    identified = []
    all_valid_prices = []
    for i in range(total):
        p = prices[i]
        if p is None or p <= 0:
            continue
        all_valid_prices.append(p)
        if is_unid(unid_list[i]):
            continue
        parsed = parse_stat_rolls(sr_list[i])
        if parsed is None:
            continue
        ts = ts_list[i] if ts_list is not None else None
        if LAMBDA > 0 and ts is not None and MAX_TS is not None:
            age_days = max(0.0, (MAX_TS - ts).total_seconds() / 86400.0)
            w = float(np.exp(-LAMBDA * age_days))
        else:
            w = 1.0
        identified.append({
            'price': p,
            'log_price': float(np.log(p)),
            'overall_roll': rolls[i],
            'reroll_count': reroll_list[i] or 0,
            'shiny': is_shiny(shiny_list[i]),
            'stats': parsed,
            'sample_weight': w,
        })

    if not identified:
        return [], commodity, all_valid_prices

    log_prices = np.array([d['log_price'] for d in identified])
    q1, q3 = np.percentile(log_prices, [25, 75])
    iqr = q3 - q1
    mask = (log_prices >= q1 - 1.5 * iqr) & (log_prices <= q3 + 1.5 * iqr)
    filtered = [d for d, m in zip(identified, mask) if m]
    return filtered, commodity, all_valid_prices


def fit_item_model(name, tier_key, group_rows, threshold):
    cat_key = category_lookup.get(f"{name}|{tier_key}", "Unknown::Unknown")

    prices = group_rows['listing_price']
    sr_list = group_rows['stat_rolls']
    unid_list = group_rows['unidentified']
    rolls = group_rows['overall_roll']
    reroll_list = group_rows['reroll_count']
    shiny_list = group_rows['shiny_stat']
    ts_list = group_rows.get('timestamp') if isinstance(group_rows, dict) else None
    if ts_list is None:
        ts_list = group_rows['timestamp']

    filtered, commodity, all_valid = build_filtered_data(
        prices, sr_list, unid_list, rolls, reroll_list, shiny_list, ts_list
    )

    # Commodity branch
    if commodity:
        if not all_valid:
            return None
        arr = np.array(all_valid)
        q1, q3 = np.percentile(arr, [25, 75])
        iqr = q3 - q1
        f = arr[(arr >= q1 - 1.5 * iqr) & (arr <= q3 + 1.5 * iqr)]
        if len(f) == 0:
            return None
        return {
            'name': name, 'tier_key': tier_key, 'model_tier': 'commodity',
            'sample_size': int(len(f)),
            'median_price': float(np.median(f)),
            'p25_price': float(np.percentile(f, 25)),
            'category_key': cat_key,
        }

    if not filtered:
        return None

    n = len(filtered)
    if n >= threshold:
        model_tier = 1
    elif n >= 50:
        model_tier = 2
    else:
        model_tier = 3

    if model_tier == 1 and args.tier1_residual_trim and args.tier1_residual_trim_iqr > 0:
        stat_names_for_trim = tier1_stat_names(filtered)
        if stat_names_for_trim:
            try:
                X_trim, y_trim, sw_trim = make_tier1_matrix(filtered, stat_names_for_trim)
                trim_fit = fit_tier1_ridge(X_trim, y_trim, sw_trim, len(stat_names_for_trim))
                if trim_fit['monotonic_adjustments'] > 0:
                    trimmed = residual_trim_tier1_data(
                        filtered,
                        y_trim - trim_fit['y_pred'],
                        threshold,
                    )
                    if len(trimmed) < len(filtered):
                        filtered = trimmed
                        n = len(filtered)
            except Exception:
                pass

    base_median = float(np.median([d['price'] for d in filtered]))
    base_p25 = float(np.percentile([d['price'] for d in filtered], 25))

    # Tier 2/fallback: overall_roll regression (weighted)
    or_slope = None
    or_intercept = None
    or_r2 = None
    or_pairs = [(d['overall_roll'], d['log_price'], d['sample_weight']) for d in filtered
                if d['overall_roll'] is not None and np.isfinite(d['overall_roll'])]
    if len(or_pairs) >= 10:
        x = np.array([p[0] for p in or_pairs])
        y = np.array([p[1] for p in or_pairs])
        w = np.array([p[2] for p in or_pairs])
        w_sum = float(w.sum())
        if w_sum > 0 and np.std(x) > 1e-10 and np.std(y) > 1e-10:
            x_mean = float(np.sum(w * x) / w_sum)
            y_mean = float(np.sum(w * y) / w_sum)
            num = float(np.sum(w * (x - x_mean) * (y - y_mean)))
            den = float(np.sum(w * (x - x_mean) ** 2))
            if abs(den) > 1e-12:
                or_slope_val = num / den
                or_intercept_val = y_mean - or_slope_val * x_mean
                y_pred = or_intercept_val + or_slope_val * x
                ss_res = float(np.sum(w * (y - y_pred) ** 2))
                ss_tot = float(np.sum(w * (y - y_mean) ** 2))
                raw_or_r2 = (1 - ss_res / ss_tot) if ss_tot > 1e-10 else 0.0
                if args.enforce_monotonic_overall_roll and or_slope_val < 0:
                    or_slope_val = 0.0
                    or_intercept_val = y_mean
                    raw_or_r2 = 0.0
                or_r2 = float(raw_or_r2)
                or_slope, or_intercept = or_slope_val, or_intercept_val
                if args.blend_shrink and base_median > 0:
                    alpha = compute_alpha(raw_or_r2)
                    log_med = float(np.log(base_median))
                    or_intercept = float(alpha * or_intercept_val + (1.0 - alpha) * log_med)
                    or_slope = float(alpha * or_slope_val)

    stat_weights = None
    stat_weights_sq = None
    intercept = None
    reroll_coeff = None
    shiny_premium = None
    tier1_r2 = None

    if model_tier == 1 and n >= 30:
        stat_names = tier1_stat_names(filtered)
        if stat_names:
            X, y, sw = make_tier1_matrix(filtered, stat_names)
            try:
                tier1_fit = fit_tier1_ridge(X, y, sw, len(stat_names))
                raw_r2 = tier1_fit['raw_r2']
                tier1_r2 = raw_r2
                raw_intercept = tier1_fit['intercept']
                raw_coefs = tier1_fit['coefs']

                if args.blend_shrink and base_median > 0:
                    alpha = compute_alpha(raw_r2)
                    log_med = float(np.log(base_median))
                    new_intercept = alpha * raw_intercept + (1.0 - alpha) * log_med
                    new_coefs = alpha * raw_coefs
                else:
                    new_intercept = raw_intercept
                    new_coefs = raw_coefs

                n_stats = len(stat_names)
                stat_weights = {stat_names[i]: float(new_coefs[i]) for i in range(n_stats)}
                if args.tier1_quadratic:
                    stat_weights_sq = {stat_names[i]: float(new_coefs[n_stats + i]) for i in range(n_stats)}
                intercept = float(new_intercept)
                reroll_coeff = float(new_coefs[-2])
                shiny_premium = float(new_coefs[-1])
            except Exception:
                pass

    # Demote low-R^2 fits to Tier 3 (predict-median only).
    # Tier 1 uses Ridge R^2; Tier 2 uses overall_roll regression R^2.
    if args.collapse_low_r2 > 0 and model_tier in (1, 2):
        relevant_r2 = tier1_r2 if model_tier == 1 else or_r2
        if relevant_r2 is not None and relevant_r2 < args.collapse_low_r2:
            model_tier = 3
            stat_weights = None
            stat_weights_sq = None
            intercept = None
            reroll_coeff = None
            shiny_premium = None
            or_slope = None
            or_intercept = None

    return {
        'name': name, 'tier_key': tier_key, 'model_tier': model_tier,
        'sample_size': n,
        'intercept': intercept,
        'stat_weights': stat_weights,
        'stat_weights_sq': stat_weights_sq,
        'overall_roll_slope': or_slope,
        'overall_roll_intercept': or_intercept,
        'reroll_coeff': reroll_coeff,
        'shiny_premium': shiny_premium,
        'base_price_median': base_median,
        'base_price_p25': base_p25,
        'category_key': cat_key,
    }


# ---------- Predict for one listing ----------
def predict(model, row):
    if model is None:
        return None
    if model['model_tier'] == 'commodity':
        return model['median_price']

    if is_unid(row.get('unidentified')):
        return model['base_price_median']

    parsed = parse_stat_rolls(row.get('stat_rolls'))

    if (model['model_tier'] == 1
            and model['stat_weights'] is not None
            and model['intercept'] is not None
            and parsed is not None):
        log_pred = model['intercept']
        sq_weights = model.get('stat_weights_sq') or {}
        # Match production predictPrice() in src/lib/price-prediction.ts:
        # iterate over LISTING stats, default-0 weight for unknown apiNames.
        # Quadratic feature is (rollPct/100)^2 * 100.
        for stat_name, roll_pct in parsed.items():
            w = model['stat_weights'].get(stat_name, 0.0)
            w_sq = sq_weights.get(stat_name, 0.0)
            sq_feat = (roll_pct / 100.0) ** 2 * 100.0
            log_pred += w * roll_pct + w_sq * sq_feat
        reroll_raw = row.get('reroll_count') or 0
        if model.get('reroll_coeff') is not None:
            # log(1+r) transform matches modeler default.
            log_pred += model['reroll_coeff'] * np.log1p(reroll_raw)
        log_pred += (model['shiny_premium'] or 0) * is_shiny(row.get('shiny_stat'))
        if not np.isfinite(log_pred):
            return model['base_price_median']
        return float(np.exp(log_pred))

    if model['overall_roll_slope'] is not None and model['overall_roll_intercept'] is not None:
        orv = row.get('overall_roll')
        if orv is not None and np.isfinite(orv):
            return float(np.exp(model['overall_roll_intercept'] + model['overall_roll_slope'] * orv))

    return model['base_price_median']


# ---------- Fit on train split ----------
print("\nFitting models on train split...")
MAX_TS = train_df['timestamp'].max() if train_df.shape[0] > 0 else None
print(f"  half_life={HALF_LIFE} days (lambda={LAMBDA:.5f}), blend_shrink={args.blend_shrink}, blend_cap={BLEND_CAP}")
train_groups = train_df.group_by(['name', 'tier_key']).agg([
    pl.col('listing_price'),
    pl.col('stat_rolls'),
    pl.col('unidentified'),
    pl.col('overall_roll'),
    pl.col('reroll_count'),
    pl.col('shiny_stat'),
    pl.col('timestamp'),
])
print(f"{train_groups.shape[0]:,} (name, tier_key) groups in train")

models = {}
train_group_map = {}
for row in train_groups.iter_rows(named=True):
    name, tk = row['name'], row['tier_key']
    train_group_map[(name, tk)] = row
    m = fit_item_model(name, tk, row, threshold=args.threshold)
    if m is not None:
        models[(name, tk)] = m

tier_counts = defaultdict(int)
for m in models.values():
    tier_counts[str(m['model_tier'])] += 1
print(f"Fitted {len(models):,} models  ({dict(tier_counts)})")


# ---------- Baselines ----------
def fit_baseline_median(group_rows):
    """Always-predict-median baseline."""
    arr = np.array([p for p in group_rows['listing_price'] if p and p > 0])
    if len(arr) == 0:
        return None
    q1, q3 = np.percentile(arr, [25, 75])
    iqr = q3 - q1
    f = arr[(arr >= q1 - 1.5 * iqr) & (arr <= q3 + 1.5 * iqr)]
    if len(f) == 0:
        f = arr
    return float(np.median(f))


baselines = {}
for key, row in train_group_map.items():
    med = fit_baseline_median(row)
    if med is not None:
        baselines[key] = med


# ---------- Predict on test ----------
print("\nPredicting on test split...")
results = []           # full per-listing records
baseline_results = []  # parallel records for median baseline
test_rows = test_df.to_dicts()
for row in test_rows:
    key = (row['name'], row['tier_key'])
    model = models.get(key)
    if model is None:
        continue
    pred = predict(model, row)
    if pred is None or pred <= 0 or not np.isfinite(pred):
        continue
    actual = row['listing_price']
    if actual is None or actual <= 0:
        continue
    cat = model['category_key'] or 'Unknown::Unknown'
    rarity = cat.split('::')[0]
    log_err = float(np.log(pred) - np.log(actual))
    results.append({
        'name': row['name'], 'tier_key': row['tier_key'],
        'model_tier': model['model_tier'],
        'rarity': rarity,
        'predicted': pred, 'actual': actual,
        'abs_pct_err': abs(pred - actual) / actual,
        'log_err': log_err,
    })
    base_pred = baselines.get(key)
    if base_pred is not None and base_pred > 0:
        baseline_results.append({
            'abs_pct_err': abs(base_pred - actual) / actual,
            'log_err': float(np.log(base_pred) - np.log(actual)),
        })

print(f"Made {len(results):,} predictions on test set ({len(baseline_results):,} baseline parity)")


def summarize(errors_list, name=''):
    if not errors_list:
        return None
    abs_errs = np.array([e['abs_pct_err'] for e in errors_list])
    log_errs = np.array([e['log_err'] for e in errors_list])
    return {
        'name': name,
        'n': int(len(errors_list)),
        'mape': float(np.mean(abs_errs)),
        'mdape': float(np.median(abs_errs)),
        'within_20pct': float(np.mean(abs_errs <= 0.2)),
        'within_50pct': float(np.mean(abs_errs <= 0.5)),
        'median_log_err': float(np.median(log_errs)),
        'median_pred_over_actual': float(np.exp(np.median(log_errs))),
    }


def price_bucket(p):
    if p < 1_000:
        return '<1k'
    if p < 10_000:
        return '1k-10k'
    if p < 100_000:
        return '10k-100k'
    if p < 1_000_000:
        return '100k-1M'
    return '>1M'


report = {
    'generated_at': datetime.now(timezone.utc).isoformat(),
    'args': {k: v for k, v in vars(args).items()},
    'train_window': {'start': str(train_cutoff), 'end': str(test_cutoff), 'n_listings': int(train_df.shape[0])},
    'test_window': {'start': str(test_cutoff), 'end': str(max_ts), 'n_listings': int(test_df.shape[0])},
    'n_models': len(models),
    'n_models_by_tier': dict(tier_counts),
    'n_predictions': len(results),
    'overall': summarize(results, 'overall'),
    'baseline_median': summarize(baseline_results, 'median_baseline'),
}

by_tier = defaultdict(list)
by_rarity = defaultdict(list)
by_band = defaultdict(list)
for e in results:
    by_tier[str(e['model_tier'])].append(e)
    by_rarity[e['rarity']].append(e)
    by_band[price_bucket(e['actual'])].append(e)
report['by_tier'] = {k: summarize(v, k) for k, v in sorted(by_tier.items())}
report['by_rarity'] = {k: summarize(v, k) for k, v in sorted(by_rarity.items())}
report['by_price_band'] = {k: summarize(v, k) for k, v in sorted(by_band.items())}

# Per-item residuals: best / worst items by mean abs pct err (with enough test samples)
per_item = defaultdict(list)
for e in results:
    per_item[(e['name'], e['tier_key'])].append(e['abs_pct_err'])
item_rows = []
for (name, tk), errs in per_item.items():
    if len(errs) < 5:
        continue
    item_rows.append({
        'name': name, 'tier_key': tk,
        'n_test': len(errs),
        'mdape': float(np.median(errs)),
    })
item_rows.sort(key=lambda r: -r['mdape'])
report['worst_items'] = item_rows[:20]
report['best_items'] = sorted(item_rows, key=lambda r: r['mdape'])[:20]


# ---------- Bootstrap stat weight CIs ----------
print(f"\nBootstrap stat-weight CIs ({args.bootstrap} iters x top {args.bootstrap_items} tier-1 items)...")
tier1_models = [(k, m) for k, m in models.items() if m['model_tier'] == 1]
tier1_models.sort(key=lambda x: -x[1]['sample_size'])
tier1_models = tier1_models[:args.bootstrap_items]


def bootstrap_one_item(group_rows, n_iter):
    filtered, commodity, _ = build_filtered_data(
        group_rows['listing_price'],
        group_rows['stat_rolls'],
        group_rows['unidentified'],
        group_rows['overall_roll'],
        group_rows['reroll_count'],
        group_rows['shiny_stat'],
        group_rows['timestamp'],
    )
    if commodity or len(filtered) < 30:
        return None

    all_stats = set()
    for d in filtered:
        all_stats.update(d['stats'].keys())
    stat_names = sorted(all_stats)
    if not stat_names:
        return None

    weights_by_stat = {s: [] for s in stat_names}
    n = len(filtered)
    for _ in range(n_iter):
        idx = rng.integers(0, n, size=n)
        sample = [filtered[i] for i in idx]
        X, y, sw = make_tier1_matrix(sample, stat_names)
        try:
            fit = fit_tier1_ridge(X, y, sw, len(stat_names))
            coefs = fit['coefs']
            for i, s in enumerate(stat_names):
                weight = float(coefs[i])
                weight_sq = float(coefs[len(stat_names) + i]) if args.tier1_quadratic else 0.0
                max_roll_log_lift = weight * 50.0 + weight_sq * 75.0
                weights_by_stat[s].append(max_roll_log_lift)
        except Exception:
            continue
    return weights_by_stat


bootstrap_items = []
for idx, (key, model) in enumerate(tier1_models):
    if (idx + 1) % 5 == 0:
        print(f"  ...{idx+1}/{len(tier1_models)}")
    rows = train_group_map.get(key)
    if rows is None:
        continue
    weights = bootstrap_one_item(rows, args.bootstrap)
    if weights is None:
        continue

    stats_summary = {}
    n_noise = 0
    for stat, samples in weights.items():
        if len(samples) < 10:
            continue
        arr = np.array(samples)
        lo, hi = np.percentile(arr, [2.5, 97.5])
        mean = float(np.mean(arr))
        # Bootstrap signal is expressed as max-roll log lift: 100% roll vs 50% baseline.
        mult_100 = float(np.exp(mean))
        mult_100_lo = float(np.exp(lo))
        mult_100_hi = float(np.exp(hi))
        crosses_zero = bool(lo <= 0 <= hi)
        if crosses_zero:
            n_noise += 1
        stats_summary[stat] = {
            'mean_log_lift_100_vs_50': mean,
            'ci_low': float(lo), 'ci_high': float(hi),
            'crosses_zero': crosses_zero,
            'mult_100_vs_50': mult_100,
            'mult_ci_100_vs_50': [mult_100_lo, mult_100_hi],
        }
    bootstrap_items.append({
        'name': key[0], 'tier_key': key[1],
        'sample_size': model['sample_size'],
        'n_stats': len(stats_summary),
        'n_noise_stats': n_noise,
        'stats': stats_summary,
    })

total_w = sum(b['n_stats'] for b in bootstrap_items)
total_noise = sum(b['n_noise_stats'] for b in bootstrap_items)
report['bootstrap_summary'] = {
    'n_items_bootstrapped': len(bootstrap_items),
    'iterations_per_item': args.bootstrap,
    'total_stat_weights': total_w,
    'total_noise_weights': total_noise,
    'pct_noise_weights': float(total_noise / max(total_w, 1)),
    'items': bootstrap_items,
}


# ---------- Write JSON ----------
with open(args.output, 'w') as f:
    json.dump(report, f, indent=2, default=str)


# ---------- Write markdown summary ----------
def fmt_summary(s):
    if s is None:
        return "n/a"
    return (
        f"n={s['n']:,} | MdAPE={s['mdape']:.1%} | MAPE={s['mape']:.1%} | "
        f"±20%={s['within_20pct']:.1%} | ±50%={s['within_50pct']:.1%} | "
        f"bias={s['median_pred_over_actual']:.3f}x"
    )


lines = []
lines.append(f"# Price Model Eval Report")
lines.append(f"_Generated {report['generated_at']}_")
lines.append("")
lines.append("## Windows")
lines.append(f"- **Train** ({train_cutoff} → {test_cutoff}]: {train_df.shape[0]:,} listings")
lines.append(f"- **Test**  ({test_cutoff} → {max_ts}]: {test_df.shape[0]:,} listings")
lines.append(f"- **Models fitted**: {len(models):,} ({dict(tier_counts)})")
lines.append(f"- **Predictions made on test**: {len(results):,}")
lines.append("")
lines.append("## Overall accuracy (out-of-time)")
lines.append("")
lines.append("| Slice | " + " | ".join(['n', 'MdAPE', 'MAPE', '±20%', '±50%', 'bias (pred/actual)']) + " |")
lines.append("|" + "---|" * 7)


def md_row(label, s):
    if s is None:
        return f"| {label} | – | – | – | – | – | – |"
    return (
        f"| {label} | {s['n']:,} | {s['mdape']:.1%} | {s['mape']:.1%} | "
        f"{s['within_20pct']:.1%} | {s['within_50pct']:.1%} | {s['median_pred_over_actual']:.3f}x |"
    )


lines.append(md_row("**Model**", report['overall']))
lines.append(md_row("Median baseline", report['baseline_median']))
lines.append("")
lines.append("## By model tier")
lines.append("")
lines.append("| Tier | n | MdAPE | MAPE | ±20% | ±50% | bias |")
lines.append("|---|---|---|---|---|---|---|")
for tier, s in report['by_tier'].items():
    lines.append(md_row(f"Tier {tier}", s))
lines.append("")
lines.append("## By rarity")
lines.append("")
lines.append("| Rarity | n | MdAPE | MAPE | ±20% | ±50% | bias |")
lines.append("|---|---|---|---|---|---|---|")
for k, s in report['by_rarity'].items():
    lines.append(md_row(k, s))
lines.append("")
lines.append("## By price band (actual listing price)")
lines.append("")
lines.append("| Band | n | MdAPE | MAPE | ±20% | ±50% | bias |")
lines.append("|---|---|---|---|---|---|---|")
for k, s in report['by_price_band'].items():
    lines.append(md_row(k, s))
lines.append("")
lines.append("## Bootstrap stat-weight noise (Tier 1)")
lines.append("")
lines.append(f"- Items bootstrapped: **{report['bootstrap_summary']['n_items_bootstrapped']}** "
             f"(top by sample size)")
lines.append(f"- Iterations per item: **{report['bootstrap_summary']['iterations_per_item']}**")
lines.append(f"- Total stat weights examined: **{report['bootstrap_summary']['total_stat_weights']}**")
lines.append(f"- Weights whose 95% CI crosses 0 (statistically indistinguishable from no effect): "
             f"**{report['bootstrap_summary']['total_noise_weights']} "
             f"({report['bootstrap_summary']['pct_noise_weights']:.1%})**")
lines.append("")
lines.append("### Per-item: # noisy stats")
lines.append("")
lines.append("| Item | Tier sample size | Stats | Noisy (CI crosses 0) |")
lines.append("|---|---|---|---|")
for b in sorted(bootstrap_items, key=lambda x: -x['n_noise_stats'])[:30]:
    lines.append(f"| {b['name']} (T{b['tier_key']}) | {b['sample_size']} | {b['n_stats']} | "
                 f"{b['n_noise_stats']} |")
lines.append("")
lines.append("## Worst-predicted items (by test MdAPE, n_test ≥ 5)")
lines.append("")
lines.append("| Item | n_test | MdAPE |")
lines.append("|---|---|---|")
for r in report['worst_items']:
    lines.append(f"| {r['name']} (T{r['tier_key']}) | {r['n_test']} | {r['mdape']:.1%} |")
lines.append("")
lines.append("## Best-predicted items (by test MdAPE, n_test ≥ 5)")
lines.append("")
lines.append("| Item | n_test | MdAPE |")
lines.append("|---|---|---|")
for r in report['best_items']:
    lines.append(f"| {r['name']} (T{r['tier_key']}) | {r['n_test']} | {r['mdape']:.1%} |")
lines.append("")

with open(args.output_md, 'w') as f:
    f.write("\n".join(lines))


# ---------- Console summary ----------
print("\n=== Eval Summary ===")
print(f"Overall:           {fmt_summary(report['overall'])}")
print(f"Median baseline:   {fmt_summary(report['baseline_median'])}")
print("")
print("By tier:")
for tier, s in report['by_tier'].items():
    print(f"  Tier {tier}: {fmt_summary(s)}")
print("")
print(f"Bootstrap noise: {total_noise}/{total_w} weights "
      f"({100 * total_noise / max(total_w, 1):.1f}%) have 95% CI crossing 0")
print("")
print(f"JSON report:  {args.output}")
print(f"MD   report:  {args.output_md}")
