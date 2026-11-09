# Price Model Pipeline

Offline computation pipeline for Wynnventory item and commodity price models.

## Overview

The price model system uses a 3-tier approach:
- **Tier 1** (≥150 identified listings): Per-stat Ridge regression on log(price) using individual stat roll percentages, reroll count, and shiny status
- **Tier 2** (≥50 listings): Overall roll linear regression on log(price)
- **Tier 3** (<50 listings): Base price percentiles only (p25, median)
- **Commodities** (>50% listings lack stat rolls): Percentile-based pricing with IQR outlier filtering

Models are fit offline by `compute_models_offline.py` from a parquet snapshot of the `listings` table and loaded into `item_price_models` / `commodity_price_models`.

### Coefficient shrinkage (on by default)

Naïve per-stat Ridge / overall-roll regressions empirically fail to beat an "always predict each item's IQR-filtered median listing price" baseline on out-of-time MdAPE (see `eval.py` results). To stop low-confidence models from doing worse than the trivial baseline, every per-item model's coefficients are shrunk toward `log(base_price_median)` at fit time:

```
α = clip((R² - 0.2) / 0.4, 0, 0.95)            # "skill" formula (default)
blended_intercept = α · raw_intercept + (1 - α) · log(base_price_median)
blended_weights   = α · raw_weights
```

A model with `R² ≤ 0.2` collapses to "always predict the median". A model with `R² ≥ 0.6` is essentially untouched. This is a re-parameterisation only — the stored `stat_weights` / `intercept` / `overall_roll_slope` already include the blend, so `predictPrice()` in the app needs no change.

Use `--no-blend-shrink` to disable, or `--blend-formula r2` for the simpler `α = R²` variant.

### Per-stat quadratic features (on by default)

Empirically, the price response to `rollPercentage` is **super-exponential** at high rolls — not constant-elasticity. Residual analysis on the linear model showed it under-predicts top-roll prices by ~10x at 95-100% rolls and over-predicts low-roll prices by ~45% at 50-60%. To capture this, Tier 1 Ridge adds a per-stat quadratic feature `(rollPct/100)^2 * 100` next to the linear feature; the fitted coefficient is stored in a new `stat_weights_sq` JSONB column.

Predict-time:

```
log_pred = intercept + Σ (w_s · rollPct_s + w_sq_s · (rollPct_s/100)^2 · 100) + reroll + shiny
```

`stat_weights_sq` is nullable — models without it fall back to the linear-only behavior, so this is fully backwards compatible with the existing `predictPrice()` code path. Disable with `--no-tier1-quadratic`. See `004_add_stat_weights_sq.sql` for the schema migration.

### Log reroll transform (on by default)

Reroll count is used as `log(1 + reroll_count)` rather than the raw count, so the first reroll has more impact than the 4th (matches market behavior: r=0→1 is the big informational signal, additional rerolls converge). Disable with `--reroll-transform linear`.

### R²-based tier collapse (on by default)

If a Tier 1 / Tier 2 fit can't beat noise (`R² < 0.05`), it's demoted to Tier 3 at fit time and predictions fall through to the IQR-filtered median. This kicks low-confidence models out of the per-stat path so they don't drag down accuracy with arbitrary regression slopes. Tunable via `--collapse-low-r2`.

### High-spread commodity warnings

Some "commodities" (no stat rolls) span 100x+ price ranges within a single `(name, tier_key)` because `tier` encodes capacity, not quality (e.g. Emerald Pouch: T1 median 54 ⤳ T9 median 245,759). Detection logic emits a `[WARN]` line for these so they can be flagged for manual handling — the global commodity median is fundamentally unfit for them.

### Time-weighting (opt-in)

`compute_models_offline.py` supports exponentially decayed sample weights with `--time-half-life-days N`. Off by default (`0`) because it's a no-op on short snapshots. Recommended when fitting on long-history exports (≥6 months) where the meta has drifted — listings T days before `max(timestamp)` get weight `0.5^(T/N)`.

## Files

| File | Purpose |
|------|---------|
| `001_create_tables.sql` | Creates `item_price_models` and `commodity_price_models` tables |
| `004_add_stat_weights_sq.sql` | Adds `stat_weights_sq` JSONB column for per-stat quadratic weights (run once on existing DBs) |
| `compute_models_offline.py` | Python script: fits all per-item models from a parquet export |
| `eval.py` | Out-of-time accuracy + bootstrap stat-weight CIs |
| `data/price_model_data.sql` | Pre-computed model data ready to load (gitignored output) |

## Loading Pre-computed Models

```bash
psql "YOUR_CONNECTION_STRING" -f scripts/price-models/data/price_model_data.sql
```

This will TRUNCATE both tables and insert fresh data.

## Repeatable Reweighting Regimen

Use `run_price_model_regimen.py` when recalculating model weights from the local parquet archive. It freezes the input dataset, runs the existing offline fitter, applies optional fresh-data weighting, and emits structured diagnostics that can be loaded into `price_model_runs` / `price_model_item_diagnostics`.

Apply the diagnostics schema first:

```bash
supabase db push
```

Then run the regimen:

```bash
python scripts/price-models/run_price_model_regimen.py \
  --archive-root archives/supabase/listings \
  --categories scripts/price-models/data/items_categories.json \
  --output-dir scripts/price-models/data/regimen/latest \
  --time-half-life-days 45 \
  --recent-days 30
```

