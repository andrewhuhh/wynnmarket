#!/usr/bin/env python3
# requirements.txt: polars, scikit-learn, numpy
"""
Compute Wynnventory item and commodity price models offline from a parquet export,
then emit SQL INSERT statements matching the production DB schema.
"""
import argparse
import polars as pl
import numpy as np
import json
import warnings
from sklearn.linear_model import Ridge
from datetime import datetime, timezone

warnings.filterwarnings('ignore')

parser = argparse.ArgumentParser()
parser.add_argument('--parquet', required=True, help='Path to listings parquet export')
parser.add_argument('--categories', required=True, help='Path to items_categories.json')
parser.add_argument('--output', default='scripts/price-models/data/price_model_data.sql', help='Output SQL file path')
parser.add_argument('--json-output-dir', help='Optional directory for JSON handoff files')
parser.add_argument('--threshold', type=int, default=150, help='Tier 1 minimum sample size')
parser.add_argument(
    '--time-half-life-days',
    type=float,
    default=0.0,
    help='Half-life (days) for sample weighting; listings T days before max_ts get weight 0.5^(T/half_life). '
         '0 (default) disables time weighting and matches legacy uniform weighting.',
)
parser.add_argument(
    '--blend-shrink',
    action='store_true',
    default=True,
    help='Blend per-item model coefficients toward the IQR-filtered median baseline by R². '
         'Default on with --blend-formula=skill: improves Tier 1 out-of-time MdAPE by ~1.6pp '
         'and Tier 3 by ~2.3pp on 30-day windows. Pass --no-blend-shrink to disable.',
)
parser.add_argument('--no-blend-shrink', dest='blend_shrink', action='store_false')
parser.add_argument(
    '--blend-cap',
    type=float,
    default=0.95,
    help='Maximum blending alpha; alpha = clip(R^2, 0, blend_cap). 1.0 disables shrink for perfect-R^2 items.',
)
parser.add_argument(
    '--blend-formula',
    choices=['r2', 'skill'],
    default='skill',
    help='Blend alpha formula. r2: proportional to R^2. '
         'skill (default): alpha=clip((R^2-0.2)/0.4, 0, cap); only credits R^2 above the 0.2 '
         '"skill threshold", treating low-R^2 models as no-better-than-baseline.',
)
parser.add_argument(
    '--tier1-quadratic',
    action='store_true',
    default=True,
    help='Add per-stat quadratic feature (rollPct/100)^2 * 100 to Tier 1 Ridge fit. '
         'Captures the super-exponential price response near 100%% roll. Default on.',
)
parser.add_argument('--no-tier1-quadratic', dest='tier1_quadratic', action='store_false')
parser.add_argument(
    '--enforce-monotonic-stats',
    action='store_true',
    default=True,
    help='Constrain Tier 1 per-stat effects so higher roll percentages never lower predicted price. '
         'Contradictory/noisy stats are projected toward zero instead of learning negative value.',
)
parser.add_argument('--no-enforce-monotonic-stats', dest='enforce_monotonic_stats', action='store_false')
parser.add_argument(
    '--enforce-monotonic-overall-roll',
    action='store_true',
    default=True,
    help='Constrain overall-roll fallback models so higher overall roll never lowers predicted price.',
)
parser.add_argument(
    '--no-enforce-monotonic-overall-roll',
    dest='enforce_monotonic_overall_roll',
    action='store_false',
)
parser.add_argument(
    '--tier1-residual-trim',
    action='store_true',
    default=True,
    help='For Tier 1 groups whose unconstrained stat fit violates monotonicity, trim obvious '
         'post-fit log-price residual outliers and refit before writing the constrained model.',
)
parser.add_argument('--no-tier1-residual-trim', dest='tier1_residual_trim', action='store_false')
parser.add_argument(
    '--tier1-residual-trim-iqr',
    type=float,
    default=3.0,
    help='IQR multiplier for Tier 1 residual trimming. Higher is less aggressive; <=0 disables trimming.',
)
parser.add_argument(
    '--tier1-high-end-calibration',
    action='store_true',
    default=True,
    help='Give extra fit weight to listings that are both high-roll and high-price within an item. '
         'This preserves secondary-market premiums for sparse god-roll regions.',
)
parser.add_argument(
    '--no-tier1-high-end-calibration',
    dest='tier1_high_end_calibration',
    action='store_false',
)
parser.add_argument(
    '--tier1-high-end-max-weight',
    type=float,
    default=3.0,
    help='Maximum multiplier applied by Tier 1 high-end calibration.',
)
parser.add_argument(
    '--tier1-high-end-roll-percentile',
    type=float,
    default=75.0,
    help='Overall-roll percentile where high-end calibration starts.',
)
parser.add_argument(
    '--tier1-high-end-price-percentile',
    type=float,
    default=75.0,
    help='Log-price percentile where high-end calibration starts.',
)
parser.add_argument(
    '--reroll-transform',
    choices=['linear', 'log'],
    default='log',
    help='Feature for reroll_count. log (default): use log(1+reroll_count) so r=0->1 '
         'has more impact than r=3->4. linear: legacy raw count.',
)
parser.add_argument(
    '--collapse-low-r2',
    type=float,
    default=0.05,
    help='If a fitted Tier 1/2 model has R^2 below this, demote to Tier 3 (percentile only). '
         'Set to 0 to keep all fitted models regardless of R^2.',
)
parser.add_argument(
    '--commodity-warn-spread',
    type=float,
    default=200.0,
    help='Log a warning for commodities whose p95/p5 price ratio exceeds this — they likely '
         'have intra-group structure (e.g. tier == capacity) the model cannot capture. 0 to disable.',
)
args = parser.parse_args()

