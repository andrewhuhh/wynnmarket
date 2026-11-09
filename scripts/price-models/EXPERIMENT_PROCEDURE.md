# Price Model Research Procedure

This document defines the research track for improving item price models where the current per-stat Tier 1 Ridge fit fails, especially Mythic weapons whose overall roll has signal but individual stat weights collapse or become noisy.

## Objective

Find a production-safe model family that improves out-of-time pricing for high-value gear without forcing misleading per-stat weights.

The goal is not to maximize the number of Tier 1 models. The goal is to beat simple item baselines on held-out data while producing interpretable enough outputs for the UI.

## Target Cohort

Start with Mythic weapon gear that did not keep a Tier 1 production model after the archive-backed targeted update:

- Bloodbath
- Guardian
- Labyrinth
- Masterwork Aftershock
- Masterwork Apocalypse
- Masterwork Archangel
- Masterwork Az
- Masterwork Cataclysm
- Masterwork Epoch
- Masterwork Fatal
- Masterwork Guardian
- Masterwork Idol
- Masterwork Immolation
- Masterwork Lament
- Masterwork Nirvana
- Masterwork Olympic
- Masterwork Pure
- Toxoplasmosis

Exclude non-weapon Mythic gear from the first pass unless it is needed as a control group.

## Research Principles

- Keep every candidate compared against the same train/test splits.
- Treat current production behavior as the control, not as a failure by default.
- Prefer robust targets and price bands over false precision.
- Separate predictive quality from explainability. A model can be useful without per-stat contributions.
- Do not ship a model that improves aggregate metrics by making rare expensive items materially worse.
- Do not ship forced Tier 1 weights when the fitted weights collapse to zero or show negative out-of-time value.

## Phase 0: Data Freeze And Audit

Goal: create a reproducible dataset and identify data gaps before modeling.

Inputs:

- `archives/supabase/listings/*/listings_*.parquet`
- `scripts/price-models/data/items_categories.json`
- Current `public.item_price_models` snapshot for comparison

Required outputs:

- Combined filtered parquet for the target cohort.
- Row counts by item, day, identified status, stat-roll availability, overall-roll availability, and shiny status.
- Price distribution by item: p5, p25, p50, p75, p95, p95/p5.
- Roll bucket distribution by item: `0-49`, `50-75`, `76-94`, `95-100`.
- A data audit note for items with sparse high-roll coverage, extreme spread, or obvious date gaps.

Exit gate:

- Every target item has a known usable-row count.
- Data coverage is documented by timestamp range.
- No candidate modeling starts until the frozen input path is recorded.

## Phase 1: Baseline Harness

Goal: establish fixed evaluation baselines and metrics.

Baselines:

- Current production model for each item.
- Item median after the current IQR filter.
- Item p25 after the current IQR filter.
- Overall-roll linear model.
- Roll-bucket median model.

Train/test split:

- Primary: rolling out-of-time split, train on older data and test on the most recent 7 days.
- Secondary: repeat with 14-day and 30-day test windows when sample sizes allow.
- Sparse items: use time-aware cross-validation with at least 3 folds, but keep fold boundaries chronological.

Metrics:

- MdAPE.
- MAPE, reported but not used alone for decisions.
- Median signed error, to catch systematic low/high bias.
- Within 20%, within 50%, and within 100%.
- Coverage: percent of test rows where the model returns a prediction.
- Price-band slices: `<1 LE`, `1-10 LE`, `10-64 LE`, `1-10 stx`, `>10 stx`.
- Roll-bucket slices: `0-49`, `50-75`, `76-94`, `95-100`.

Exit gate:

- A baseline report exists with one row per item and one aggregate row.
- Current production, item median, and overall-roll baseline are all included.
- Candidate models cannot be accepted unless they beat the relevant baseline out of time.

## Phase 2: Candidate Families

Goal: test market-shaped models before adding complexity.

Candidate A: Roll-Bucket Median

- Predict median or p25 price per item and overall-roll bucket.
- Back off to item median when a bucket has too few samples.
- Optional smoothing between adjacent buckets.

Candidate B: Robust Overall-Roll Curve

- Fit log price from overall roll with robust loss or quantile target.
- Compare median target and p25 target.
- Clamp monotonicity only if out-of-time metrics improve.

Candidate C: Key-Stat Summary Features