Important outputs:

| File | Purpose |
|------|---------|
| `listings.parquet` | Frozen priced input rows used for this run |
| `price_model_data.sql` | Replacement SQL for `item_price_models` / `commodity_price_models` |
| `model-json/` | JSON model handoff files from `compute_models_offline.py` |
| `price_model_run.json` | Run metadata plus item-level diagnostics |
| `price_model_diagnostics.sql` | Loadable SQL for `price_model_runs` and `price_model_item_diagnostics` |
| `price_model_run.md` | Human-readable summary of actions and failure modes |

For a targeted smoke run:

```bash
python scripts/price-models/run_price_model_regimen.py \
  --output-dir scripts/price-models/data/regimen/smoke \
  --name Guardian \
  --name Bloodbath
```

Fresh-data weighting is controlled by `--time-half-life-days`. With `45`, a listing 45 days older than the newest archive timestamp gets half the sample weight during fitting; a listing 90 days older gets one quarter. Set it to `0` to match uniform historical weighting.

Roll-model promotion is controlled by an explicit allowlist. By default, the regimen allows Guardian and Bloodbath to be promoted from baseline rows to item-level roll models when the holdout gates pass. Use `--roll-promotion-name "Item Name"` to add another allowed item, or `--disable-roll-promotions` to keep the raw `compute_models_offline.py` output unchanged.

The diagnostics layer is intentionally separate from the served model rows. It records structured evidence such as roll bucket coverage, recent-vs-prior median drift, wide price spreads, sparse samples, and holdout wins where an overall-roll candidate beats an item median even if the current production fitter collapses the row to a baseline.

## Re-computing Models Offline

### Prerequisites

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install polars scikit-learn numpy pyarrow psycopg2-binary
```

### Data Export

Export listings from Supabase to parquet:

```bash
psql CONNECTION_STRING -c "\COPY listings TO 'listings.csv' WITH CSV HEADER"
# convert CSV -> parquet via pyarrow / polars
```

You also need the category lookup JSON:
```bash
psql CONNECTION_STRING -c \
  "SELECT json_object_agg(name || '|' || COALESCE(tier, -1), \
     COALESCE(rarity,'Unknown') || '::' || COALESCE(UPPER(type),'Unknown')) FROM items;" \
  -t -o items_categories.json
```

### Run

```bash
python3 scripts/price-models/compute_models_offline.py \
  --parquet listings.parquet \
  --categories items_categories.json \
  --output scripts/price-models/data/price_model_data.sql \
  --threshold 150
# defaults: --blend-shrink, --blend-formula skill, --tier1-quadratic,
#           --reroll-transform log, --collapse-low-r2 0.05, --time-half-life-days 0
```

Then load:
```bash
psql "YOUR_CONNECTION_STRING" -f scripts/price-models/data/price_model_data.sql
```

## Evaluating the Model

`eval.py` does two things in one pass:

1. **Out-of-time accuracy**: refits per-item models on a training window (`--train-days` ending `--test-days` before `max_ts`) and predicts the held-out test window. Reports MdAPE / MAPE / within-±20% / within-±50% / median bias, sliced by model tier, rarity, and price band, against an always-predict-median baseline.

2. **Bootstrap stat-weight CIs**: for the top-N tier-1 items by sample size, resamples listings with replacement, refits Ridge `--bootstrap` times, and reports 95% CI on each per-stat weight. Weights whose CI crosses 0 are flagged as statistically indistinguishable from "no effect".

The eval mirrors `compute_models_offline.py`'s fitting logic exactly (same IQR filter, same Ridge α=1, same time-weight + blend) so the numbers match production-style fits.

### Run

```bash
python3 scripts/price-models/eval.py \
  --parquet listings.parquet \
  --categories items_categories.json \
  --train-days 30 \
  --test-days 7 \
  --bootstrap 200 \
  --bootstrap-items 30
```

Outputs `eval_report.json` (machine-readable) + `eval_report.md` (tables for humans). The console prints the headline numbers.

### Known model limitations

Empirical findings from running `eval.py` on a 30-day snapshot:

- Tier 1 MdAPE is **~57–58%** (down from 61–63% before the quadratic + log-reroll + R²-collapse work) versus a per-item median baseline of ~60%. The model now narrowly beats the baseline on Tier 1.
- Predictions are systematically **biased low on expensive items** (100k–1M emerald listings: model predicts ~63% of actual; >1M: ~66%). The quadratic feature helps but does not eliminate this. Listing prices in log-space + IQR trimming of the upper tail conspire to compress predictions toward the median.
- Per-stat weights are **stable within a training window** (only ~3% of weights have 95% bootstrap CI crossing 0) but **unstable across windows** (Riverflow's `thunderDefence` weight flipped sign between full-history production fit and a 30-day refit). This is what `--time-half-life-days` was added for; consider enabling it when fitting on long-history exports.

Listings are inherently noisy as a prediction target (sellers price arbitrarily). Treating predictions as point estimates of "fair" price will always have ≥40% MdAPE floor. Future improvements likely require either changing the target (predict P25 or actual sale price), predicting price ranges, or dropping Tier 1/2 entirely in favour of the simpler percentile baselines.