NOW = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S+00')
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

# Load data
print("Loading data...")
df = pl.read_parquet(args.parquet)
df = df.with_columns([
    pl.col('listing_price').cast(pl.Float64, strict=False),
    pl.col('overall_roll').cast(pl.Float64, strict=False),
    pl.col('reroll_count').cast(pl.Float64, strict=False),
    pl.col('tier').cast(pl.Int32, strict=False),
    pl.col('amount').cast(pl.Int32, strict=False),
    pl.col('timestamp').cast(pl.Datetime, strict=False),
])
df = df.filter(pl.col('listing_price') > 0)
df = df.with_columns(pl.col('tier').fill_null(-1).alias('tier_key'))

# Reference timestamp for time-weighting: the most recent listing in this snapshot.
# Listings older than this get exponentially smaller sample_weight.
MAX_TS = df['timestamp'].max()
print(f"max timestamp = {MAX_TS} | time half-life = {HALF_LIFE} days (lambda={LAMBDA:.5f})")
print(f"blend-shrink = {args.blend_shrink} | blend-cap = {BLEND_CAP}")
print(
    f"monotonic-stats = {args.enforce_monotonic_stats} | "
    f"monotonic-overall-roll = {args.enforce_monotonic_overall_roll} | "
    f"tier1-residual-trim = {args.tier1_residual_trim} "
    f"(iqr={args.tier1_residual_trim_iqr})"
)
print(
    f"tier1-high-end-calibration = {args.tier1_high_end_calibration} | "
    f"max-weight = {args.tier1_high_end_max_weight}"
)

# Load category lookup
with open(args.categories) as f:
    category_lookup = json.load(f)

print(f"Loaded {df.shape[0]:,} listings, {len(category_lookup)} item categories")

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
    except:
        return None

def has_stat_rolls(sr_str):
    if sr_str is None or sr_str == '' or sr_str == 'null':
        return False
    try:
        rolls = json.loads(sr_str)
        return isinstance(rolls, list) and len(rolls) > 0
    except:
        return False