- Replace per-stat additive weights with summary features:
  - overall roll
  - max stat roll
  - min stat roll among positive-value stats
  - count of stats above 80, 90, 95
  - top-two stat average
  - weighted stat summary for handpicked Mythic-relevant stats

Candidate D: Interaction Model

- Use tree-based or boosted models only after A-C are measured.
- Require strict out-of-time validation and feature importance sanity checks.
- Do not expose per-stat contribution UI unless attribution is stable.

Candidate E: Price Range Model

- Predict a low/typical/high range instead of a single fair price.
- Candidate outputs: p25, p50, p75 by item plus roll bucket or quantile regression.
- Prefer this if point prediction remains noisy but ranking/price-band quality improves.

Exit gate:

- At least three candidate families have been evaluated against the same baseline report.
- Any candidate that wins only by overfitting one item is rejected or scoped to that item.
- Any candidate with materially worse high-price-band behavior is rejected.

## Phase 3: Acceptance Criteria

An experimental model can move to implementation only if it satisfies all of these:

- Beats item median MdAPE by at least 5% relative on the target cohort, or clearly improves high-value slices without degrading aggregate MdAPE.
- Beats or matches current production on median signed error.
- Has prediction coverage within 5 percentage points of production.
- Does not worsen `>1 stx` listings by more than 5% relative MdAPE.
- Provides an honest UI label:
  - `Stat model` only for stable per-stat models.
  - `Roll model` for overall-roll or roll-bucket models.
  - `Price baseline` for percentile-only models.
  - `Price range` when output is interval-based.

For sparse Masterwork items, use separate criteria:

- Prefer conservative baselines unless the item has at least 50 held-out test rows or repeated cross-validation wins.
- Never promote a sparse model based only on high in-sample R2.

## Phase 4: Implementation Design

Goal: introduce the winning model without breaking current predictions.

Implementation requirements:

- Add a model-version field or equivalent discriminator before changing runtime prediction semantics.
- Keep current `item_price_models` behavior backward compatible.
- Store enough metadata for the UI to explain the model type and confidence.
- Add a rollback path that can restore previous production model rows.
- Add targeted fixtures for at least Guardian, Bloodbath, Labyrinth, and one sparse Masterwork item.

Runtime output requirements:

- Single price predictions must include model type and confidence.
- Range predictions must include low, typical, and high values.
- Per-stat contribution breakdown must only render for models with stable per-stat weights.

Exit gate:

- Implementation has unit tests for model decoding and prediction.
- A dry-run SQL or JSON handoff is generated before production update.
- A rollback artifact exists.

## Phase 5: Production Rollout

Rollout order:

1. Shadow-generate candidate model outputs without serving them.
2. Compare production vs candidate on the latest listings.
3. Enable UI display for a small allowlist of items.
4. Expand to all target Mythic weapons only after spot checks.
5. Recompute full model table only after the targeted rollout is stable.

Monitoring:

- Track model type distribution.
- Track items where prediction is missing.
- Track model confidence labels.
- Sample manual listings for high-value items after rollout.

Rollback triggers:

- Candidate predictions are visibly implausible for common Guardian/Bloodbath/Labyrinth listings.
- High-value slice error worsens in the latest out-of-time report.
- UI starts showing per-stat explanations for non-stat models.

## Milestones

Milestone 1: Audit Pack

- Frozen target parquet.
- Data audit JSON/Markdown.
- Current production snapshot.

Milestone 2: Baseline Report

- Baseline metrics table.
- Item-level failure-mode notes.

Milestone 3: Candidate Report

- Metrics for roll-bucket median, robust overall-roll curve, and key-stat summary features.
- Recommendation: reject, iterate, or implement.

Milestone 4: Runtime Proposal

- Storage shape.
- Prediction API shape.
- UI label/confidence behavior.
- Rollback plan.

Milestone 5: Targeted Production Trial

- Generated model rows.
- Verification query.
- Manual page checks for selected items.

## Open Questions

- Should the primary target be fair price, fast-sale price, or typical listing price?
- Should Mythic models use p25/median range by default instead of a point prediction?
- Which stats are actually market-visible for each Mythic, and should they be hand-curated?
- Should older archive data be time-decayed by default now that the snapshot spans multiple market conditions?
- Should Masterwork items have their own sparse-data policy separate from normal Mythics?