def project_monotonic_stat_pair(linear, quadratic):
    """
    Project one stat's linear/quadratic coefficients onto the monotone cone.

    Runtime encodes a stat as:
      linear * rollPct + quadratic * (rollPct / 100)^2 * 100
    so the slope over rollPct is:
      linear + 2 * quadratic * rollPct / 100.

    The curve is non-decreasing for every rollPct in [0, 100] iff both endpoint
    slopes are non-negative:
      linear >= 0 and linear + 2 * quadratic >= 0.
    """
    linear = float(linear)
    quadratic = float(quadratic)
    max_roll_log_lift = linear * 50.0 + quadratic * 75.0
    if not np.isfinite(max_roll_log_lift) or max_roll_log_lift <= 0.0:
        return 0.0, 0.0, linear != 0.0 or quadratic != 0.0

    if linear >= 0.0 and linear + 2.0 * quadratic >= 0.0:
        return linear, quadratic, False

    candidates = []

    # Boundary 1: linear == 0, still needs quadratic >= 0.
    boundary_linear = (0.0, max(0.0, quadratic))
    candidates.append(boundary_linear)

    # Boundary 2: linear + 2 * quadratic == 0, still needs linear >= 0.
    # Orthogonal projection onto dot([1, 2], [linear, quadratic]) == 0.
    dot = linear + 2.0 * quadratic
    projected_linear = linear - dot / 5.0
    projected_quadratic = quadratic - 2.0 * dot / 5.0
    if projected_linear >= 0.0:
        candidates.append((projected_linear, projected_quadratic))

    # Cone vertex: noisy/unsupported stat contributes no signal.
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
        'raw_coefs': raw_coefs,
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

def ceil_to_precision(value, precision):
    scale = 10 ** precision
    return float(np.ceil(value * scale) / scale)

def rounded_monotonic_stat_weight_dicts(coefs, stat_names, precision=8):
    stat_weights = {}
    stat_weights_sq = {} if args.tier1_quadratic else None

    for i, stat_name in enumerate(stat_names):
        linear = round(float(coefs[i]), precision)

        if args.tier1_quadratic:
            quadratic = round(float(coefs[len(stat_names) + i]), precision)
            if args.enforce_monotonic_stats:
                if linear < 0.0:
                    linear = 0.0
                if linear + 2.0 * quadratic < 0.0:
                    quadratic = ceil_to_precision(-linear / 2.0, precision)
                if linear * 50.0 + quadratic * 75.0 <= 0.0:
                    linear = 0.0
                    quadratic = 0.0

            stat_weights[stat_name] = linear
            stat_weights_sq[stat_name] = quadratic
        else:
            if args.enforce_monotonic_stats and linear < 0.0:
                linear = 0.0
            stat_weights[stat_name] = linear

    return stat_weights, stat_weights_sq

def sql_val(v, precision=6):
    if v is None or (isinstance(v, float) and not np.isfinite(v)):
        return 'NULL'
    if isinstance(v, str):
        return "'" + v.replace("'", "''") + "'"
    if isinstance(v, float):
        return f'{v:.{precision}f}'
    return str(v)

def sql_jsonb(d):
    if d is None:
        return 'NULL'
    return "'" + json.dumps(d).replace("'", "''") + "'::jsonb"

# Group by (name, tier)
print("Grouping...")
groups = df.group_by(['name', 'tier_key']).agg([
    pl.len().alias('total_count'),
    pl.col('listing_price').alias('prices'),
    pl.col('overall_roll').alias('rolls'),
    pl.col('stat_rolls').alias('stat_rolls_list'),
    pl.col('unidentified').alias('unid_list'),
    pl.col('reroll_count').alias('reroll_list'),
    pl.col('shiny_stat').alias('shiny_list'),
    pl.col('timestamp').alias('ts_list'),
])

item_models = []
commodity_models = []
stats = {
    'tier1': 0,
    'tier2': 0,
    'tier3': 0,
    'commodity': 0,
    'monotonic_stat_adjustments': 0,
    'reroll_devaluation_clamps': 0,
    'monotonic_overall_roll_clamps': 0,
    'residual_trimmed_rows': 0,
}

print(f"Processing {groups.shape[0]:,} groups...")

for row_idx, row in enumerate(groups.iter_rows(named=True)):
    if (row_idx + 1) % 500 == 0:
        print(f"  ...{row_idx+1}/{groups.shape[0]}")
    
    name = row['name']
    tier_key = row['tier_key']
    total = row['total_count']
    prices = row['prices']
    sr_list = row['stat_rolls_list']
    unid_list = row['unid_list']
    rolls = row['rolls']
    reroll_list = row['reroll_list']
    shiny_list = row['shiny_list']
    ts_list = row['ts_list']

    cat_key = category_lookup.get(f"{name}|{tier_key}", "Unknown::Unknown")

    # Commodity detection
    no_stat_count = sum(1 for sr in sr_list if not has_stat_rolls(sr))
    is_commodity = (no_stat_count / total) > 0.5 if total > 0 else False

    # Build identified + unidentified lists
    identified_data = []
    unid_prices = []
    all_valid_prices = []

    for i in range(total):
        p = prices[i]
        if p is None or p <= 0:
            continue
        all_valid_prices.append(p)

        if unid_list[i] == 't':
            unid_prices.append(p)
            continue

        parsed = parse_stat_rolls(sr_list[i])
        if parsed is not None:
            # Sample weight: exp(-lambda * days_ago). Old listings get small weight, recent ~1.
            ts = ts_list[i]
            if LAMBDA > 0 and ts is not None and MAX_TS is not None:
                age_days = max(0.0, (MAX_TS - ts).total_seconds() / 86400.0)
                w = float(np.exp(-LAMBDA * age_days))
            else:
                w = 1.0
            identified_data.append({
                'price': p,
                'log_price': np.log(p),
                'overall_roll': rolls[i],
                'reroll_count': reroll_list[i] or 0,
                'shiny': 1 if shiny_list[i] and shiny_list[i] != '' else 0,
                'stats': parsed,
                'sample_weight': w,
            })
    
    # === COMMODITY MODEL ===
    if is_commodity:
        if (
            all_valid_prices
            and args.commodity_warn_spread > 0
            and len(all_valid_prices) >= 20
        ):
            arr_full = np.array(all_valid_prices)
            p5, p95 = np.percentile(arr_full, [5, 95])
            spread = p95 / max(p5, 1.0)
            if spread > args.commodity_warn_spread:
                print(
                    f"  [WARN] high-spread commodity {name} (tier_key={tier_key}): "
                    f"p95/p5={spread:.0f}x, n={len(arr_full)} -- may need manual tier handling"
                )
        stats['commodity'] += 1
        if all_valid_prices:
            arr = np.array(all_valid_prices)
            q1, q3 = np.percentile(arr, [25, 75])
            iqr = q3 - q1
            filtered = arr[(arr >= q1 - 1.5*iqr) & (arr <= q3 + 1.5*iqr)]
            if len(filtered) > 0:
                supply = sum(1 for i in range(total) 
                           if prices[i] is not None and prices[i] > 0)
                commodity_models.append({
                    'name': name, 'tier_key': tier_key,
                    'p25_price': float(np.percentile(filtered, 25)),
                    'median_price': float(np.median(filtered)),
                    'p75_price': float(np.percentile(filtered, 75)),
                    'mean_price': float(np.mean(filtered)),
                    'min_price': float(np.min(filtered)),
                    'supply_count': supply,
                    'sample_size': len(filtered),
                })
        continue
    
    # === IDENTIFIED MODEL ===
    if not identified_data:
        continue
    
    log_prices = np.array([d['log_price'] for d in identified_data])
    q1, q3 = np.percentile(log_prices, [25, 75])
    iqr = q3 - q1
    mask = (log_prices >= q1 - 1.5*iqr) & (log_prices <= q3 + 1.5*iqr)
    filtered_data = [d for d, m in zip(identified_data, mask) if m]
    
    if not filtered_data:
        continue
    
    filtered_count = len(filtered_data)
    
    if filtered_count >= args.threshold:  # threshold
        model_tier = 1
        stats['tier1'] += 1
    elif filtered_count >= 50:
        model_tier = 2
        stats['tier2'] += 1
    else:
        model_tier = 3
        stats['tier3'] += 1

    if model_tier == 1 and args.tier1_residual_trim and args.tier1_residual_trim_iqr > 0:
        stat_names_for_trim = tier1_stat_names(filtered_data)
        if stat_names_for_trim:
            try:
                X_trim, y_trim, sw_trim = make_tier1_matrix(filtered_data, stat_names_for_trim)
                trim_fit = fit_tier1_ridge(X_trim, y_trim, sw_trim, len(stat_names_for_trim))
                if trim_fit['monotonic_adjustments'] > 0:
                    trimmed_data = residual_trim_tier1_data(
                        filtered_data,
                        y_trim - trim_fit['y_pred'],
                        args.threshold,
                    )
                    if len(trimmed_data) < len(filtered_data):
                        stats['residual_trimmed_rows'] += len(filtered_data) - len(trimmed_data)
                        filtered_data = trimmed_data
                        filtered_count = len(filtered_data)
            except Exception:
                pass
    
    id_prices = np.array([d['price'] for d in filtered_data])
    base_price_p25 = float(np.percentile(id_prices, 25))
    base_price_median = float(np.median(id_prices))
    
    unid_base = None
    unid_discount = None
    if unid_prices:
        unid_arr = np.array(unid_prices)
        unid_base = float(np.median(unid_arr))
        if base_price_median > 0:
            unid_discount = unid_base / base_price_median
    
    or_slope = None
    or_intercept = None
    r_squared = None
    residual_std = None

    or_data = [
        (d['overall_roll'], d['log_price'], d['sample_weight'])
        for d in filtered_data
        if d['overall_roll'] is not None and np.isfinite(d['overall_roll'])
    ]

    if len(or_data) >= 10:
        x = np.array([d[0] for d in or_data])
        y = np.array([d[1] for d in or_data])
        w = np.array([d[2] for d in or_data])
        w_sum = w.sum()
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
                if ss_tot > 1e-10:
                    raw_or_r2 = 1 - ss_res / ss_tot
                    if args.enforce_monotonic_overall_roll and or_slope_val < 0:
                        stats['monotonic_overall_roll_clamps'] += 1
                        or_slope_val = 0.0
                        or_intercept_val = y_mean
                        y_pred = np.full_like(y, y_mean, dtype=float)
                        ss_res = float(np.sum(w * (y - y_pred) ** 2))
                        raw_or_r2 = 0.0
                    or_slope = float(or_slope_val)
                    or_intercept = float(or_intercept_val)
                    r_squared = float(raw_or_r2)
                    residual_std = float(np.sqrt(ss_res / max(w_sum - 2, 1)))

                    # R^2-based shrink toward log(base_median) baseline.
                    if args.blend_shrink and base_price_median and base_price_median > 0:
                        alpha = compute_alpha(raw_or_r2)
                        log_med = float(np.log(base_price_median))
                        or_intercept = float(alpha * or_intercept_val + (1.0 - alpha) * log_med)
                        or_slope = float(alpha * or_slope_val)
    
    stat_weights = None
    stat_weights_sq = None
    intercept = None
    reroll_coeff = None
    shiny_premium = None
    
    if model_tier == 1 and filtered_count >= 30:
        stat_names = tier1_stat_names(filtered_data)

        if stat_names:
            X, y, sw = make_tier1_matrix(filtered_data, stat_names)

            try:
                tier1_fit = fit_tier1_ridge(X, y, sw, len(stat_names))
                stats['monotonic_stat_adjustments'] += tier1_fit['monotonic_adjustments']
                stats['reroll_devaluation_clamps'] += tier1_fit['reroll_adjustments']
                raw_intercept = tier1_fit['intercept']
                raw_coefs = tier1_fit['coefs']
                raw_r2 = tier1_fit['raw_r2']

                # R^2-based shrink: blend Ridge prediction with log(base_median) baseline.
                # Math: blended log_pred = alpha * (intercept + sum w_i x_i) + (1-alpha) * log(median).
                if args.blend_shrink and base_price_median and base_price_median > 0:
                    alpha = compute_alpha(raw_r2)
                    log_med = float(np.log(base_price_median))
                    new_intercept = alpha * raw_intercept + (1.0 - alpha) * log_med
                    new_coefs = alpha * raw_coefs
                else:
                    new_intercept = raw_intercept
                    new_coefs = raw_coefs

                stat_weights, stat_weights_sq = rounded_monotonic_stat_weight_dicts(
                    new_coefs,
                    stat_names,
                )
                intercept = float(new_intercept)
                reroll_coeff = float(new_coefs[-2])
                shiny_premium = float(new_coefs[-1])

                r_squared = float(raw_r2)
                residual_std = float(
                    np.sqrt(tier1_fit['ss_res'] / max(tier1_fit['w_sum'] - len(stat_names) - 3, 1))
                )
            except Exception:
                pass

    # === DEMOTE LOW-R^2 TIER 1/2 TO TIER 3 (percentile only) ===
    # When the fitted model can't beat noise it should fall back to predict-the-median.
    if args.collapse_low_r2 > 0 and model_tier in (1, 2):
        if r_squared is not None and r_squared < args.collapse_low_r2:
            if model_tier == 1:
                stats['tier1'] -= 1
            else:
                stats['tier2'] -= 1
            stats['tier3'] += 1
            model_tier = 3
            stat_weights = None
            stat_weights_sq = None
            intercept = None
            reroll_coeff = None
            shiny_premium = None
            or_slope = None
            or_intercept = None
    
    item_models.append({
        'name': name, 'tier_key': tier_key, 'model_tier': model_tier,
        'intercept': intercept,
        'stat_weights': stat_weights,
        'stat_weights_sq': stat_weights_sq,
        'overall_roll_slope': or_slope,
        'overall_roll_intercept': or_intercept,
        'reroll_coeff': reroll_coeff,
        'shiny_premium': shiny_premium,
        'base_price_p25': base_price_p25,
        'base_price_median': base_price_median,
        'unid_base_price': unid_base,
        'unid_discount_ratio': unid_discount,
        'r_squared': r_squared,
        'sample_size': filtered_count,
        'residual_std': residual_std,
        'category_key': cat_key,
    })

print(f"\nModel counts: {stats}")
print(f"Item models: {len(item_models)}")
print(f"Commodity models: {len(commodity_models)}")

# Generate SQL
print("\nGenerating SQL...")

with open(args.output, 'w', encoding='utf-8') as f:
    f.write("-- Generated by Wynnventory offline model computation\n")
    f.write(f"-- Generated at: {NOW}\n")
    f.write(f"-- Tier 1 threshold: {args.threshold} (was 200)\n")
    f.write(f"-- Item models: {len(item_models)}, Commodity models: {len(commodity_models)}\n")
    f.write(f"-- Distribution: Tier1={stats['tier1']}, Tier2={stats['tier2']}, Tier3={stats['tier3']}, Commodity={stats['commodity']}\n\n")
    
    f.write("BEGIN;\n\n")
    f.write("-- Clear existing data\n")
    f.write("TRUNCATE TABLE item_price_models, commodity_price_models;\n\n")
    
    batch_size = 50
    for i in range(0, len(item_models), batch_size):
        batch = item_models[i:i+batch_size]
        f.write("INSERT INTO item_price_models (name, tier_key, model_tier, intercept, stat_weights, stat_weights_sq, overall_roll_slope, overall_roll_intercept, reroll_coeff, shiny_premium, base_price_p25, base_price_median, unid_base_price, unid_discount_ratio, r_squared, sample_size, residual_std, category_key, updated_at) VALUES\n")
        
        values = []
        for m in batch:
            vals = (
                f"({sql_val(m['name'])}, {m['tier_key']}, {m['model_tier']}, "
                f"{sql_val(m['intercept'])}, {sql_jsonb(m['stat_weights'])}, {sql_jsonb(m['stat_weights_sq'])}, "
                f"{sql_val(m['overall_roll_slope'])}, {sql_val(m['overall_roll_intercept'])}, "
                f"{sql_val(m['reroll_coeff'])}, {sql_val(m['shiny_premium'])}, "
                f"{sql_val(m['base_price_p25'])}, {sql_val(m['base_price_median'])}, "
                f"{sql_val(m['unid_base_price'])}, {sql_val(m['unid_discount_ratio'])}, "
                f"{sql_val(m['r_squared'])}, {m['sample_size']}, "
                f"{sql_val(m['residual_std'])}, {sql_val(m['category_key'])}, "
                f"'{NOW}')"
            )
            values.append(vals)
        
        f.write(',\n'.join(values) + ';\n\n')
    
    f.write("-- Commodity price models\n")
    for i in range(0, len(commodity_models), batch_size):
        batch = commodity_models[i:i+batch_size]
        f.write("INSERT INTO commodity_price_models (name, tier_key, p25_price, median_price, p75_price, mean_price, min_price, supply_count, sample_size, updated_at) VALUES\n")
        
        values = []
        for m in batch:
            vals = (
                f"({sql_val(m['name'])}, {m['tier_key']}, "
                f"{sql_val(m['p25_price'])}, {sql_val(m['median_price'])}, "
                f"{sql_val(m['p75_price'])}, {sql_val(m['mean_price'])}, "
                f"{sql_val(m['min_price'])}, {m['supply_count']}, "
                f"{m['sample_size']}, '{NOW}')"
            )
            values.append(vals)
        
        f.write(',\n'.join(values) + ';\n\n')
    
    f.write("COMMIT;\n")

import os
size_kb = os.path.getsize(args.output) / 1024
print(f"\nDone! {args.output} = {size_kb:.0f} KB")
print(f"  {len(item_models)} item models + {len(commodity_models)} commodity models")

if args.json_output_dir:
    os.makedirs(args.json_output_dir, exist_ok=True)
    metadata = {
        'generated_at': NOW,
        'threshold': args.threshold,
        'item_model_count': len(item_models),
        'commodity_model_count': len(commodity_models),
        'distribution': {
            'tier1': stats['tier1'],
            'tier2': stats['tier2'],
            'tier3': stats['tier3'],
            'commodity': stats['commodity'],
        },
        'options': {
            'time_half_life_days': args.time_half_life_days,
            'blend_shrink': args.blend_shrink,
            'blend_cap': args.blend_cap,
            'blend_formula': args.blend_formula,
            'tier1_quadratic': args.tier1_quadratic,
            'enforce_monotonic_stats': args.enforce_monotonic_stats,
            'enforce_monotonic_overall_roll': args.enforce_monotonic_overall_roll,
            'tier1_residual_trim': args.tier1_residual_trim,
            'tier1_residual_trim_iqr': args.tier1_residual_trim_iqr,
            'tier1_high_end_calibration': args.tier1_high_end_calibration,
            'tier1_high_end_max_weight': args.tier1_high_end_max_weight,
            'tier1_high_end_roll_percentile': args.tier1_high_end_roll_percentile,
            'tier1_high_end_price_percentile': args.tier1_high_end_price_percentile,
            'reroll_transform': args.reroll_transform,
            'collapse_low_r2': args.collapse_low_r2,
        },
    }
    with open(os.path.join(args.json_output_dir, 'item_price_models.json'), 'w') as jf:
        json.dump(item_models, jf, separators=(',', ':'))
    with open(os.path.join(args.json_output_dir, 'commodity_price_models.json'), 'w') as jf:
        json.dump(commodity_models, jf, separators=(',', ':'))
    with open(os.path.join(args.json_output_dir, 'metadata.json'), 'w') as jf:
        json.dump(metadata, jf, indent=2)
    print(f"  JSON handoff files written to {args.json_output_dir}")

tier1_r2 = [m['r_squared'] for m in item_models if m['model_tier'] == 1 and m['r_squared'] is not None]
print(f"\n  Tier 1 mean R²: {np.mean(tier1_r2):.4f} (n={len(tier1_r2)})")
